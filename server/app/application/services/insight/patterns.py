"""Base and breakout detection (O'Neil / Minervini style) on daily bars.

Pure functions, no database: the chart layer, the pattern scanner and tests all call
`find_bases`. Inputs are split-adjusted daily bars.

A base starts at a swing high that followed a real advance (≥ 20% off the low of the
previous ~6 months). It lasts while price stays below that high, and ends at the
first close above the pivot (a breakout) or is still forming today. Then it is
classified:

  flat base        ≥ 5 weeks, ≤ 15% deep
  cup with handle  ≥ 7 weeks, 12–40% deep, low in the middle, right side back near the
                   high, then a short shallow handle in the upper half; pivot = handle high
  cup              the same without a handle; pivot = the left-side high
  double bottom    two lows within ~4% of each other ≥ 3 weeks apart; pivot = the middle peak
  VCP              two or more pullbacks, each shallower than the one before
  consolidation    anything else 3–65 weeks long and ≤ 40% deep

Everything is measured on what was known at the time: a base's breakout is the first
close above its pivot *after* the base formed.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date


@dataclass(slots=True)
class Day:
    d: date
    open: float
    high: float
    low: float
    close: float
    volume: float


@dataclass
class Base:
    kind: str
    start: int  # index of the left-side high
    end: int  # last index inside the base (day before breakout, or today)
    high: float
    low: float
    low_at: int
    pivot: float
    depth_pct: float
    weeks: float
    contractions: list[float] = field(default_factory=list)
    handle_start: int | None = None
    formed: int = 0  # first index at which the pivot was known (no look-ahead)
    breakout: int | None = None  # index of the breakout day
    breakout_volume_x: float | None = None
    status: str = "forming"  # forming | breakout | extended | failed | done
    number: int = 1  # base count in the current uptrend
    gain_20: float | None = None  # % from pivot, 20 sessions after breakout
    gain_60: float | None = None

    @property
    def name(self) -> str:
        return {
            "flat": "Flat base",
            "cup_handle": "Cup with handle",
            "cup": "Cup",
            "double_bottom": "Double bottom",
            "vcp": "VCP",
            "consolidation": "Consolidation",
        }[self.kind]


MIN_LEN = 15
MAX_LEN = 325
SWING = 10  # bars each side for a swing high
PRIOR_ADVANCE = 0.20
BUY_RANGE = 0.05


def _swing_high(days: list[Day], i: int) -> bool:
    lo = max(0, i - SWING)
    hi = min(len(days), i + SWING + 1)
    h = days[i].high
    return all(days[j].high <= h for j in range(lo, hi))


def _zigzag_lows(days: list[Day], a: int, b: int, pct: float = 0.04) -> list[tuple[int, int, float]]:
    """Pullbacks inside [a, b]: (peak index, trough index, depth %) with ≥ pct swings."""
    out = []
    peak = a
    trough = a
    falling = True
    for i in range(a + 1, b + 1):
        if falling:
            if days[i].low < days[trough].low:
                trough = i
            elif days[i].high >= days[trough].low * (1 + pct):
                depth = (days[peak].high - days[trough].low) / days[peak].high * 100
                if depth >= pct * 100:
                    out.append((peak, trough, depth))
                falling = False
                peak = i
        else:
            if days[i].high > days[peak].high:
                peak = i
            elif days[i].low <= days[peak].high * (1 - pct):
                falling = True
                trough = i
    if falling and trough > peak:
        depth = (days[peak].high - days[trough].low) / days[peak].high * 100
        if depth >= pct * 100:
            out.append((peak, trough, depth))
    return out


def _classify(days: list[Day], s: int, e: int, high: float) -> Base | None:
    n = e - s + 1
    if n < MIN_LEN or n > MAX_LEN:
        return None
    low_at = min(range(s, e + 1), key=lambda i: days[i].low)
    low = days[low_at].low
    depth = (high - low) / high * 100
    if depth > 50:
        return None
    weeks = n / 5
    pulls = _zigzag_lows(days, s, e)
    contractions = [round(p[2], 1) for p in pulls]
    base = Base("consolidation", s, e, high, low, low_at, high, round(depth, 1), round(weeks, 1), contractions, formed=s + MIN_LEN)

    # Flat base
    if n >= 25 and depth <= 15:
        base.kind = "flat"
        return base

    # Cup with handle first (most specific); a plain cup is decided after VCP / double bottom.
    # Walk the right side: each new high closes the handle before it, if that handle was
    # 1–5 weeks long, ≤ 12% deep and in the upper half of the cup.
    plain_cup = False
    if n >= 35 and 12 <= depth <= 40 and 0.2 <= (low_at - s) / n <= 0.8:
        mid = low + (high - low) / 2

        def handle_ok(a: int, b: int) -> bool:
            if not (5 <= b - a <= 25) or days[a].high < high * 0.85:
                return False
            h_low = min(days[i].low for i in range(a, b + 1))
            return (days[a].high - h_low) / days[a].high * 100 <= 12 and h_low > mid and h_low < days[a].high * 0.97

        peak = low_at
        for k in range(low_at + 1, e + 1):
            if days[k].high > days[peak].high:
                if days[k].close > days[peak].high and handle_ok(peak, k - 1):
                    break  # handle found; peak is its high
                peak = k
        else:
            k = e + 1
        if days[peak].high >= high * 0.85:
            plain_cup = True
        if handle_ok(peak, k - 1):
            base.kind = "cup_handle"
            base.handle_start = peak
            base.pivot = days[peak].high
            base.formed = peak + 5
            base.end = k - 1
            return base

    # VCP: at least two pullbacks, each shallower; last one tight
    if len(contractions) >= 2 and all(b < a * 0.9 for a, b in zip(contractions, contractions[1:])) and contractions[-1] <= 12:
        base.kind = "vcp"
        base.pivot = max(days[i].high for i in range(pulls[-1][0], e + 1))
        base.formed = pulls[-1][1] + 1
        return base

    # Double bottom: two lows within 4%, ≥ 15 sessions apart, a real middle peak
    if n >= 30 and 12 <= depth <= 40:
        lows = sorted(((days[i].low, i) for i in range(s + 5, e + 1)), key=lambda x: x[0])
        first = lows[0][1]
        for v, j in lows[1:40]:
            if abs(j - first) >= 15 and v <= days[first].low * 1.04:
                a, b = sorted((first, j))
                mid_hi = max(days[k].high for k in range(a, b + 1))
                if mid_hi >= days[a].low * 1.08:
                    base.kind = "double_bottom"
                    base.pivot = mid_hi
                    base.formed = b + 1
                    return base
                break

    if plain_cup:
        base.kind = "cup"
        return base

    if depth <= 40:
        return base
    return None


def find_bases(days: list[Day]) -> list[Base]:
    """All bases in the history, oldest first, with breakout, status and outcome."""
    out: list[Base] = []
    n = len(days)
    i = SWING
    vol50 = _rolling_avg([d.volume for d in days], 50)
    while i < n - MIN_LEN // 2:
        if not _swing_high(days, i) and i < n - 1:
            i += 1
            continue
        high = days[i].high
        prior_low = min((days[j].low for j in range(max(0, i - 125), i)), default=high)
        if prior_low <= 0 or high < prior_low * (1 + PRIOR_ADVANCE):
            i += 1
            continue
        # Base runs until a close above the left-side high (or to today).
        j = i + 1
        while j < n and days[j].close <= high:
            j += 1
        base = _classify(days, i, j - 1, high)
        if not base:
            i += 1
            continue
        # Breakout: first close above the pivot after the base (pivot can be under the high).
        # (Intraday highs inside the base can sit above the left-side high, so always search.)
        k = _first_close_above(days, base, i)
        if k is not None and k < n and days[k].close > base.pivot:
            base.breakout = k
            if vol50[k - 1]:
                base.breakout_volume_x = round(days[k].volume / vol50[k - 1], 2)
            base.end = k - 1
        _status(days, base)
        out.append(base)
        i = (base.breakout or n) + 1 if base.breakout else n
    _number(days, out)
    return out


def _first_close_above(days: list[Day], base: Base, s: int) -> int | None:
    for k in range(max(base.formed, s + 1), len(days)):
        if days[k].close > base.pivot:
            return k
    return None


def _status(days: list[Day], b: Base) -> None:
    last = len(days) - 1
    if b.breakout is None:
        b.status = "forming"
        return
    k = b.breakout
    if k + 20 < len(days):
        b.gain_20 = round((days[k + 20].close / b.pivot - 1) * 100, 1)
    if k + 60 < len(days):
        b.gain_60 = round((days[k + 60].close / b.pivot - 1) * 100, 1)
    after = days[k : last + 1]
    if any(d.close < b.pivot * 0.92 for d in after[:40]):
        b.status = "failed"
    elif last - k <= 5 and days[last].close <= b.pivot * (1 + BUY_RANGE):
        b.status = "breakout"
    elif last - k <= 60 and days[last].close > b.pivot * (1 + BUY_RANGE):
        b.status = "extended"
    else:
        b.status = "done"


def _number(days: list[Day], bases: list[Base]) -> None:
    """Base count: resets when a base undercuts the previous base's low (trend broken)."""
    count = 0
    prev: Base | None = None
    for b in bases:
        if prev is None or b.low < prev.low or (prev.status == "failed"):
            count = 1
        else:
            count += 1
        b.number = count
        prev = b


def _rolling_avg(v: list[float], n: int) -> list[float | None]:
    out: list[float | None] = []
    s = 0.0
    for i, x in enumerate(v):
        s += x
        if i >= n:
            s -= v[i - n]
        out.append(s / n if i >= n - 1 else None)
    return out


def stop_for(b: Base, days: list[Day]) -> float:
    """A sensible stop: the handle / last contraction low, but no more than 8% under the pivot."""
    lo = b.low
    if b.handle_start is not None:
        lo = min(d.low for d in days[b.handle_start : b.end + 1])
    return round(max(lo, b.pivot * 0.92), 2)
