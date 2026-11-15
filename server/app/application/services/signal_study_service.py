"""Track record of each signal: what happened after it fired, across years.

An "entry" is the first day a condition is true after being false, per stock,
read from signal_history. Entry and exit prices are adjusted closes from
daily_prices, N market sessions later. The baseline is every liquid stock
sampled every 20th session, so an edge is always relative to "just own
something liquid".

Not a trading simulation: no costs, no slippage, entries at the signal day's
close, overlapping holding periods, and history starts in April 2020 (a
strong market for most of the sample).
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.signal_history import FLAGS

HORIZONS = (5, 10, 20, 60)
MIN_TURNOVER_CR = 2.0  # entry-day traded value; keeps illiquid prints out
BASELINE_EVERY = 20


def _flag(name: str) -> str:
    return f"(flags & {FLAGS[name]}) > 0"


@dataclass(frozen=True, slots=True)
class Study:
    key: str
    label: str
    rule: str
    sql: str
    preset: str | None = None  # scan preset id, when one mirrors the rule


STUDIES: tuple[Study, ...] = (
    Study(
        "early_leaders",
        "Early Leaders",
        "RS up 10+ in a month, 1-month RS ≥ 80, above the 50-day, ≤ 4 ATR extended",
        f"rs_chg_1m >= 10 AND rs_1m >= 80 AND {_flag('above50')} AND ext_atr_x10 <= 40",
        "preset:early-leaders",
    ),
    Study(
        "fuel_left",
        "Repeat Movers · Fuel Left",
        "2+ burst days in 3 months, Stage-2 stack, RS ≥ 80, ≤ 4 ATR extended",
        f"bursts_3m >= 2 AND {_flag('trend_stack')} AND rs >= 80 AND ext_atr_x10 <= 40",
        "preset:fuel-left",
    ),
    Study("rs_90", "RS crosses 90", "RS rating moves to 90 or higher", "rs >= 90"),
    Study(
        "burst_leader",
        "Burst day in a leader",
        "Up 4%+ on rising volume with RS ≥ 80",
        f"{_flag('burst')} AND rs >= 80",
    ),
    Study(
        "stage2",
        "Stage 1→2 breakout",
        "Reclaims the 50/150/200-day averages on 1.5× volume",
        _flag("stage2"),
        "preset:base-breakout",
    ),
    Study(
        "pocket_pivot",
        "Pocket pivot in an uptrend",
        "Pocket pivot with a Stage-2 stack and RS ≥ 70",
        f"{_flag('pocket_pivot')} AND {_flag('trend_stack')} AND rs >= 70",
    ),
    Study(
        "squeeze",
        "Volatility squeeze in an uptrend",
        "Bollinger width at a 6-month low with a Stage-2 stack and RS ≥ 70",
        f"{_flag('bb_squeeze')} AND {_flag('trend_stack')} AND rs >= 70",
    ),
    Study(
        "rs_line_leads",
        "RS line leads price",
        "RS line at a 252-session high before price (data from mid-2024)",
        _flag("rs_line_leads"),
    ),
    Study(
        "extended",
        "Extended (7+ ATR)",
        "7 or more ATR above the 50-day average — the fuel gauge's warning",
        f"ext_atr_x10 >= 70 AND {_flag('above50')}",
    ),
    Study(
        "weak",
        "Weak (RS ≤ 20, below 200-day)",
        "Control group: laggards below the 200-day average",
        f"rs <= 20 AND NOT {_flag('above200')}",
    ),
)


def _sql() -> str:
    conds = ", ".join(f"({s.sql}) AS c{i}" for i, s in enumerate(STUDIES))
    lags = ", ".join(f"c{i}, lag(c{i}) OVER w AS p{i}" for i in range(len(STUDIES)))
    values = ", ".join(
        f"('{s.key}', c{i} AND NOT COALESCE(p{i}, false))" for i, s in enumerate(STUDIES)
    )
    joins = "\n".join(
        f"LEFT JOIN cal k{h} ON k{h}.rn = k0.rn + {h} "
        f"LEFT JOIN daily_prices p{h} ON p{h}.trading_date = k{h}.d AND p{h}.symbol_id = e.symbol_id"
        for h in HORIZONS
    )
    rets = ", ".join(
        f"(p{h}.close * p{h}.adj_factor / NULLIF(p0.close * p0.adj_factor, 0) - 1) * 100 AS r{h}"
        for h in HORIZONS
    )
    aggs = ", ".join(
        f"count(r{h}) AS n{h}, "
        f"percentile_cont(0.5) WITHIN GROUP (ORDER BY r{h}) AS med{h}, "
        # FILTER matters: LEAST/GREATEST ignore NULLs, so an entry with no price
        # N sessions later would otherwise be averaged in as +300%.
        f"avg(GREATEST(-100, LEAST(300, r{h}))) FILTER (WHERE r{h} IS NOT NULL) AS avg{h}, "
        f"avg((r{h} > 0)::int) FILTER (WHERE r{h} IS NOT NULL) * 100 AS win{h}"
        for h in HORIZONS
    )
    return f"""
    WITH cal AS (
        SELECT d, row_number() OVER (ORDER BY d) AS rn
        FROM (SELECT DISTINCT trading_date AS d FROM daily_prices) t
    ), f AS (
        SELECT symbol_id, d, {lags}
        FROM (SELECT symbol_id, d, {conds} FROM signal_history WHERE d >= :warm) q
        WINDOW w AS (PARTITION BY symbol_id ORDER BY d)
    ), e AS (
        SELECT v.k, f.symbol_id, f.d
        FROM f CROSS JOIN LATERAL (VALUES {values}) AS v(k, hit)
        WHERE v.hit AND f.d >= :start
        UNION ALL
        SELECT 'baseline', h.symbol_id, h.d
        FROM signal_history h JOIN cal ON cal.d = h.d
        WHERE h.d >= :start AND cal.rn % {BASELINE_EVERY} = 0
    ), r AS (
        SELECT e.k, {rets}
        FROM e
        JOIN cal k0 ON k0.d = e.d
        JOIN daily_prices p0 ON p0.trading_date = e.d AND p0.symbol_id = e.symbol_id
        {joins}
        WHERE p0.close * p0.volume / 1e7 >= :min_tv
    )
    SELECT k, count(*) AS entries, {aggs} FROM r GROUP BY k
    """


_CACHE: dict[tuple[int, date], dict] = {}


class SignalStudyService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, *, years: int = 3) -> dict:
        asof = (await self._session.execute(text("SELECT max(d) FROM signal_history"))).scalar()
        if asof is None:
            return {"asof": None, "start": None, "years": years, "horizons": list(HORIZONS),
                    "baseline": None, "studies": [], "methodology": _METHOD, "seconds": 0.0}
        key = (years, asof)
        if key in _CACHE:
            return _CACHE[key]
        start = asof - timedelta(days=365 * years)
        t0 = time.time()
        rows = (
            await self._session.execute(
                text(_sql()),
                # A few sessions of warm-up so "was false yesterday" is known on day one.
                {"start": start, "warm": start - timedelta(days=10), "min_tv": MIN_TURNOVER_CR},
            )
        ).all()
        by_key = {r.k: r for r in rows}

        def stats(r) -> list[dict]:
            return [
                {
                    "sessions": h,
                    "n": int(getattr(r, f"n{h}")),
                    "median": _r(getattr(r, f"med{h}")),
                    "mean": _r(getattr(r, f"avg{h}")),
                    "win_pct": _r(getattr(r, f"win{h}")),
                }
                for h in HORIZONS
            ]

        base = by_key.get("baseline")
        out = {
            "asof": asof,
            "start": start,
            "years": years,
            "horizons": list(HORIZONS),
            "baseline": {"entries": int(base.entries), "stats": stats(base)} if base else None,
            "studies": [
                {
                    "key": s.key,
                    "label": s.label,
                    "rule": s.rule,
                    "preset": s.preset,
                    "entries": int(by_key[s.key].entries),
                    "stats": stats(by_key[s.key]),
                }
                for s in STUDIES
                if s.key in by_key
            ],
            "methodology": _METHOD,
            "seconds": round(time.time() - t0, 1),
        }
        _CACHE.clear()
        _CACHE[key] = out
        return out


def _r(v) -> float | None:
    return round(float(v), 2) if v is not None else None


_METHOD = (
    "Entry = first day a rule turns true for a stock (it was false the session before), with at "
    f"least Rs {MIN_TURNOVER_CR:.0f} Cr traded that day. Return = adjusted close N market sessions "
    "later vs the entry-day close. Baseline = every liquid stock sampled every "
    f"{BASELINE_EVERY}th session. No costs or slippage, holding periods overlap, and history "
    "starts April 2020. Delisted stocks stay in the sample while they traded."
)
