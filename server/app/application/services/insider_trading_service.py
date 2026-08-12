"""Ingest NSE PIT Regulation 7 disclosures -> insider_trades.

Filings are immutable once broadcast (a disclosure is never re-filed under
the same `did`), so this is effectively insert-only; the upsert only guards
against re-polling an overlapping date window.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date
from uuid import uuid4

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.insider_trading import NseInsiderTradingClient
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
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseInsiderTradingClient()

    async def ingest(self, from_date: date, to_date: date) -> InsiderTradingIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_INSIDER_TRADING.value)
        await self._session.commit()
        try:
            rows = await asyncio.to_thread(self._client.fetch, from_date, to_date)
            id_map = await self._symbols.get_active_symbol_id_map()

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
