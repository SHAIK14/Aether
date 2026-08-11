"""Dual EOD ingest: NSE CM-UDiFF primary, TejHQ fallback per missing session."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.eod_bar_rows import bars_to_price_rows
from app.domain.entities import SyncJobType
from app.domain.repositories import DailyPriceRepository, SymbolRepository, SyncRunRepository
from app.infrastructure.nse.udiff import NseUdiffClient, NseUdiffError, iter_calendar_days
from app.infrastructure.tej.client import TejMarketsClient


@dataclass(frozen=True, slots=True)
class DualEodIngestResult:
    from_date: date
    to_date: date
    sessions_nse: int
    sessions_tej_fallback: int
    sessions_missing: int
    candles_upserted: int
    unmatched_symbols: int
    symbols_matched: int
    nse_errors: list[str] = field(default_factory=list)
    missing_dates: list[date] = field(default_factory=list)


class DualEodIngestService:
    """Prefer official NSE UDiFF; fill gaps from TejHQ parquet."""

    def __init__(
        self,
        symbols: SymbolRepository,
        prices: DailyPriceRepository,
        sync_runs: SyncRunRepository,
        session: AsyncSession,
        nse: NseUdiffClient | None = None,
        tej: TejMarketsClient | None = None,
        *,
        upsert_chunk: int = 1_000,
    ) -> None:
        self._symbols = symbols
        self._prices = prices
        self._sync_runs = sync_runs
        self._session = session
        self._nse = nse or NseUdiffClient()
        self._tej = tej or TejMarketsClient()
        self._chunk = upsert_chunk

    async def ingest_range(self, from_date: date, to_date: date) -> DualEodIngestResult:
        if from_date > to_date:
            raise ValueError("from_date must be <= to_date")

        run = await self._sync_runs.create(SyncJobType.EOD_PRICES.value)
        await self._session.commit()
        try:
            id_map = await self._symbols.get_active_symbol_id_map()
            all_bars = []
            sessions_nse = 0
            sessions_tej = 0
            missing: list[date] = []
            nse_errors: list[str] = []

            for day in iter_calendar_days(from_date, to_date):
                if day.weekday() >= 5:
                    continue

                day_bars = None
                try:
                    day_bars = self._nse.fetch_day(day)
                except NseUdiffError as exc:
                    nse_errors.append(f"{day}: {exc}")
                    day_bars = None

                if day_bars:
                    all_bars.extend(day_bars)
                    sessions_nse += 1
                    continue

                tej_bars = self._tej.fetch_day(day)
                if tej_bars:
                    all_bars.extend(tej_bars)
                    sessions_tej += 1
                else:
                    # Likely holiday — only count weekday gaps with no source
                    missing.append(day)

            rows, unmatched = bars_to_price_rows(all_bars, id_map)
            matched_symbols = {r["symbol_id"] for r in rows}

            upserted = 0
            for i in range(0, len(rows), self._chunk):
                chunk = rows[i : i + self._chunk]
                upserted += await self._prices.upsert_batch(chunk)
                await self._session.commit()

            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()
            return DualEodIngestResult(
                from_date=from_date,
                to_date=to_date,
                sessions_nse=sessions_nse,
                sessions_tej_fallback=sessions_tej,
                sessions_missing=len(missing),
                candles_upserted=upserted,
                unmatched_symbols=unmatched,
                symbols_matched=len(matched_symbols),
                nse_errors=nse_errors[:20],
                missing_dates=missing[:20],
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
