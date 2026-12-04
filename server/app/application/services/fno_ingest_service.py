"""Ingest NSE F&O UDiFF → fno_daily OI by underlying."""

from __future__ import annotations

import logging

from dataclasses import dataclass
from datetime import date, timedelta
from uuid import UUID

from sqlalchemy import update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.fno import NseFnoClient, _parse_zip
from app.infrastructure.persistence.models import FnoDailyModel, SymbolMetaModel


@dataclass(slots=True)
class FnoIngestResult:
    sessions: int
    rows: int


class FnoIngestService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseFnoClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseFnoClient()

    async def ingest_range(self, from_date: date, to_date: date) -> FnoIngestResult:
        import asyncio

        run = await self._sync_runs.create(SyncJobType.NSE_FNO.value)
        await self._session.commit()
        try:
            id_map = await self._symbols.get_active_symbol_id_map()
            sessions = 0
            rows = 0
            fno_ids: set[UUID] = set()
            day = from_date
            while day <= to_date:
                if day.weekday() < 5:
                    blob = await asyncio.to_thread(self._client.fetch_zip, day)
                    batch = _parse_zip(blob, day) if blob else None
                    if blob:
                        try:
                            from app.application.services.options.service import store_chain

                            await store_chain(self._session, blob, day)
                        except Exception:  # noqa: BLE001 - option chains must not block OI
                            logging.getLogger(__name__).exception("option chain ingest failed for %s", day)
                            await self._session.rollback()
                    if batch:
                        sessions += 1
                        payload = []
                        for r in batch:
                            sid = id_map.get(r.symbol)
                            if sid is None:
                                continue
                            fno_ids.add(sid)
                            payload.append(
                                {
                                    "trade_date": r.trade_date,
                                    "symbol_id": sid,
                                    "symbol": r.symbol,
                                    "futures_oi": r.futures_oi,
                                    "options_oi": r.options_oi,
                                    "total_oi": r.total_oi,
                                    "futures_oi_chg": r.futures_oi_chg,
                                    "options_oi_chg": r.options_oi_chg,
                                    "call_oi": r.call_oi,
                                    "put_oi": r.put_oi,
                                    "rollover_pct": r.rollover_pct,
                                    "max_pain_strike": r.max_pain_strike,
                                    "max_pain_expiry": r.max_pain_expiry,
                                }
                            )
                        if payload:
                            for i in range(0, len(payload), 400):
                                chunk = payload[i : i + 400]
                                stmt = insert(FnoDailyModel).values(chunk)
                                stmt = stmt.on_conflict_do_update(
                                    constraint="uq_fno_daily_date_symbol",
                                    set_={
                                        "futures_oi": stmt.excluded.futures_oi,
                                        "options_oi": stmt.excluded.options_oi,
                                        "total_oi": stmt.excluded.total_oi,
                                        "futures_oi_chg": stmt.excluded.futures_oi_chg,
                                        "options_oi_chg": stmt.excluded.options_oi_chg,
                                        "call_oi": stmt.excluded.call_oi,
                                        "put_oi": stmt.excluded.put_oi,
                                        "rollover_pct": stmt.excluded.rollover_pct,
                                        "max_pain_strike": stmt.excluded.max_pain_strike,
                                        "max_pain_expiry": stmt.excluded.max_pain_expiry,
                                        "symbol_id": stmt.excluded.symbol_id,
                                    },
                                )
                                await self._session.execute(stmt)
                            rows += len(payload)
                            await self._session.commit()
                day += timedelta(days=1)
            if fno_ids:
                await self._session.execute(
                    update(SymbolMetaModel)
                    .where(SymbolMetaModel.symbol_id.in_(fno_ids))
                    .values(is_fno=True)
                )
                await self._session.commit()
            await self._sync_runs.complete_success(run.id, rows)
            await self._session.commit()
            return FnoIngestResult(sessions=sessions, rows=rows)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise
