"""Reactions and base rates (docs/NEWS_ENGINE.md §10): "which catalysts actually work".

Reaction day: the filing's own session when it came during market hours, else the
next session (after-market, weekend and holiday filings react at the next open).
Returns run from the close before the reaction day to the close h sessions later
(h = 0 is the reaction day itself), and are compared with the market and the sector
over the same dates: the abnormal return.
"""

from __future__ import annotations

import statistics
from bisect import bisect_left, bisect_right
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime

import numpy as np

from news_engine.clock import CLOSE, ist

HORIZONS = (0, 1, 5, 20, 60)
CLIP = 0.5  # a ±50% move in a window is kept at ±50% (bad ticks, missed splits)
MIN_N = 20  # fewer events than this: shown, but flagged as thin
SURVIVORSHIP = "Price history covers stocks listed today, so companies that later died are missing; real averages would be a little worse."


def reaction_day(sessions: Sequence[date], published: datetime) -> date | None:
    t = ist(published)
    d = t.date()
    i = bisect_left(sessions, d)
    if i < len(sessions) and sessions[i] == d and t.time() <= CLOSE:
        return d
    j = bisect_right(sessions, d)
    return sessions[j] if j < len(sessions) else None


@dataclass
class PriceSeries:
    """One stock's adjusted closes and volumes; dates are date ordinals, ascending."""

    dates: np.ndarray
    close: np.ndarray
    volume: np.ndarray

    @classmethod
    def from_bars(cls, bars: dict[date, tuple[float, float, float]]) -> PriceSeries:
        ds = sorted(d for d, b in bars.items() if b[1])
        return cls(np.array([d.toordinal() for d in ds], dtype=np.int64), np.array([bars[d][1] for d in ds], dtype=float), np.array([bars[d][2] or 0.0 for d in ds], dtype=float))


@dataclass
class IndexSeries:
    dates: np.ndarray
    close: np.ndarray

    @classmethod
    def from_closes(cls, closes: dict[date, float]) -> IndexSeries:
        ds = sorted(d for d, c in closes.items() if c)
        return cls(np.array([d.toordinal() for d in ds], dtype=np.int64), np.array([closes[d] for d in ds], dtype=float))

    def at(self, d: int) -> float | None:
        i = int(np.searchsorted(self.dates, d, side="right")) - 1
        return float(self.close[i]) if i >= 0 else None

    def ret(self, a: int, b: int) -> float | None:
        x, y = self.at(a), self.at(b)
        return y / x - 1 if x and y else None


class PanelBench:
    """Buy-and-hold equal-weight benchmark over a panel of closes (stocks × dates):
    the market's return from a to b is the average of every stock's own return from
    a to b. Unlike a daily-rebalanced index it has no rebalancing drift, so a stock
    that does nothing special scores about zero. Results are cached per date pair."""

    def __init__(self, dates: np.ndarray, closes: np.ndarray, rows: np.ndarray | None = None) -> None:
        self.dates = dates
        self.c = closes if rows is None else closes[rows]
        self._cache: dict[tuple[int, int], float | None] = {}

    def _i(self, d: int) -> int:
        return int(np.searchsorted(self.dates, d, side="right")) - 1

    def ret(self, a: int, b: int) -> float | None:
        ia, ib = self._i(a), self._i(b)
        if ia < 0 or ib < 0:
            return None
        key = (ia, ib)
        if key in self._cache:
            return self._cache[key]
        x, y = self.c[:, ia], self.c[:, ib]
        ok = np.isfinite(x) & np.isfinite(y) & (x > 0)
        out = None
        if ok.sum() >= 5:
            out = float(np.clip(y[ok] / x[ok] - 1, -CLIP, CLIP).mean())
        self._cache[key] = out
        return out


def _clip(v: float) -> float:
    return max(-CLIP, min(CLIP, v))


