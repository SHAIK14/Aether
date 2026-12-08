"""Results season: every company's quarter graded against the same quarter a year ago,
the season in one view, and whether the market rewarded each grade.

Grades (YoY, same quarter last year; companies with both quarters only):
  Turnaround   a loss a year ago, a profit now
  Blockbuster  sales +20% or more and profit +30% or more
  Good         sales +10% or more and profit +10% or more
  Steady       sales and profit both up (or flat)
  Mixed        one up, one down
  Weak         sales and profit both down, or a loss now

Reaction: the news engine's reaction to the results event when it has one, else measured
from the results filing (after 15:30 IST counts for the next session). Day 1 and 20
sessions, each minus the average stock's return over the same days (equal-weight market).
"""

from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

import numpy as np
import pandas as pd
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

log = logging.getLogger(__name__)
IST = timezone(timedelta(hours=5, minutes=30))

GRADES = ["Blockbuster", "Good", "Turnaround", "Steady", "Mixed", "Weak"]
GRADE_RULE = {
    "Blockbuster": "Sales up 20%+ and profit up 30%+ on the same quarter last year.",
    "Good": "Sales and profit both up 10%+.",
    "Turnaround": "A loss a year ago, a profit now.",
    "Steady": "Sales and profit both up, but less than 10%.",
    "Mixed": "One of sales or profit up, the other down.",
    "Weak": "Sales and profit both down, or a loss this quarter.",
}

# One row per company per quarter: BSE, then NSE, then Yahoo.
_Q = text(
    """
    SELECT DISTINCT ON (f.symbol_id, f.period_end)
           s.symbol, s.name, m.industry, m.sector, f.period_end,
           f.sales_cr::float8 AS sales, f.operating_profit_cr::float8 AS op, f.pat_cr::float8 AS pat
    FROM fundamentals_period f
    JOIN symbols s ON s.id = f.symbol_id
    LEFT JOIN symbol_meta m ON m.symbol_id = s.id
    WHERE f.period_type = 'Q' AND f.period_end >= :start AND s.series = 'EQ'
    ORDER BY f.symbol_id, f.period_end, CASE f.source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END
    """
)
_FILED = text("SELECT symbol, min(broadcast_at) FROM nse_filings WHERE period_end = :q AND broadcast_at IS NOT NULL GROUP BY symbol")
_PX = text(
    """
    SELECT p.trading_date, s.symbol, (p.close * p.adj_factor)::float8
    FROM daily_prices p JOIN symbols s ON s.id = p.symbol_id
    WHERE p.trading_date >= :start AND s.symbol = ANY(:syms)
    """
)

_cache: dict[tuple[date, date | None], dict[str, Any]] = {}


def grade(sales: float | None, sales_ly: float | None, pat: float | None, pat_ly: float | None) -> tuple[str | None, float | None, float | None]:
    """(grade, sales growth %, profit growth %). Pure; unit-tested."""
    if None in (sales, sales_ly, pat, pat_ly) or not sales_ly or sales_ly <= 0:
        return None, None, None
    sg = (sales / sales_ly - 1) * 100
    pg = (pat / pat_ly - 1) * 100 if pat_ly > 0 else None
    if pat_ly <= 0 and pat > 0:
        return "Turnaround", sg, None
    if pat <= 0:
        return "Weak", sg, pg
    if sg >= 20 and pg is not None and pg >= 30:
        return "Blockbuster", sg, pg
    if sg >= 10 and pg is not None and pg >= 10:
        return "Good", sg, pg
    if sg >= 0 and pg is not None and pg >= 0:
        return "Steady", sg, pg
    if sg < 0 and pg is not None and pg < 0:
        return "Weak", sg, pg
    return "Mixed", sg, pg


def _yoy_frame(df: pd.DataFrame) -> pd.DataFrame:
    """Join each quarter to the same quarter a year earlier (±10 days) per company."""
    df = df.sort_values(["symbol", "period_end"])
    ly = df[["symbol", "period_end", "sales", "op", "pat"]].copy()
    ly["match"] = (ly["period_end"] + pd.Timedelta(days=365)).astype("datetime64[ns]")
    cur = df.copy()
    cur["match"] = cur["period_end"].astype("datetime64[ns]")
    out = pd.merge_asof(
        cur.sort_values("match"), ly.sort_values("match").rename(columns={"sales": "sales_ly", "op": "op_ly", "pat": "pat_ly", "period_end": "pe_ly"}),
        on="match", by="symbol", tolerance=pd.Timedelta(days=10), direction="nearest",
    )
    return out


