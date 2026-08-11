from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

from app.domain.entities import SyncJobType
from app.domain.repositories import DailyPriceRepository, SymbolRepository, SyncRunRepository
from app.infrastructure.kite.historical import DailyCandle, KiteHistoricalClient
from app.infrastructure.kite.instruments import KiteInstrumentsClient


@dataclass(frozen=True, slots=True)
class TokenResolveResult:
    matched: int
    missing: int


@dataclass(frozen=True, slots=True)
class EodIngestResult:
    trading_dates: tuple[date, ...]
    symbols_attempted: int
    candles_upserted: int
    failures: int


class UniverseEnrichmentService:
    """Attach Kite instrument tokens to symbols from the public instruments dump."""

    def __init__(
        self,
        symbols: SymbolRepository,
        instruments: KiteInstrumentsClient,
        sync_runs: SyncRunRepository,
    ) -> None:
        self._symbols = symbols
        self._instruments = instruments
        self._sync_runs = sync_runs

    async def resolve_tokens(self) -> TokenResolveResult:
        run = await self._sync_runs.create(SyncJobType.UNIVERSE.value)
        try:
            token_map = await self._instruments.fetch_nse_equity_tokens()
            matched = await self._symbols.apply_kite_tokens(token_map)
            active = await self._symbols.list_active()
            missing = sum(1 for s in active if s.kite_instrument_token is None)
            await self._sync_runs.complete_success(run.id, matched)
            return TokenResolveResult(matched=matched, missing=missing)
        except Exception as exc:
            await self._sync_runs.complete_failed(run.id, str(exc))
            raise


class EodIngestService:
    """Pull day candles from Kite and upsert into daily_prices."""

    def __init__(
        self,
        symbols: SymbolRepository,
        prices: DailyPriceRepository,
        historical: KiteHistoricalClient,
        sync_runs: SyncRunRepository,
        *,
        request_pause_seconds: float = 0.35,
    ) -> None:
        self._symbols = symbols
        self._prices = prices
        self._historical = historical
        self._sync_runs = sync_runs
        self._pause = request_pause_seconds

    async def ingest(
        self,
        from_date: date,
        to_date: date,
        *,
        limit: int | None = None,
        only_missing_token: bool = False,
    ) -> EodIngestResult:
        run = await self._sync_runs.create(SyncJobType.EOD_PRICES.value)
        try:
            symbols = await self._symbols.list_active_with_tokens(limit=limit)
            if only_missing_token:
                symbols = [s for s in symbols if s.kite_instrument_token]

            upserted = 0
            failures = 0
            dates_seen: set[date] = set()

            for symbol in symbols:
                token = symbol.kite_instrument_token
                if token is None:
                    failures += 1
                    continue
                try:
                    candles = await self._historical.get_daily_candles(token, from_date, to_date)
                    rows = _candles_to_price_rows(symbol.id, candles)
                    if rows:
                        upserted += await self._prices.upsert_batch(rows)
                        dates_seen.update(r["trading_date"] for r in rows)
                except Exception:
                    failures += 1
                if self._pause > 0:
                    await asyncio.sleep(self._pause)

            await self._sync_runs.complete_success(run.id, upserted)
            return EodIngestResult(
                trading_dates=tuple(sorted(dates_seen)),
                symbols_attempted=len(symbols),
                candles_upserted=upserted,
                failures=failures,
            )
        except Exception as exc:
            await self._sync_runs.complete_failed(run.id, str(exc))
            raise


def _candles_to_price_rows(symbol_id: UUID, candles: list[DailyCandle]) -> list[dict]:
    """Convert Kite day candles to daily_prices rows with prev_close + change_pct."""
    ordered = sorted(candles, key=lambda c: c.trading_date)
    rows: list[dict] = []
    prev_close: Decimal | None = None
    for candle in ordered:
        change_pct: Decimal | None = None
        if prev_close is not None and prev_close != 0:
            change_pct = ((candle.close - prev_close) / prev_close * Decimal("100")).quantize(
                Decimal("0.0001")
            )
        rows.append(
            {
                "id": uuid4(),
                "trading_date": candle.trading_date,
                "symbol_id": symbol_id,
                "open": candle.open,
                "high": candle.high,
                "low": candle.low,
                "close": candle.close,
                "volume": candle.volume,
                "prev_close": prev_close,
                "change_pct": change_pct,
            }
        )
        prev_close = candle.close
    return rows


def default_lookback_window(*, days: int = 10) -> tuple[date, date]:
    """Inclusive window ending today — enough to compute prev_close for latest session."""
    to_date = date.today()
    from_date = to_date - timedelta(days=days)
    return from_date, to_date
