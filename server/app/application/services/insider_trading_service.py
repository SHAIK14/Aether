"""Ingest NSE PIT Regulation 7 disclosures -> insider_trades.

Source since 3 May 2026: the corporates-pit-gg filings list plus one XBRL file
per filing (the older corporates-pit endpoint returns an empty list). Each
file is read once; at most `max_files` per run.

Filings are immutable once broadcast (a disclosure is never re-filed under
the same `did`), so this is effectively insert-only; the upsert only guards
against re-polling an overlapping date window.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.insider_trading import NseInsiderTradingClient, parse_insider_xbrl
from app.infrastructure.persistence.models import InsiderTradeModel


@dataclass(slots=True)
class InsiderTradingIngestResult:
    fetched: int
    matched: int
    upserted: int


class InsiderTradingIngestService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseInsiderTradingClient | None = None,
        max_files: int = 60,
        delay: float = 0.3,
    ) -> None:
        self._max_files = max_files
        self._delay = delay
        self.listed = self.pending = 0
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseInsiderTradingClient()

    async def _fetch_new_filings(self, from_date: date | None, to_date: date | None, id_map: dict) -> list:
        """List filings, then read the XBRL of those not stored yet. A filing
        that revises an earlier one replaces that one's rows. One unreadable
        file is skipped, not fatal."""
        filings = await asyncio.to_thread(self._client.list_filings, from_date, to_date)
        known = {
            r[0]
            for r in (
                await self._session.execute(
                    text("SELECT DISTINCT xbrl_url FROM insider_trades WHERE xbrl_url = ANY(:urls)"),
                    {"urls": [f.xbrl_url for f in filings]},
                )
            ).all()
        }
        todo = [f for f in filings if f.xbrl_url not in known and f.symbol in id_map][: self._max_files]
        out: list = []
        for f in todo:
            try:
                xml = await asyncio.to_thread(self._client.download_xml, f.xbrl_url)
                trades = parse_insider_xbrl(xml, f)
            except Exception:  # noqa: BLE001
                continue
            if f.prev_app_id and trades:
                await self._session.execute(
                    text("DELETE FROM insider_trades WHERE nse_disclosure_id LIKE :p"),
                    {"p": f"g{f.prev_app_id}-%"},
                )
            out.extend(trades)
            await asyncio.sleep(self._delay)
        self.listed, self.pending = len(filings), max(0, len([f for f in filings if f.xbrl_url not in known and f.symbol in id_map]) - len(todo))
        return out

    async def ingest(self, from_date: date | None, to_date: date | None) -> InsiderTradingIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_INSIDER_TRADING.value)
        await self._session.commit()
        try:
            id_map = await self._symbols.get_active_symbol_id_map()
            rows = await self._fetch_new_filings(from_date, to_date, id_map)

            matched = 0
            upserted = 0
            for r in rows:
                sid = id_map.get(r.symbol)
                if sid is None:
                    continue
                matched += 1
                stmt = insert(InsiderTradeModel).values(
                    id=uuid4(),
                    symbol_id=sid,
                    nse_disclosure_id=r.disclosure_id,
                    acquirer_name=r.acquirer_name,
                    person_category=r.person_category,
                    transaction_type=r.transaction_type,
                    acq_mode=r.acq_mode,
                    security_type=r.security_type,
                    security_quantity=r.security_quantity,
                    security_value=r.security_value,
                    before_shares_no=r.before_shares_no,
                    before_shares_pct=r.before_shares_pct,
                    after_shares_no=r.after_shares_no,
                    after_shares_pct=r.after_shares_pct,
                    intimation_date=r.intimation_date,
                    filed_at=r.filed_at,
                    xbrl_url=r.xbrl_url,
                )
                stmt = stmt.on_conflict_do_update(
                    constraint="uq_insider_trade_disclosure_id",
                    set_={
                        "person_category": stmt.excluded.person_category,
                        "transaction_type": stmt.excluded.transaction_type,
                        "after_shares_no": stmt.excluded.after_shares_no,
                        "after_shares_pct": stmt.excluded.after_shares_pct,
                    },
                )
                await self._session.execute(stmt)
                upserted += 1

            await self._session.commit()
            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()
            return InsiderTradingIngestResult(fetched=len(rows), matched=matched, upserted=upserted)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise
