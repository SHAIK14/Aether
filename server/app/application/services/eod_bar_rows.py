"""Shared daily_prices row builder for EOD ingest engines."""

from __future__ import annotations

from decimal import Decimal
from typing import Protocol
from uuid import UUID


# NSE's normal equity price bands are far below this. Prints beyond 100% are
# stale previous closes, relistings, or corporate-action discontinuities and
# must not enter movers, breadth, or sector-conviction calculations.
MAX_CREDIBLE_DAILY_CHANGE_PCT = Decimal("100")


class HasDailyBarFields(Protocol):
    trading_date: object
    symbol: str
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int
    prev_close: Decimal | None


def bars_to_price_rows(
    bars: list[HasDailyBarFields],
    id_map: dict[str, UUID],
) -> tuple[list[dict], int]:
    """Map bars onto symbol_id rows for daily_prices upsert.

    Returns (rows, unmatched_bar_count).
    """
    rows: list[dict] = []
    unmatched = 0
    for bar in bars:
        symbol_id = id_map.get(bar.symbol)
        if symbol_id is None:
            unmatched += 1
            continue
        prev = bar.prev_close
        change_pct: Decimal | None = None
        if prev is not None and prev != 0:
            raw = ((bar.close - prev) / prev * Decimal("100")).quantize(Decimal("0.0001"))
            if abs(raw) <= MAX_CREDIBLE_DAILY_CHANGE_PCT:
                change_pct = raw
        rows.append(
            {
                "trading_date": bar.trading_date,
                "symbol_id": symbol_id,
                "open": bar.open,
                "high": bar.high,
                "low": bar.low,
                "close": bar.close,
                "volume": bar.volume,
                "prev_close": prev,
                "change_pct": change_pct,
            }
        )
    return rows, unmatched
