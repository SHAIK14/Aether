"""Stamp DELIV_QTY / DELIV_PER from NSE sec_bhavdata_full onto daily_prices."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import BigInteger, Date, Numeric, column, or_, update, values
from sqlalchemy.dialects.postgresql import UUID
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
                        payload = [
                            (sid, r.trading_date, r.delivery_qty, r.delivery_pct)
                            for r in batch
                            if (sid := id_map.get(r.symbol)) is not None
                        ]
                        for offset in range(0, len(payload), 1_000):
                            incoming = (
                                values(
                                    column("symbol_id", UUID(as_uuid=True)),
                                    column("trading_date", Date()),
                                    column("delivery_qty", BigInteger()),
                                    column("delivery_pct", Numeric(8, 4)),
                                    name="incoming_delivery",
                                )
                                .data(payload[offset : offset + 1_000])
                                .alias()
                            )
                            stmt = (
                                update(DailyPriceModel)
                                .values(
                                    delivery_qty=incoming.c.delivery_qty,
                                    delivery_pct=incoming.c.delivery_pct,
                                )
                                .where(DailyPriceModel.symbol_id == incoming.c.symbol_id)
                                .where(DailyPriceModel.trading_date == incoming.c.trading_date)
                                .where(
                                    or_(
                                        DailyPriceModel.delivery_qty.is_distinct_from(
                                            incoming.c.delivery_qty
                                        ),
                                        DailyPriceModel.delivery_pct.is_distinct_from(
                                            incoming.c.delivery_pct
                                        ),
                                    )
                                )
                            )
                            result = await self._session.execute(stmt)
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
