"""The market page in one payload: a plain-words read, stage analysis with stage flow,
and the internals behind them (participation, highs − lows, advance / decline, 4% movers,
size leadership, breakouts held vs failed).

All NSE EQ stocks with prices, split/bonus-adjusted (close × adj_factor). One pass over
~510 sessions builds every series; the result is cached per as-of date.

Stages (Weinstein, on the 150-day average ≈ 30 weeks):
  2 Uptrend   close above a rising 150-day average (up > 1% over 20 sessions)
  4 Downtrend close below a falling 150-day average (down > 1% over 20 sessions)
  3 Top       neither, after a rise (the average is higher than 60 sessions ago)
  1 Base      neither, after a fall or a long flat spell
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date
from typing import Any

import numpy as np
import pandas as pd
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.sessions import trading_dates

log = logging.getLogger(__name__)

SHOW = 260  # sessions on the page (1 year)
LOOK = 260  # extra history for 200-day averages and 52-week highs
STAGE_NAMES = {1: "Base", 2: "Uptrend", 3: "Top", 4: "Downtrend"}
SIZE_CODES = {"large": "NIFTY50", "mid": "NIFTYMIDCAP150", "small": "NIFTYSMALLCAP250"}

_PRICES = text(
    """
    SELECT p.trading_date, s.symbol, (p.close * p.adj_factor)::float8 AS close, p.change_pct::float8 AS chg
    FROM daily_prices p JOIN symbols s ON s.id = p.symbol_id
    WHERE p.trading_date >= :start AND p.trading_date <= :asof AND s.series = 'EQ'
    """
)
_INDEX = text("SELECT code, trading_date, close::float8 FROM index_prices WHERE code = ANY(:codes) AND trading_date >= :start AND trading_date <= :asof")
_META = text(
    """
    SELECT s.symbol, s.name, m.industry, dm.rs_rating
    FROM symbols s
    LEFT JOIN symbol_meta m ON m.symbol_id = s.id
    LEFT JOIN daily_metrics dm ON dm.symbol_id = s.id AND dm.asof_date = :asof
    WHERE s.symbol = ANY(:syms)
    """
)


@dataclass
class _Built:
    payload: dict[str, Any]
    stage_today: pd.Series  # symbol -> stage (1..4)
    stage_week_ago: pd.Series
    close: pd.Series
    chg: pd.Series


_cache: dict[date, _Built] = {}


def _round(a: pd.Series | np.ndarray, d: int = 1) -> list[float | None]:
    out = []
    for v in np.asarray(a, dtype=float):
        out.append(None if not np.isfinite(v) else round(float(v), d))
    return out


def classify_stages(close: pd.DataFrame) -> pd.DataFrame:
    """Stage per stock per day (NaN before 150 + 60 sessions of history). Pure; unit-tested."""
    ma = close.rolling(150, min_periods=150).mean()
    slope = ma / ma.shift(20) - 1
    was_rising = ma > ma.shift(60)
    st = pd.DataFrame(np.nan, index=close.index, columns=close.columns)
    known = ma.notna() & ma.shift(60).notna()
    up = (close > ma) & (slope > 0.01)
    down = (close < ma) & (slope < -0.01)
    st = st.mask(known, 1.0)
    st = st.mask(known & ~up & ~down & was_rising, 3.0)
    st = st.mask(known & down, 4.0)
    st = st.mask(known & up, 2.0)
    return st


def _read(s: dict[str, list], size: dict[str, Any]) -> list[dict[str, str]]:
    """Six plain-words verdicts from the latest values. Each has a word, a tone and one sentence."""

    def last(key: str, back: int = 0) -> float | None:
        vals = [v for v in s[key] if v is not None]
        return vals[-1 - back] if len(vals) > back else None

    out: list[dict[str, str]] = []
    r5 = last("r5")
    if r5 is not None:
        word, tone = ("Positive", "up") if r5 >= 1.5 else ("Negative", "down") if r5 <= 0.67 else ("Mixed", "neutral")
        if r5 >= 1:
            body = f"About {r5:.1f} stocks rose 4% or more in a day for each one that fell 4% this week."
        else:
            body = f"About {1 / r5:.1f} stocks fell 4% or more in a day for each one that rose 4% this week." if r5 > 0 else "Almost no stock rose 4% in a day this week."
        out.append({"key": "momentum", "title": "Momentum", "word": word, "tone": tone, "text": body})

    p20, nh = last("part20"), last("nhnl_1m")
    if p20 is not None and nh is not None:
        if p20 >= 55 and nh > 0:
            word, tone, body = "Up", "up", f"{p20:.0f}% of stocks are above their 20-day average and more are at one-month highs than lows."
        elif p20 <= 45 and nh < 0:
            word, tone, body = "Down", "down", f"Only {p20:.0f}% of stocks are above their 20-day average and more are at one-month lows than highs."
        else:
            word, tone, body = "Mixed", "neutral", f"{p20:.0f}% of stocks are above their 20-day average; one-month highs minus lows is {nh:+.0f}. The two point different ways."
        out.append({"key": "short", "title": "Short-term", "word": word, "tone": tone, "text": body})

    p200 = last("part200")
    if p200 is not None:
        word, tone = ("Up", "up") if p200 >= 60 else ("Down", "down") if p200 <= 40 else ("Mixed", "neutral")
        out.append({"key": "big", "title": "Big trend", "word": word, "tone": tone, "text": f"About {round(p200 / 10)} in 10 stocks are above their 200-day average, the long-term trend line."})

    held = [v for v in s["bo_held"][-10:] if v is not None]
    failed = [v for v in s["bo_failed"][-10:] if v is not None]
    if held and (sum(held) + sum(failed)) > 0:
        rate = sum(held) / (sum(held) + sum(failed)) * 100
        word, tone = ("Working", "up") if rate >= 60 else ("Failing", "down") if rate <= 40 else ("Mixed", "neutral")
        out.append({"key": "breakouts", "title": "Breakouts", "word": word, "tone": tone, "text": f"{rate:.0f}% of new 20-day highs from a week earlier are still above the level they cleared (last 10 sessions)."})

    if p20 is not None:
        if p20 >= 85:
            word, tone, body = "Stretched", "down", f"{p20:.0f}% of stocks are above their 20-day average. Readings this high usually cool off."
        elif p20 <= 15:
            word, tone, body = "Washed out", "up", f"Only {p20:.0f}% of stocks are above their 20-day average. Readings this low often come near short-term lows."
        else:
            word, tone, body = "Normal", "neutral", f"{p20:.0f}% of stocks are above their 20-day average, inside the usual 15–85% range."
        out.append({"key": "overdone", "title": "Overdone?", "word": word, "tone": tone, "text": body})

    rets = size.get("ret_3m") or {}
    if len(rets) == 3:
        lead = max(rets, key=lambda k: rets[k])
        spread = rets[lead] - sorted(rets.values())[-2]
        names = {"large": "Large caps", "mid": "Mid caps", "small": "Small caps"}
        word = "Even" if spread < 1 else f"{names[lead]} lead"
        body = "Over 3 months: " + ", ".join(f"{names[k]} {v:+.1f}%" for k, v in rets.items()) + "."
        out.append({"key": "leadership", "title": "Leadership", "word": word, "tone": "neutral", "text": body})
    return out


async def _build(session: AsyncSession, asof: date) -> _Built:
    dates = sorted(await trading_dates(session, asof, SHOW + LOOK))
    start = dates[0]
    rows = (await session.execute(_PRICES, {"start": start, "asof": asof})).all()
    df = pd.DataFrame(rows, columns=["d", "sym", "close", "chg"])
    close = df.pivot_table(index="d", columns="sym", values="close", aggfunc="last").sort_index()
    chg = df.pivot_table(index="d", columns="sym", values="chg", aggfunc="last").reindex(close.index)

    def above(n: int) -> pd.Series:
        ma = close.rolling(n, min_periods=n).mean()
        have = ma.notna() & close.notna()
        return (close > ma).where(have).sum(axis=1) / have.sum(axis=1).replace(0, np.nan) * 100

    def highs_lows(n: int) -> tuple[pd.Series, pd.Series]:
        hi = close.rolling(n, min_periods=n).max()
        lo = close.rolling(n, min_periods=n).min()
        return (close >= hi).sum(axis=1), (close <= lo).sum(axis=1)

    nh1, nl1 = highs_lows(21)
    nh52, nl52 = highs_lows(252)
    adv = (chg > 0).sum(axis=1)
    dec = (chg < 0).sum(axis=1)
    up4 = (chg >= 4).sum(axis=1)
    dn4 = (chg <= -4).sum(axis=1)

    # Breakouts: first close above the prior 20-session closing high; judged 5 sessions later.
    prior = close.shift(1).rolling(20, min_periods=20).max()
    bo = (close > prior) & (close.shift(1) <= prior.shift(1))
    level = prior.where(bo)
    later = close
    held = (bo.shift(5, fill_value=False) & (later >= level.shift(5))).sum(axis=1)
    failed = (bo.shift(5, fill_value=False) & (later < level.shift(5))).sum(axis=1)

    stages = classify_stages(close)

    show = close.index[-SHOW:]
    s: dict[str, list] = {
        "part20": _round(above(20).loc[show]),
        "part50": _round(above(50).loc[show]),
        "part200": _round(above(200).loc[show]),
        "nh_1m": _round(nh1.loc[show], 0),
        "nl_1m": _round(nl1.loc[show], 0),
        "nhnl_1m": _round((nh1 - nl1).loc[show], 0),
        "nh_52w": _round(nh52.loc[show], 0),
        "nl_52w": _round(nl52.loc[show], 0),
        "nhnl_52w": _round((nh52 - nl52).loc[show], 0),
        "adv": _round(adv.loc[show], 0),
        "dec": _round(dec.loc[show], 0),
        "ad20": _round((adv.rolling(20).sum() / dec.rolling(20).sum().replace(0, np.nan)).loc[show], 2),
        "ad40": _round((adv.rolling(40).sum() / dec.rolling(40).sum().replace(0, np.nan)).loc[show], 2),
        "ad_line": _round((adv - dec).loc[show].cumsum(), 0),
        "up4": _round(up4.loc[show], 0),
        "dn4": _round(dn4.loc[show], 0),
        "r5": _round((up4.rolling(5).sum() / dn4.rolling(5).sum().replace(0, np.nan)).loc[show], 2),
        "r10": _round((up4.rolling(10).sum() / dn4.rolling(10).sum().replace(0, np.nan)).loc[show], 2),
        "bo_held": _round(held.loc[show], 0),
        "bo_failed": _round(failed.loc[show], 0),
        "bo_net": _round((held - failed).loc[show], 0),
    }

    # Size leadership from index closes (indexed to the window start on the client).
    idx_rows = (await session.execute(_INDEX, {"codes": list(SIZE_CODES.values()) + ["NIFTY500"], "start": show[0], "asof": asof})).all()
    idx = pd.DataFrame(idx_rows, columns=["code", "d", "close"]).pivot_table(index="d", columns="code", values="close").reindex(show).ffill()
    size: dict[str, Any] = {k: _round(idx[c], 2) if c in idx else [] for k, c in SIZE_CODES.items()}
    size["nifty500"] = _round(idx["NIFTY500"], 2) if "NIFTY500" in idx else []
    if len(idx) > 63:
        size["ret_3m"] = {k: round(float(idx[c].iloc[-1] / idx[c].iloc[-64] * 100 - 100), 1) for k, c in SIZE_CODES.items() if c in idx}

    # Stage counts over the last month, with 1D / 1W / 1M changes, and the weekly flow.
    st_last = stages.iloc[-1].dropna().astype(int)
    total = int(len(st_last))

    def counts(row: pd.Series) -> dict[int, int]:
        r = row.dropna().astype(int)
        return {k: int((r == k).sum()) for k in STAGE_NAMES}

    now = counts(stages.iloc[-1])
    ago = {n: counts(stages.iloc[-1 - n]) for n in (1, 5, 21)}
    stage_hist = {str(k): [int((stages.loc[d].dropna() == k).sum()) for d in show[-63:]] for k in STAGE_NAMES}
    week_ago = stages.iloc[-6]
    flow_pairs = [(1, 2), (3, 2), (2, 3), (3, 4), (2, 4), (4, 1)]
    both = pd.concat([week_ago.rename("a"), stages.iloc[-1].rename("b")], axis=1).dropna().astype(int)
    flow = [{"from": a, "to": b, "count": int(((both.a == a) & (both.b == b)).sum())} for a, b in flow_pairs]

    payload = {
        "asof": asof.isoformat(),
        "dates": [d.isoformat() for d in show],
        "universe_n": int(close.iloc[-1].notna().sum()),
        "series": s,
        "size": size,
        "stages": {
            "total": total,
            "names": {str(k): v for k, v in STAGE_NAMES.items()},
            "now": {str(k): v for k, v in now.items()},
            "change": {lbl: {str(k): now[k] - ago[n][k] for k in STAGE_NAMES} for lbl, n in (("1d", 1), ("1w", 5), ("1m", 21))},
            "history": stage_hist,
            "history_dates": [d.isoformat() for d in show[-63:]],
            "flow": flow,
            "rule": "Weinstein stages on the 150-day average: Uptrend = close above a rising average; Downtrend = close below a falling one; Top = flattening after a rise; Base = flattening after a fall.",
        },
    }
    payload["read"] = _read(s, size)
    return _Built(payload, stages.iloc[-1], week_ago, close.iloc[-1], chg.iloc[-1])


class MarketReadService:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def _get(self, asof: date) -> _Built:
        hit = _cache.get(asof)
        if hit is None:
            if len(_cache) > 4:
                _cache.clear()
            hit = _cache[asof] = await _build(self._s, asof)
        return hit

    async def read(self, asof: date) -> dict[str, Any]:
        return (await self._get(asof)).payload

    async def stage_list(self, asof: date, stage: int, came_from: int | None = None, limit: int = 300) -> dict[str, Any]:
        """Stocks in a stage today (optionally only those that moved in from `came_from` this week), strongest RS first."""
        b = await self._get(asof)
        today = b.stage_today.dropna().astype(int)
        mask = today == stage
        if came_from is not None:
            prev = b.stage_week_ago.reindex(today.index)
            mask &= prev == came_from
        syms = list(today[mask].index)
        meta = {r.symbol: r for r in (await self._s.execute(_META, {"asof": asof, "syms": syms})).all()} if syms else {}
        rows = [
            {
                "symbol": sym,
                "name": getattr(meta.get(sym), "name", None),
                "industry": getattr(meta.get(sym), "industry", None),
                "rs_rating": getattr(meta.get(sym), "rs_rating", None),
                "close": None if pd.isna(b.close.get(sym)) else round(float(b.close[sym]), 2),
                "change_pct": None if pd.isna(b.chg.get(sym)) else round(float(b.chg[sym]), 2),
            }
            for sym in syms
        ]
        rows.sort(key=lambda r: -(r["rs_rating"] or 0))
        return {"asof": asof.isoformat(), "stage": stage, "from": came_from, "count": len(rows), "rows": rows[:limit]}