def _med(s: pd.Series) -> float | None:
    s = s.replace([np.inf, -np.inf], np.nan).dropna()
    return None if s.empty else round(float(s.median()), 1)


async def _build(session: AsyncSession, quarter: date | None) -> dict[str, Any]:
    start = date.today() - timedelta(days=365 * 3)
    rows = (await session.execute(_Q, {"start": start})).all()
    df = pd.DataFrame(rows, columns=["symbol", "name", "industry", "sector", "period_end", "sales", "op", "pat"])
    df["period_end"] = pd.to_datetime(df["period_end"])
    # Quarter ends only (some filings store the broadcast day as period_end).
    df = df[df["period_end"].dt.is_month_end & df["period_end"].dt.month.isin([3, 6, 9, 12])]
    j = _yoy_frame(df)
    j = j[j["sales_ly"].notna()]
    g = j.apply(lambda r: grade(r.sales, r.sales_ly, r.pat, r.pat_ly), axis=1, result_type="expand")
    j[["grade", "sales_g", "pat_g"]] = g
    j["op_g"] = np.where(j["op_ly"] > 0, (j["op"] / j["op_ly"] - 1) * 100, np.nan)
    j = j[j["grade"].notna()]

    counts = j.groupby("period_end").size()
    quarters = sorted([d for d, n in counts.items() if n >= 300])
    if not quarters:
        return {"quarters": [], "quarter": None}
    q = pd.Timestamp(quarter) if quarter else quarters[-1]
    if q not in counts.index:
        q = quarters[-1]
    cur = j[j["period_end"] == q].copy()

    # Median growth per quarter (the season trend).
    trend = []
    for d in quarters[-7:]:
        sub = j[j["period_end"] == d]
        trend.append({"quarter": d.date().isoformat(), "n": int(len(sub)), "sales": _med(sub["sales_g"]), "op": _med(sub["op_g"]), "pat": _med(sub["pat_g"])})

    # Reaction to the results. First choice: the news engine's own reaction for the results
    # event (the same numbers shown on the chart and the stock page). Otherwise measured here
    # from the filing time. Both use an equal-weight market: the average stock's return over
    # the same days (each clipped at ±50%), so a stock that does nothing special scores ~0.
    for k in ("ar1", "ar20", "r1"):
        cur[k] = np.nan
    cur["react_day"] = None
    syms_all = list(cur["symbol"])
    try:
        from app.news_plugs import queries as Q

        since = datetime.combine(q.date(), time(0), tzinfo=IST)
        events = await Q.feed(session, symbols=syms_all, types=["results"], since=since, before=since + timedelta(days=100), limit=3000)
        ne: dict[str, dict] = {}
        for e in sorted(events, key=lambda e: e["published_at"]):  # earliest results event per stock
            r = e.get("reaction") or {}
            if e["symbol"] not in ne and r.get("ar1") is not None:
                ne[e["symbol"]] = {"ar1": r.get("ar1"), "ar20": r.get("ar20"), "r1": r.get("r1"), "day": r.get("date") or e["published_at"].astimezone(IST).date().isoformat()}
        for i, r in cur.iterrows():
            x = ne.get(r.symbol)
            if x:
                cur.at[i, "ar1"], cur.at[i, "ar20"] = x["ar1"], x["ar20"] if x["ar20"] is not None else np.nan
                cur.at[i, "r1"], cur.at[i, "react_day"] = x["r1"] if x["r1"] is not None else np.nan, x["day"]
    except Exception:
        log.exception("results season: news-engine reactions unavailable")

    filed = dict((await session.execute(_FILED, {"q": q.date()})).all())
    todo = [x for x in syms_all if x in filed and x not in set(cur.loc[cur["ar1"].notna(), "symbol"])]
    if todo:
        first = min(filed[x] for x in todo).astimezone(IST).date() - timedelta(days=10)
        px = pd.DataFrame((await session.execute(_PX, {"start": first, "syms": syms_all})).all(), columns=["d", "sym", "c"]).pivot_table(index="d", columns="sym", values="c").sort_index()
        days = list(px.index)
        arr = px.to_numpy(dtype=float)

        def bench(a: int, b: int) -> float:
            x, y = arr[a], arr[b]
            ok = np.isfinite(x) & np.isfinite(y) & (x > 0)
            return float(np.clip(y[ok] / x[ok] - 1, -0.5, 0.5).mean() * 100) if ok.sum() >= 5 else np.nan

        idx = cur.index[cur["symbol"].isin(todo)]
        for i in idx:
            sym = cur.at[i, "symbol"]
            t = filed[sym].astimezone(IST)
            day0 = t.date() + (timedelta(days=1) if t.time() > time(15, 30) else timedelta(0))
            k = next((n for n, d in enumerate(days) if d >= day0), None)
            if k is None or k == 0 or sym not in px:
                continue
            p = px[sym]
            base = p.iloc[k - 1]
            if not (np.isfinite(base) and base > 0):
                continue
            cur.at[i, "react_day"] = days[k].isoformat()
            r1 = (p.iloc[k] / base - 1) * 100
            cur.at[i, "r1"] = r1
            cur.at[i, "ar1"] = r1 - bench(k - 1, k)
            if k + 19 < len(days):
                cur.at[i, "ar20"] = (p.iloc[k + 19] / base - 1) * 100 - bench(k - 1, k + 19)

    def row(r: pd.Series) -> dict[str, Any]:
        f = lambda v, d=1: None if v is None or not np.isfinite(v) else round(float(v), d)  # noqa: E731
        return {
            "symbol": r.symbol, "name": r["name"], "industry": r.industry, "grade": r.grade,
            "sales_cr": f(r.sales, 0), "sales_g": f(r.sales_g), "pat_cr": f(r.pat, 1), "pat_g": f(r.pat_g), "op_g": f(r.op_g),
            "ar1": f(r.ar1), "ar20": f(r.ar20), "react_day": r.react_day,
        }

    by_grade = cur.groupby("grade")
    grades = [
        {
            "grade": gname, "rule": GRADE_RULE[gname], "count": int((cur["grade"] == gname).sum()),
            "ar1": _med(by_grade.get_group(gname)["ar1"]) if gname in by_grade.groups else None,
            "ar20": _med(by_grade.get_group(gname)["ar20"]) if gname in by_grade.groups else None,
            "up20": (None if gname not in by_grade.groups or by_grade.get_group(gname)["ar20"].notna().sum() == 0
                     else round(float((by_grade.get_group(gname)["ar20"].dropna() > 0).mean() * 100), 0)),
        }
        for gname in GRADES
    ]

    # Standouts: big enough to matter (sales ₹100 Cr+, profit ₹5 Cr+ now and a year ago), best profit growth.
    big = cur[(cur["sales"] >= 100) & (cur["pat"] >= 5) & (cur["pat_ly"] >= 5)]  # no tiny-base jumps
    standouts = [row(r) for _, r in big[big["grade"] == "Blockbuster"].sort_values("pat_g", ascending=False).head(20).iterrows()]
    punished = [row(r) for _, r in cur[cur["grade"].isin(["Blockbuster", "Good"]) & (cur["ar20"] <= -5)].sort_values("ar20").head(15).iterrows()]
    rewarded_weak = [row(r) for _, r in cur[cur["grade"].isin(["Weak", "Mixed"]) & (cur["ar20"] >= 10)].sort_values("ar20", ascending=False).head(15).iterrows()]

    # Industry × grade: who reported best.
    ind = []
    for name, sub in cur[cur["industry"].notna()].groupby("industry"):
        if len(sub) < 5:
            continue
        c = sub["grade"].value_counts()
        good = int(c.get("Blockbuster", 0) + c.get("Good", 0) + c.get("Turnaround", 0))
        ind.append({
            "industry": name, "sector": sub["sector"].dropna().iloc[0] if sub["sector"].notna().any() else None, "n": int(len(sub)),
            "counts": {gname: int(c.get(gname, 0)) for gname in GRADES}, "good_share": round(good / len(sub) * 100, 0),
            "sales_g": _med(sub["sales_g"]), "pat_g": _med(sub["pat_g"]), "ar20": _med(sub["ar20"]),
        })
    ind.sort(key=lambda r: (-r["good_share"], -(r["pat_g"] or -999)))

    return {
        "quarter": q.date().isoformat(),
        "quarters": [d.date().isoformat() for d in quarters[-8:]],
        "reported": int(len(cur)),
        "grades": grades,
        "trend": trend,
        "standouts": standouts,
        "punished": punished,
        "rewarded_weak": rewarded_weak,
        "industries": ind,
        "rows": [row(r) for _, r in cur.sort_values(["grade", "pat_g"], ascending=[True, False]).iterrows()],
        "rule": "Each company's quarter against the same quarter a year earlier. Reaction = the stock's move minus the average stock's move over the same days, from the close before the results.",
    }


class ResultsSeasonService:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def season(self, quarter: date | None = None) -> dict[str, Any]:
        key = (date.today(), quarter)
        hit = _cache.get(key)
        if hit is None:
            if len(_cache) > 8:
                _cache.clear()
            hit = _cache[key] = await _build(self._s, quarter)
        return hit
