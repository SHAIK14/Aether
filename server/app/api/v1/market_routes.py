"""The market page: GET /api/v1/market/read (read, stages, internals in one payload) and
GET /api/v1/market/stage/{n} (the stocks in a stage, optionally only this week's arrivals).
Built from daily prices once per trading day (market_read_service.py)."""

from __future__ import annotations

import asyncio
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.market_read_service import MarketReadService
from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1/market", tags=["market"])
_lock = asyncio.Lock()


async def _asof(session: AsyncSession) -> date:
    d = (await session.execute(text("SELECT max(trading_date) FROM daily_prices"))).scalar()
    if d is None:
        raise HTTPException(status_code=404, detail="No prices yet.")
    return d


@router.get("/read")
async def market_read(session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    asof = await _asof(session)
    async with _lock:  # one build at a time; later callers get the cache
        return await MarketReadService(session).read(asof)


@router.get("/stage/{stage}")
async def stage_list(
    stage: int,
    came_from: int | None = Query(None, alias="from", ge=1, le=4),
    limit: int = Query(300, ge=1, le=3000),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    if stage not in (1, 2, 3, 4):
        raise HTTPException(status_code=422, detail="Stage is 1 to 4.")
    asof = await _asof(session)
    async with _lock:
        return await MarketReadService(session).stage_list(asof, stage, came_from, limit)


@router.get("/today")
async def market_today(session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    asof = await _asof(session)
    async with _lock:
        t = await MarketReadService(session).today(asof)
    if t is None:
        raise HTTPException(status_code=503, detail="Today's summary is not ready.")
    return t


@router.get("/today/{key}")
async def market_today_list(key: str, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    if key not in ("up4vol", "breakouts", "new52", "slipping"):
        raise HTTPException(status_code=404, detail="Unknown list.")
    asof = await _asof(session)
    async with _lock:
        return await MarketReadService(session).today_list(asof, key)


# Today's announcements: every classified filing since the previous session's close, in
# the buckets a trader scans. Rules only; the news engine decides each filing's type.
BUCKETS: list[tuple[str, str, list[str]]] = [
    ("orders", "Orders & contracts", ["order_win", "order_cancel"]),
    ("payouts", "Dividends & payouts", ["dividend", "buyback", "bonus_split"]),
    ("deals", "Deals", ["acquisition", "divestment", "merger", "partnership", "open_offer"]),
    ("expansion", "Expansion", ["capacity", "capex", "launch", "approval"]),
    ("funding", "Fund-raising", ["fund_raise"]),
    ("ratings", "Credit ratings", ["rating_up", "rating_down", "rating_action"]),
    ("management", "Management", ["top_mgmt_change"]),
    ("red_flags", "Red flags", [
        "auditor_qualification", "restatement", "results_delay", "disruption", "licence_loss", "fda_observation", "auditor_resign",
        "penalty", "sebi_order", "insolvency", "forensic_audit", "default", "pledge_create", "promoter_sell",
    ]),
]


@router.get("/announcements")
async def announcements(session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    from datetime import datetime, time

    from app.core.sessions import trading_dates
    from app.news_plugs import queries as Q
    from news_engine.clock import IST

    asof = await _asof(session)
    days = await trading_dates(session, asof, 2)
    prev = days[1] if len(days) > 1 else asof
    since = datetime.combine(prev, time(15, 30), tzinfo=IST)
    types = [t for _, _, ts in BUCKETS for t in ts]
    rows = await Q.feed(session, types=types, since=since, limit=800)
    bucket_of = {t: k for k, _, ts in BUCKETS for t in ts}
    items = []
    for e in rows:
        items.append({
            "bucket": bucket_of.get(e["type"]), "symbol": e.get("symbol"), "name": e.get("name"), "type": e["type"], "label": e.get("type_label"),
            "line": e.get("line"), "title": e.get("title"), "published_at": e["published_at"].isoformat(), "priority": e.get("priority"),
            "direction": e.get("direction"), "url": e.get("url"), "story_id": e.get("story_id"), "confirmed": (e.get("story") or {}).get("confirmed", e.get("confirmed")),
        })
    counts = {k: sum(1 for x in items if x["bucket"] == k) for k, _, _ in BUCKETS}
    return {
        "since": since.isoformat(), "count": len(items),
        "buckets": [{"key": k, "label": label, "count": counts[k]} for k, label, _ in BUCKETS],
        "items": items,
    }


_CALLS = text(
    """
    SELECT d.id, s.id AS sid, s.symbol, s.name, d.broadcast_at, d.nse_url
    FROM corp_documents d JOIN symbols s ON s.id = d.symbol_id
    WHERE d.kind = 'transcript' AND d.text_status = 'ok'
    ORDER BY d.broadcast_at DESC LIMIT :n
    """
)
_CALL_LINES = text("SELECT doc_id, topic, text FROM doc_highlights WHERE doc_id = ANY(:ids) ORDER BY doc_id, pos")
_CALL_PROMISES = text("SELECT symbol_id, metric, low, high, period, said_on FROM ne_promise WHERE symbol_id = ANY(:sids) ORDER BY said_on")


def guidance_change(promises: list[dict], said_on) -> str | None:
    """Raised / Held / Cut: this call's targets against the same metric and period on an
    earlier call (midpoints, 1 point or 2% tolerance). None when nothing to compare. Pure."""
    now = [p for p in promises if p["said_on"] == said_on]
    before = [p for p in promises if p["said_on"] < said_on]
    verdicts = []
    for p in now:
        prior = [b for b in before if b["metric"] == p["metric"] and b["period"] == p["period"]]
        if not prior:
            continue
        a = (prior[-1]["low"] + prior[-1]["high"]) / 2
        b = (p["low"] + p["high"]) / 2
        tol = max(1.0, abs(a) * 0.02)
        verdicts.append("Raised" if b > a + tol else "Cut" if b < a - tol else "Held")
    if not verdicts:
        return None
    if "Cut" in verdicts and "Raised" not in verdicts:
        return "Cut"
    if "Raised" in verdicts and "Cut" not in verdicts:
        return "Raised"
    return "Held" if all(v == "Held" for v in verdicts) else "Mixed"


@router.get("/latest-calls")
async def latest_calls(limit: int = Query(12, ge=1, le=50), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    from app.application.services.concall_read import TOPIC_LABELS

    docs = (await session.execute(_CALLS, {"n": limit})).all()
    lines: dict[Any, list] = {}
    for r in (await session.execute(_CALL_LINES, {"ids": [d.id for d in docs]})).all():
        lines.setdefault(r.doc_id, []).append((r.topic, r.text))
    proms: dict[Any, list] = {}
    for r in (await session.execute(_CALL_PROMISES, {"sids": [d.sid for d in docs]})).all():
        proms.setdefault(r.symbol_id, []).append({"metric": r.metric, "low": r.low, "high": r.high, "period": r.period, "said_on": r.said_on})
    out = []
    for d in docs:
        hl = lines.get(d.id, [])
        head = next((t for k, t in hl if k == "guidance"), None) or (hl[0][1] if hl else None)
        topic = next((k for k, t in hl if t == head), None)
        out.append({
            "symbol": d.symbol, "name": d.name, "date": d.broadcast_at.date().isoformat(), "url": d.nse_url,
            "headline": head, "topic": TOPIC_LABELS.get(topic, topic) if topic else None,
            "guidance": guidance_change(proms.get(d.sid, []), d.broadcast_at.date()),
            "topics": sorted({TOPIC_LABELS.get(k, k) for k, _ in hl}),
        })
    return {"calls": out}
