"""Ingest NSE EOD from TejHQ Hugging Face parquet into daily_prices."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Callable

from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.eod_bar_rows import bars_to_price_rows
from app.domain.entities import SyncJobType
from app.domain.repositories import DailyPriceRepository, SymbolRepository, SyncRunRepository
from app.infrastructure.tej.client import TejMarketsClient

ProgressFn = Callable[[str], None]


@dataclass(frozen=True, slots=True)
class TejEodIngestResult:
    from_date: date
    to_date: date
    sessions_found: int
    candles_upserted: int
    unmatched_symbols: int
    symbols_matched: int


class TejEodIngestService:
    """Map Tej NSE bars onto our symbols universe and upsert daily_prices.

    Processes one calendar year at a time so Ctrl+C keeps earlier years and
    the terminal shows progress (downloads used to look "stuck" during upsert).
    """

    def __init__(
        self,
        symbols: SymbolRepository,
        prices: DailyPriceRepository,
        sync_runs: SyncRunRepository,
        session: AsyncSession,
        client: TejMarketsClient | None = None,
        *,
        upsert_chunk: int = 2_000,
        on_progress: ProgressFn | None = None,
    ) -> None:
        self._symbols = symbols
        self._prices = prices
        self._sync_runs = sync_runs
        self._session = session
        self._client = client or TejMarketsClient()
        self._chunk = upsert_chunk
        self._progress = on_progress or (lambda _msg: None)

    async def ingest_range(self, from_date: date, to_date: date) -> TejEodIngestResult:
        if from_date > to_date:
            raise ValueError("from_date must be <= to_date")

        run = await self._sync_runs.create(SyncJobType.EOD_PRICES.value)
        await self._session.commit()
        try:
            id_map = await self._symbols.get_active_symbol_id_map()
            total_upserted = 0
            total_unmatched = 0
            sessions: set[date] = set()
            matched_symbols: set = set()

            for year in range(from_date.year, to_date.year + 1):
                y_from = max(from_date, date(year, 1, 1))
                y_to = min(to_date, date(year, 12, 31))
                self._progress(f"[{year}] loading parquet / slicing {y_from} → {y_to} …")
                bars = self._client.fetch_range(y_from, y_to)
                if not bars:
                    self._progress(f"[{year}] no bars (file missing or empty slice)")
                    continue

                year_sessions = {b.trading_date for b in bars}
                sessions |= year_sessions
                rows, unmatched = bars_to_price_rows(bars, id_map)
                total_unmatched += unmatched
                matched_symbols |= {r["symbol_id"] for r in rows}

                self._progress(
                    f"[{year}] upserting {len(rows):,} rows "
                    f"({len(year_sessions)} sessions) …"
                )
                upserted = 0
                total_chunks = max(1, (len(rows) + self._chunk - 1) // self._chunk)
                for i in range(0, len(rows), self._chunk):
                    chunk = rows[i : i + self._chunk]
                    upserted += await self._prices.upsert_batch(chunk)
                    await self._session.commit()
                    chunk_i = i // self._chunk + 1
                    if chunk_i == 1 or chunk_i == total_chunks or chunk_i % 25 == 0:
                        self._progress(
                            f"[{year}]   chunk {chunk_i}/{total_chunks} "
                            f"({upserted:,} rows)"
                        )

                total_upserted += upserted
                self._progress(f"[{year}] done — {upserted:,} candles")

            await self._sync_runs.complete_success(run.id, total_upserted)
            await self._session.commit()
            return TejEodIngestResult(
                from_date=from_date,
                to_date=to_date,
                sessions_found=len(sessions),
                candles_upserted=total_upserted,
                unmatched_symbols=total_unmatched,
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
