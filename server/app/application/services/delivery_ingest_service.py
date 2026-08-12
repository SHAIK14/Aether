"""Stamp DELIV_QTY / DELIV_PER from NSE sec_bhavdata_full onto daily_prices."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.delivery import NseDeliveryClient
from app.infrastructure.persistence.models import DailyPriceModel, SymbolModel


@dataclass(slots=True)
class DeliveryIngestResult:
    sessions: int
    rows: int


class DeliveryIngestService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseDeliveryClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseDeliveryClient()

    async def ingest_range(self, from_date: date, to_date: date) -> DeliveryIngestResult:
        import asyncio

        run = await self._sync_runs.create(SyncJobType.NSE_DELIVERY.value)
        await self._session.commit()
        try:
            id_map = await self._symbols.get_active_symbol_id_map()
            sessions = 0
            rows = 0
            day = from_date
            while day <= to_date:
                if day.weekday() < 5:
                    batch = await asyncio.to_thread(self._client.fetch_day, day)
                    if batch:
                        sessions += 1
                        for r in batch:
                            sid = id_map.get(r.symbol)
                            if sid is None:
                                continue
                            result = await self._session.execute(
                                update(DailyPriceModel)
                                .where(DailyPriceModel.symbol_id == sid)
                                .where(DailyPriceModel.trading_date == r.trading_date)
                                .values(delivery_qty=r.delivery_qty, delivery_pct=r.delivery_pct)
                            )
                            rows += result.rowcount or 0
                        await self._session.commit()
                day += timedelta(days=1)
            await self._sync_runs.complete_success(run.id, rows)
            await self._session.commit()
            return DeliveryIngestResult(sessions=sessions, rows=rows)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise
