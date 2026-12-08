"""Results season (results_season_service.py).
GET /api/v1/results/season?quarter=YYYY-MM-DD  the season in one payload (no per-company rows)
GET /api/v1/results/season/rows?grade=&industry=  the companies behind any count"""

from __future__ import annotations

import asyncio
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.results_season_service import ResultsSeasonService
from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1/results", tags=["results"])
_lock = asyncio.Lock()


@router.get("/season")
async def season(quarter: date | None = Query(None), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    async with _lock:
        d = await ResultsSeasonService(session).season(quarter)
    return {k: v for k, v in d.items() if k != "rows"}


@router.get("/season/rows")
async def season_rows(
    quarter: date | None = Query(None),
    grade: str | None = Query(None),
    industry: str | None = Query(None),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    async with _lock:
        d = await ResultsSeasonService(session).season(quarter)
    rows = [r for r in d.get("rows", []) if (not grade or r["grade"] == grade) and (not industry or r["industry"] == industry)]
    return {"quarter": d.get("quarter"), "count": len(rows), "rows": rows}


_STOCK_Q = text(
    """
    SELECT DISTINCT ON (f.period_end) f.period_end, f.sales_cr::float8, f.operating_profit_cr::float8, f.pat_cr::float8
    FROM fundamentals_period f JOIN symbols s ON s.id = f.symbol_id
    WHERE s.symbol = :s AND f.period_type = 'Q'
    ORDER BY f.period_end, CASE f.source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END
    """
)


@router.get("/stock/{symbol}")
async def stock_results(symbol: str, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """One stock's quarters, each graded against the same quarter a year earlier (the season
    rules), with the price reaction to that results event (news engine, vs the average stock)."""
    from datetime import datetime, time, timedelta

    from app.application.services.results_season_service import GRADE_RULE, IST, grade
    from app.news_plugs import queries as Q

    sym = symbol.upper()
    rows = [r for r in (await session.execute(_STOCK_Q, {"s": sym})).all() if r[0].month in (3, 6, 9, 12) and (r[0] + timedelta(days=1)).day == 1]
    by_end = {r[0]: r for r in rows}
    events = await Q.feed(session, symbols=[sym], types=["results"], since=datetime.combine(rows[0][0], time(0), tzinfo=IST) if rows else None, limit=200)
    out = []
    for pe, sales, op, pat in rows[-12:]:
        ly = next((by_end[d] for d in by_end if abs((d - (pe - timedelta(days=365))).days) <= 10), None)
        g, sg, pg = grade(sales, ly[1] if ly else None, pat, ly[3] if ly else None)
        ev = next((e for e in sorted(events, key=lambda e: e["published_at"]) if pe < e["published_at"].astimezone(IST).date() <= pe + timedelta(days=100)), None)
        r = (ev or {}).get("reaction") or {}
        out.append({
            "quarter": pe.isoformat(), "grade": g, "rule": GRADE_RULE.get(g) if g else None,
            "sales_cr": sales, "pat_cr": pat, "sales_g": None if sg is None else round(sg, 1), "pat_g": None if pg is None else round(pg, 1),
            "date": r.get("date") or (ev["published_at"].astimezone(IST).date().isoformat() if ev else None),
            "ar1": r.get("ar1"), "ar5": r.get("ar5"), "ar20": r.get("ar20"), "story_id": (ev or {}).get("story_id"),
        })
    graded = [x for x in out if x["grade"] and x["ar20"] is not None]
    good = [x["ar20"] for x in graded if x["grade"] in ("Blockbuster", "Good", "Turnaround")]
    bad = [x["ar20"] for x in graded if x["grade"] in ("Weak", "Mixed")]
    return {
        "symbol": sym, "quarters": list(reversed(out)),
        "habit": {"good_n": len(good), "good_avg": round(sum(good) / len(good), 1) if good else None, "bad_n": len(bad), "bad_avg": round(sum(bad) / len(bad), 1) if bad else None},
    }
