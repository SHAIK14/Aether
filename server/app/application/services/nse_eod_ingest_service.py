"""Ingest NSE EOD from official CM-UDiFF Common Bhavcopy into daily_prices."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.eod_bar_rows import bars_to_price_rows
from app.domain.entities import SyncJobType
from app.domain.repositories import DailyPriceRepository, SymbolRepository, SyncRunRepository
from app.infrastructure.nse.udiff import NseUdiffClient


@dataclass(frozen=True, slots=True)
class NseEodIngestResult:
    from_date: date
    to_date: date
    sessions_found: int
    candles_upserted: int
    unmatched_symbols: int
    symbols_matched: int
    source: str = "nse_udiff"


class NseEodIngestService:
    """Map NSE CM-UDiFF bars onto our symbols universe and upsert daily_prices."""

    def __init__(
        self,
        symbols: SymbolRepository,
        prices: DailyPriceRepository,
        sync_runs: SyncRunRepository,
        session: AsyncSession,
        client: NseUdiffClient | None = None,
        *,
        upsert_chunk: int = 1_000,
    ) -> None:
        self._symbols = symbols
        self._prices = prices
        self._sync_runs = sync_runs
        self._session = session
        self._client = client or NseUdiffClient()
        self._chunk = upsert_chunk

    async def ingest_range(self, from_date: date, to_date: date) -> NseEodIngestResult:
        if from_date > to_date:
            raise ValueError("from_date must be <= to_date")

        run = await self._sync_runs.create(SyncJobType.EOD_PRICES.value)
        await self._session.commit()
        try:
            id_map = await self._symbols.get_active_symbol_id_map()
            bars = self._client.fetch_range(from_date, to_date)
            sessions = sorted({b.trading_date for b in bars})
            rows, unmatched = bars_to_price_rows(bars, id_map)
            matched_symbols = {r["symbol_id"] for r in rows}

            upserted = 0
            for i in range(0, len(rows), self._chunk):
                chunk = rows[i : i + self._chunk]
                upserted += await self._prices.upsert_batch(chunk)
                await self._session.commit()

            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()
            return NseEodIngestResult(
                from_date=from_date,
                to_date=to_date,
                sessions_found=len(sessions),
                candles_upserted=upserted,
                unmatched_symbols=unmatched,
                symbols_matched=len(matched_symbols),
            )
        except Exception as exc:
            await self._session.rollback()
            try:
                await self._sync_runs.complete_failed(run.id, str(exc)[:2000])
                await self._session.commit()
            except Exception:
                await self._session.rollback()
            raise


def default_recent_window(*, calendar_days: int = 10) -> tuple[date, date]:
    to_date = date.today()
    from_date = to_date - timedelta(days=calendar_days)
    return from_date, to_date