def measure(published: datetime, stock: PriceSeries, market: IndexSeries | None, sector: IndexSeries | None, sessions: Sequence[date]) -> dict | None:
    """One event's reaction, or None when there is no price on or after the reaction day."""
    rd = reaction_day(sessions, published)
    if rd is None:
        return None
    o = rd.toordinal()
    i = int(np.searchsorted(stock.dates, o, side="left"))
    if i >= len(stock.dates) or i == 0:
        return None
    if int(stock.dates[i]) - o > 7:
        return None  # suspended around the event
    base_o = int(stock.dates[i - 1])
    base = float(stock.close[i - 1])
    if base <= 0:
        return None
    out: dict = {"reaction_date": date.fromordinal(int(stock.dates[i])), "base_date": date.fromordinal(base_o)}
    for h in HORIZONS:
        j = i + h
        if j >= len(stock.dates):
            out[f"r{h}"] = out[f"ar{h}"] = out[f"as{h}"] = None
            continue
        d = int(stock.dates[j])
        r = _clip(float(stock.close[j]) / base - 1)
        out[f"r{h}"] = round(r * 100, 3)
        m = market.ret(base_o, d) if market else None
        s = sector.ret(base_o, d) if sector else None
        out[f"ar{h}"] = round((r - m) * 100, 3) if m is not None else None
        out[f"as{h}"] = round((r - s) * 100, 3) if s is not None else None
    vols = stock.volume[max(0, i - 50) : i]
    avg = float(vols.mean()) if len(vols) else 0.0
    out["vol_ratio"] = round(float(stock.volume[i]) / avg, 2) if avg > 0 else None
    out["complete"] = out.get("r60") is not None
    return out


# ---- base rates -----------------------------------------------------------------

DIMENSIONS = (
    ("type",),
    ("type", "dir"),
    ("type", "size"),
    ("type", "cap"),
    ("type", "size", "cap"),
    ("type", "dir", "cap"),
    ("type", "window"),
)
STAT_H = (0, 1, 5, 20, 60)


@dataclass
class ReactionRow:
    type: str
    dir: str  # "+", "-", "0"
    size: str  # small | medium | large | none
    cap: str  # large | mid | small | micro | unknown
    window: str  # market | after_market | pre_market | weekend
    ar: dict[int, float | None]  # abnormal vs market, %, per horizon


def _stats(values: list[float]) -> dict:
    n = len(values)
    if not n:
        return {"n": 0}
    return {
        "n": n,
        "mean": round(sum(values) / n, 2),
        "median": round(statistics.median(values), 2),
        "pos": round(sum(v > 0 for v in values) / n * 100, 1),
    }


def base_rates(rows: Iterable[ReactionRow]) -> list[dict]:
    """Aggregates per type and per type × direction / size / cap band / filing window.
    Dimensions not used in a group are '*'."""
    groups: dict[tuple, dict[int, list[float]]] = defaultdict(lambda: defaultdict(list))
    for r in rows:
        vals = {"type": r.type, "dir": r.dir, "size": r.size, "cap": r.cap, "window": r.window}
        for dims in DIMENSIONS:
            key = tuple(vals[k] if k in dims else "*" for k in ("type", "dir", "size", "cap", "window"))
            for h in STAT_H:
                v = r.ar.get(h)
                if v is not None:
                    groups[key][h].append(v)
    out = []
    for key, per_h in groups.items():
        st = {f"h{h}": _stats(per_h.get(h, [])) for h in STAT_H}
        n = max(s.get("n", 0) for s in st.values())
        out.append({"type": key[0], "dir": key[1], "size": key[2], "cap": key[3], "window": key[4], "n": n, "thin": n < MIN_N, "stats": st})
    return out


def describe(rate: dict, label: str) -> str:
    """'Order win, large, small caps: 212 events, 20-day +4.1% vs market on average, 61% positive.'"""
    s20 = rate["stats"].get("h20", {})
    s5 = rate["stats"].get("h5", {})
    if not s20.get("n"):
        return f"{label}: not enough history yet."
    bits = [label]
    if rate["size"] not in ("*", "none"):
        bits.append(rate["size"])
    if rate["cap"] not in ("*", "unknown"):
        bits.append(f"{rate['cap']} caps")
    head = ", ".join(bits)
    fade = ""
    if s5.get("n") and s20["mean"] and abs(s5["mean"]) >= abs(s20["mean"]) * 0.7 and (s5["mean"] > 0) == (s20["mean"] > 0):
        fade = ", most of it in the first 5 days"
    thin = " (few events, treat with care)" if rate["thin"] else ""
    return f"{head}: {s20['n']} events, 20-day {s20['mean']:+.1f}% vs market on average, {s20['pos']:.0f}% positive{fade}{thin}."
