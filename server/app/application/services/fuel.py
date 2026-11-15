"""Fuel + early-leader maths. Pure functions, no DB.

"Fuel" answers one question about a stock that has already moved: is there
room left, or is it stretched? Everything here is a disclosed formula on our
own adjusted EOD series -- not a prediction.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

# A "burst" day (Pradeep Bonde's 4% breakout): up 4%+ on more volume than the
# day before, with at least 100k shares and Rs 1 Cr traded so illiquid prints
# don't count. The 25% cap drops relisting / bad-prev-close discontinuities.
BURST_MIN_PCT = 4.0
BURST_MAX_PCT = 25.0
BURST_MIN_VOLUME = 100_000
BURST_MIN_TURNOVER_CR = 1.0
BURST_WINDOW = 63

# Tunable reads. ext_atr = (close - SMA50) / ATR14.
EXT_ATR_RUNNING = 4.0
EXT_ATR_EXTENDED = 7.0
RUN_PCT_EXTENDED = 100.0
FRESH_BURST_DAYS = 10

DOWN_DAY_PCT = -0.5
DOWN_CAPTURE_WINDOW = 126
DOWN_CAPTURE_MIN_DAYS = 8
RS_LINE_WINDOW = 252
RS_LINE_MIN_POINTS = 120


def is_burst(prev_close: float, close: float, prev_volume: float, volume: float) -> bool:
    if prev_close <= 0:
        return False
    pct = (close / prev_close - 1.0) * 100.0
    return (
        BURST_MIN_PCT <= pct <= BURST_MAX_PCT
        and volume > prev_volume
        and volume >= BURST_MIN_VOLUME
        and close * volume / 1e7 >= BURST_MIN_TURNOVER_CR
    )


def count_bursts(
    closes: Sequence[float], volumes: Sequence[float], window: int = BURST_WINDOW
) -> tuple[int, int | None]:
    """(burst days in the last `window` sessions, sessions since the latest one)."""
    n = len(closes)
    count = 0
    since: int | None = None
    for i in range(max(1, n - window), n):
        if is_burst(closes[i - 1], closes[i], volumes[i - 1], volumes[i]):
            count += 1
            since = n - 1 - i
    return count, since


def down_capture(
    stock_returns: Sequence[float], bench_returns: Sequence[float]
) -> float | None:
    """Mean stock return / mean benchmark return on benchmark down-days.

    Inputs are aligned daily % returns. Below 1 = fell less than the market;
    below 0 = rose on days the market fell. None without enough down-days.
    """
    pairs = [(s, b) for s, b in zip(stock_returns, bench_returns) if b <= DOWN_DAY_PCT]
    if len(pairs) < DOWN_CAPTURE_MIN_DAYS:
        return None
    bench_mean = sum(b for _, b in pairs) / len(pairs)
    if bench_mean >= 0:
        return None
    return (sum(s for s, _ in pairs) / len(pairs)) / bench_mean


def rs_line_state(
    closes: Sequence[float], bench_closes: Sequence[float]
) -> tuple[bool | None, bool | None]:
    """(RS line at a new high, RS line at a new high before price).

    RS line = stock close / benchmark close, aligned by date. "New high" is the
    highest value of the trailing 252 aligned sessions. "Leads" means the line
    made that high while price is still under its own high for the same window
    -- relative strength showing up before the price breakout.
    """
    closes = closes[-RS_LINE_WINDOW:]
    bench_closes = bench_closes[-RS_LINE_WINDOW:]
    if len(closes) < RS_LINE_MIN_POINTS or len(closes) != len(bench_closes):
        return None, None
    ratios = [c / b for c, b in zip(closes, bench_closes) if b > 0]
    if len(ratios) != len(closes):
        return None, None
    at_high = ratios[-1] >= max(ratios)
    return at_high, at_high and closes[-1] < max(closes)


@dataclass(frozen=True, slots=True)
class FuelRead:
    state: str
    label: str
    reasons: tuple[str, ...]


FUEL_LABELS = {
    "broken": "Broken",
    "base": "Basing",
    "coiled": "Coiled",
    "fresh": "Fresh move",
    "resting": "Resting in trend",
    "running": "Running",
    "extended": "Extended",
}


def fuel_read(
    *,
    close: float | None,
    sma_50: float | None,
    sma_200: float | None,
    ext_atr: float | None,
    run_pct: float | None,
    bursts_3m: int | None,
    days_since_burst: int | None,
    vcp_ready: bool | None = None,
    bb_squeeze: bool | None = None,
) -> FuelRead | None:
    """One-word read of where a stock is in its move, with the numbers behind it."""
    if close is None or sma_50 is None:
        return None
    reasons: list[str] = []
    if ext_atr is not None:
        reasons.append(f"{ext_atr:+.1f} ATR from the 50-day average")
    if run_pct is not None:
        reasons.append(f"{run_pct:.0f}% above its 3-month low")
    if bursts_3m:
        when = "today" if days_since_burst == 0 else f"{days_since_burst} sessions ago"
        reasons.append(f"{bursts_3m} burst day{'s' if bursts_3m != 1 else ''} in 3 months, latest {when}")
    else:
        reasons.append("No burst day in 3 months")

    below_50 = close < sma_50
    if below_50 and sma_200 is not None and close < sma_200:
        state = "broken"
    elif below_50:
        state = "base"
    elif (ext_atr is not None and ext_atr >= EXT_ATR_EXTENDED) or (
        run_pct is not None and run_pct >= RUN_PCT_EXTENDED
    ):
        state = "extended"
    elif ext_atr is not None and ext_atr >= EXT_ATR_RUNNING:
        state = "running"
    elif vcp_ready or bb_squeeze:
        state = "coiled"
        reasons.append("Volatility contracted")
    elif days_since_burst is not None and days_since_burst <= FRESH_BURST_DAYS:
        state = "fresh"
    else:
        state = "resting"
    return FuelRead(state=state, label=FUEL_LABELS[state], reasons=tuple(reasons))
