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
                    )
                    for sym in new_symbols
                ]
                self._session.add_all(rows)
                added = len(rows)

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
            await self._sync_runs.complete_success(run.id, added + deactivated + reactivated)
            await self._session.commit()
            return UniverseSyncResult(
                live_count=len(live), added=added, deactivated=deactivated, reactivated=reactivated
            )
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise
