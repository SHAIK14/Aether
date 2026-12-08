"""Data for the chart's data panel and stats table.

/stocks/{s}/data-points: every number the scanner computes for one stock (about 80),
  from one market-wide run cached per trading day (~3 s once, then instant).
/stocks/{s}/stats-table: the last 8 quarters and 4 years of sales, profit, EPS and
  margin with growth, where growth sped up three quarters in a row, the next results
  date and how the price reacted to the last results.

A plug of its own: remove it from main.py and the panel falls back to its basic rows."""

from __future__ import annotations

import asyncio
from dataclasses import asdict
from datetime import date
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1/stocks", tags=["data-panel"])

_points: dict[str, Any] = {}
_lock = asyncio.Lock()


def _plain(v: Any) -> Any:
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, date):
        return v.isoformat()
    return v


async def _all_points(session: AsyncSession) -> tuple[date | None, dict[str, dict]]:
    from app.application.services.scanner_service import ScanGroup, ScannerService

    asof = (await session.execute(text("SELECT max(asof_date) FROM daily_metrics"))).scalar()
    async with _lock:
        if _points.get("asof") == asof and _points.get("rows"):
            return asof, _points["rows"]
        r = await ScannerService(session).run([ScanGroup(mode="all", clauses=[])], limit=10000)
        rows = {h.symbol: {k: _plain(v) for k, v in asdict(h).items()} for h in r.rows}
        _points.update(asof=asof, rows=rows)
        return asof, rows


@router.get("/{symbol}/data-points")
async def data_points(symbol: str, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    asof, rows = await _all_points(session)
    row = rows.get(symbol.upper())
    if row is None:
        raise HTTPException(404, "Not in today's scanned universe (inactive, or not an EQ series stock)")
    return {"asof": _plain(asof), "points": row}


_Q = text(
    """
    SELECT DISTINCT ON (period_end, period_type) period_end, period_type, sales_cr, operating_profit_cr, ebitda_cr, pat_cr, eps_basic
    FROM fundamentals_period f JOIN symbols s ON s.id = f.symbol_id
    WHERE s.symbol = :s
    ORDER BY period_end, period_type, CASE source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END
    """
)


def _g(now: float | None, then: float | None) -> float | None:
    if now is None or then is None or then <= 0:
        return None
    return round((now / then - 1) * 100, 1)


def _num(v) -> float | None:
    return float(v) if v is not None else None


def build_table(rows: list[dict], kind: str, keep: int) -> list[dict]:
    """Growth vs the same period a year earlier; 'accel' marks three periods in a row
    of faster growth (DeepVue's blue bar)."""
    rows = [r for r in rows if r["period_type"] == kind]
    by_end = {r["period_end"]: r for r in rows}
    out = []
    for r in rows:
        pe = r["period_end"]
        ly = next((x for e, x in by_end.items() if 355 <= (pe - e).days <= 375), None)
        margin = round(r["op"] / r["sales"] * 100, 1) if r["op"] is not None and r["sales"] else None
        margin_ly = round(ly["op"] / ly["sales"] * 100, 1) if ly and ly["op"] is not None and ly["sales"] else None
        out.append({
            "period_end": pe.isoformat(), "sales": r["sales"], "pat": r["pat"], "eps": r["eps"], "margin": margin,
            "sales_yoy": _g(r["sales"], ly["sales"] if ly else None), "pat_yoy": _g(r["pat"], ly["pat"] if ly else None),
            "eps_yoy": _g(r["eps"], ly["eps"] if ly else None),
            "margin_chg": round(margin - margin_ly, 1) if margin is not None and margin_ly is not None else None,
        })
    for key in ("sales_yoy", "eps_yoy"):
        for i, r in enumerate(out):
            win = [x.get(key) for x in out[max(0, i - 3) : i + 1]]
            r[f"{key}_accel"] = len(win) == 4 and all(v is not None for v in win) and win[0] < win[1] < win[2] < win[3]  # type: ignore[operator]
    return out[-keep:]


@router.get("/{symbol}/stats-table")
async def stats_table(symbol: str, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    sym = symbol.upper()
    raw = [
        {"period_end": r.period_end, "period_type": r.period_type, "sales": _num(r.sales_cr), "op": _num(r.operating_profit_cr if r.operating_profit_cr is not None else r.ebitda_cr), "pat": _num(r.pat_cr), "eps": _num(r.eps_basic)}
        for r in (await session.execute(_Q, {"s": sym})).all()
    ]
    nxt = (await session.execute(text(
        "SELECT b.meeting_date, b.purpose FROM board_meetings b JOIN symbols s ON s.id = b.symbol_id "
        "WHERE s.symbol = :s AND b.meeting_date >= current_date ORDER BY b.meeting_date LIMIT 1"
    ), {"s": sym})).first()
    last = (await session.execute(text(
        "SELECT e.published_at, r.r1, r.ar1, r.ar20, e.facts->>'grade' AS grade FROM ne_event e JOIN symbols s ON s.id = e.symbol_id "
        "LEFT JOIN ne_reaction r ON r.event_id = e.id WHERE s.symbol = :s AND e.type = 'results' AND e.novelty ORDER BY e.published_at DESC LIMIT 1"
    ), {"s": sym})).first()
    return {
        "symbol": sym,
        "quarters": build_table(raw, "Q", 8),
        "years": build_table(raw, "Y", 4),
        "next_results": {"date": nxt.meeting_date.isoformat(), "purpose": nxt.purpose} if nxt else None,
        "last_results": {"date": last.published_at.date().isoformat(), "r1": last.r1, "ar1": last.ar1, "ar20": last.ar20, "grade": last.grade} if last else None,
    }
