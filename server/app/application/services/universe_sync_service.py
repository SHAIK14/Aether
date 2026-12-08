"""Sync `symbols` against NSE's live EQUITY_L.csv — new listings in, delisted flagged inactive.

Runs weekly. Matches by symbol string (case-insensitive, already normalized
upper by both sides). Never deletes rows — delisted symbols keep their full
history, just get is_active=False so they drop out of default screens/scans.
"""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository
from app.infrastructure.nse.universe import NseUniverseClient
from app.infrastructure.persistence.models import SymbolModel


@dataclass(slots=True)
class UniverseSyncResult:
    live_count: int
    added: int
    deactivated: int
    reactivated: int
    renamed: int = 0


class UniverseSyncService:
    def __init__(
        self,
        session: AsyncSession,
        sync_runs: SyncRunRepository,
        client: NseUniverseClient | None = None,
    ) -> None:
        self._session = session
        self._sync_runs = sync_runs
        self._client = client or NseUniverseClient()

    async def sync(self) -> UniverseSyncResult:
        run = await self._sync_runs.create(SyncJobType.NSE_UNIVERSE.value)
        await self._session.commit()
        try:
            live = await asyncio.to_thread(self._client.fetch)
            live_by_symbol = {row.symbol: row for row in live}
            live_symbols = set(live_by_symbol)

            existing = (
                await self._session.execute(select(SymbolModel.symbol, SymbolModel.is_active))
            ).all()
            existing_symbols = {row[0] for row in existing}
            existing_active = {row[0] for row in existing if row[1]}

            new_symbols = live_symbols - existing_symbols
            gone = existing_active - live_symbols
            back = live_symbols & (existing_symbols - existing_active)

            # A ticker change keeps the ISIN. Rename the existing row instead of
            # retiring it and adding a new one, so price history, metrics and
            # filings stay attached to the company.
            renamed = 0
            isin_of_new: dict[str, str] = {}
            for sym in new_symbols:
                isin = live_by_symbol[sym].isin
                if isin:
                    # Two new tickers sharing an ISIN is ambiguous -- skip both.
                    isin_of_new[isin] = "" if isin in isin_of_new else sym
            if isin_of_new:
                candidates = (
                    await self._session.execute(
                        select(SymbolModel.id, SymbolModel.symbol, SymbolModel.isin).where(
                            SymbolModel.isin.in_(isin_of_new)
                        )
                    )
                ).all()
                holders: dict[str, list] = {}
                for row in candidates:
                    holders.setdefault(row.isin, []).append(row)
                for isin, rows in holders.items():
                    new_sym = isin_of_new[isin]
                    if not new_sym or len(rows) != 1 or rows[0].symbol in live_symbols:
                        continue
                    await self._session.execute(
                        update(SymbolModel)
                        .where(SymbolModel.id == rows[0].id)
                        .values(symbol=new_sym, name=live_by_symbol[new_sym].name, is_active=True)
                    )
                    new_symbols.discard(new_sym)
                    gone.discard(rows[0].symbol)
                    renamed += 1

            added = 0
            if new_symbols:
                rows = [
                    SymbolModel(
                        id=uuid.uuid4(),
                        symbol=sym,
                        name=live_by_symbol[sym].name,
                        isin=live_by_symbol[sym].isin,
                        series=live_by_symbol[sym].series or "EQ",
                        is_active=True,
                        listed_on=live_by_symbol[sym].listed_on,
                    )
                    for sym in new_symbols
                ]
                self._session.add_all(rows)
                added = len(rows)

            # Listing dates (for the IPO catalogue): set where missing or changed.
            await self._session.flush()
            have = dict((await self._session.execute(select(SymbolModel.symbol, SymbolModel.listed_on))).all())
            for sym, row in live_by_symbol.items():
                if row.listed_on and have.get(sym) != row.listed_on:
                    await self._session.execute(update(SymbolModel).where(SymbolModel.symbol == sym).values(listed_on=row.listed_on))

            deactivated = 0
            if gone:
                result = await self._session.execute(
                    update(SymbolModel).where(SymbolModel.symbol.in_(gone)).values(is_active=False)
                )
                deactivated = result.rowcount or 0

            reactivated = 0
            if back:
                result = await self._session.execute(
                    update(SymbolModel).where(SymbolModel.symbol.in_(back)).values(is_active=True)
                )
                reactivated = result.rowcount or 0

            await self._session.commit()
            await self._sync_runs.complete_success(
                run.id, added + deactivated + reactivated + renamed
            )
            await self._session.commit()
            return UniverseSyncResult(
                live_count=len(live),
                added=added,
                deactivated=deactivated,
                reactivated=reactivated,
                renamed=renamed,
            )
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise
