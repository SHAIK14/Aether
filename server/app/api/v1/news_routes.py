"""News engine REST API (docs/NEWS_ENGINE.md §14). Reads what the worker stored.

A plug of its own: remove it from main.py and nothing else changes. Filings and
headlines are public, so reading needs no login; the digest and admin runs do."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_current_user_id, require_admin
from app.core.database import get_db_session
from app.news_plugs import queries as Q
from news_engine import taxonomy
from news_engine.clock import IST

router = APIRouter(prefix="/api/v1/news", tags=["news"])


def _list(v: str | None) -> list[str] | None:
    return [x.strip() for x in v.split(",") if x.strip()] if v else None


@router.get("/taxonomy")
async def get_taxonomy() -> dict[str, Any]:
    return {
        "groups": taxonomy.GROUPS,
        "types": [{"code": t.code, "group": t.group, "label": t.label, "mark": t.mark, "direction": t.direction, "base": t.base} for t in taxonomy.TYPES.values()],
    }


@router.get("/feed")
async def get_feed(
    symbols: str | None = None, types: str | None = None, groups: str | None = None, min_priority: int = Query(0, ge=0, le=100),
    since: datetime | None = None, before: datetime | None = None, limit: int = Query(100, ge=1, le=500), routine: bool = False,
    family: str | None = None, sector: str | None = None, session: AsyncSession = Depends(get_db_session),
) -> list[dict[str, Any]]:
    return await Q.feed(session, symbols=_list(symbols), types=_list(types), groups=_list(groups), min_priority=min_priority, since=since, before=before, limit=limit, include_routine=routine, family=family, sector=sector)


@router.get("/events")
async def get_events(
    symbol: str | None = None, type: str | None = None, frm: datetime | None = Query(None, alias="from"), to: datetime | None = None,
    min_priority: int = Query(0, ge=0, le=100), limit: int = Query(200, ge=1, le=500), session: AsyncSession = Depends(get_db_session),
) -> list[dict[str, Any]]:
    """Every event, repeats included (each source of a story is its own event)."""
    return await Q.feed(session, symbols=[symbol] if symbol else None, types=[type] if type else None, since=frm, before=to, min_priority=min_priority, limit=limit, include_routine=True, stories_only=False)


# Watchlist badges are tiny: short names for the long labels.
@router.get("/why")
async def get_why(symbols: str = Query(..., max_length=20000), days: int = Query(4, ge=1, le=120), min_priority: int = Query(30, ge=0, le=100), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """For a list of stocks: each one's most important story in the last `days`, with
    what that kind of event usually does. Used by the movers, deals and earnings pages."""
    syms = [x.strip().upper() for x in symbols.split(",") if x.strip()][:1000]
    return await Q.stories_for_symbols(session, syms, days=days, min_priority=min_priority)


@router.get("/results-reactions")
async def get_results_reactions(symbols: str = Query(..., max_length=40000), days: int = Query(400, ge=1, le=2000), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """Each stock's results events (newest first) with the price reaction against the
    market and what results of that direction usually did. For the earnings page."""
    from datetime import datetime as _dt
    from datetime import timedelta as _td

    syms = [x.strip().upper() for x in symbols.split(",") if x.strip()][:3000]
    if not syms:
        return {}
    rows = await Q.feed(session, symbols=syms, types=["results"], since=_dt.now(IST) - _td(days=days), limit=500 if len(syms) < 50 else 3000)
    out: dict[str, list] = {}
    for e in rows:
        r = e.get("reaction") or {}
        br = e.get("base_rate") or {}
        out.setdefault(e["symbol"], []).append({
            "date": e["published_at"].astimezone(IST).date().isoformat(), "story_id": e["story_id"], "grade": (e.get("facts") or {}).get("grade"),
            "direction": e["direction"], "r1": r.get("r1"), "ar1": r.get("ar1"), "ar5": r.get("ar5"), "ar20": r.get("ar20"),
            "usual_20d": ((br.get("stats") or {}).get("h20") or {}).get("mean"), "base_rate": br.get("text"),
        })
    return out


_SHORT = {
    "bulk_block": "Deal", "surveillance": "ASM/GSM", "top_mgmt_change": "CEO/CFO", "promoter_buy": "Promoter +",
    "promoter_sell": "Promoter −", "insider_buy": "Insider +", "insider_sell": "Insider −", "pledge_create": "Pledge",
    "pledge_release": "Pledge freed", "rating_up": "Upgrade", "rating_down": "Downgrade", "rating_action": "Rating",
    "results_date": "Results date", "fda_observation": "USFDA obs.", "order_cancel": "Order cancel", "index_change": "Index",
    "lockin_expiry": "Lock-in ends", "spurt_clarification": "Clarification", "business_update": "Update",
    "court_order": "Court", "sebi_order": "SEBI", "open_offer": "Open offer", "fund_raise": "Fund raise", "bonus_split": "Bonus/split",
}


@router.get("/notes")
async def get_notes(symbols: str = Query(..., max_length=20000), days: int = Query(3, ge=1, le=30), min_priority: int = Query(45, ge=0, le=100), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """One short note per symbol for watchlists: its most important story of the last few days."""
    syms = [x.strip().upper() for x in symbols.split(",") if x.strip()][:1000]
    out = {}
    for sym, st in (await Q.stories_for_symbols(session, syms, days=days, min_priority=min_priority)).items():
        tone = "up" if st["direction"] > 0 else "down" if st["direction"] < 0 else "muted"
        usual = f" · usually {st['usual_20d']:+.1f}% in 20 days (n={st['usual_n']})" if st.get("usual_20d") is not None and st.get("usual_n") else ""
        when = st["published_at"].astimezone(IST).strftime("%d %b %H:%M")
        out[sym] = {
            "text": _SHORT.get(st["type"], st["label"]), "tone": tone if st["confirmed"] else "warn",
            "title": f"{when} · {st['label']}: {st['line']}{'' if st['confirmed'] else ' (news only, unconfirmed)'}{usual}",
            "href": f"/news?story={st['story_id']}", "priority": st["priority"],
        }
    return out


@router.get("/stories/{story_id}")
async def get_story(story_id: str, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    out = await Q.story(session, story_id)
    if out is None:
        raise HTTPException(404, "No such story")
    return out


@router.get("/calendar")
async def get_calendar(
    frm: date | None = Query(None, alias="from"), to: date | None = None, symbols: str | None = None, kinds: str | None = None,
    session: AsyncSession = Depends(get_db_session),
) -> list[dict[str, Any]]:
    return await Q.calendar(session, symbols=_list(symbols), start=frm, end=to, kinds=_list(kinds))


@router.get("/symbol/{symbol}/timeline")
async def get_timeline(symbol: str, days: int = Query(730, ge=1, le=3000), min_priority: int = Query(15, ge=0, le=100), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    return await Q.timeline(session, symbol, days=days, min_priority=min_priority)


_SESSIONS: dict[str, object] = {}


@router.get("/symbol/{symbol}/script-events")
async def get_script_events(symbol: str, session: AsyncSession = Depends(get_db_session)) -> list[dict[str, Any]]:
    """Each story's first event for AetherScript's event() / story_priority(): its type,
    group, priority, direction, publish time and reaction day (the daily bar it lands on;
    a filing after 15:30 IST or on a holiday reacts on the next session)."""
    from datetime import datetime as _dt
    from datetime import timezone as _tz

    from sqlalchemy import text

    from news_engine.reactions import reaction_day

    today = _dt.now(IST).date()
    if _SESSIONS.get("day") != today:
        days = list((await session.execute(text("SELECT DISTINCT trading_date FROM daily_prices ORDER BY 1"))).scalars().all())
        _SESSIONS.update(day=today, days=days)
    days = _SESSIONS["days"]  # type: ignore[assignment]
    rows = (await session.execute(text(
        "SELECT e.published_at, e.type, e.grp, e.priority, e.direction FROM ne_event e JOIN symbols s ON s.id = e.symbol_id "
        "WHERE s.symbol = :s AND e.novelty AND e.type <> 'routine' ORDER BY e.published_at"
    ), {"s": symbol.upper()})).all()
    out = []
    for at, typ, grp, pri, dr in rows:
        rd = reaction_day(days, at) or at.astimezone(IST).date()  # type: ignore[arg-type]
        out.append({
            "day": int(_dt(rd.year, rd.month, rd.day, tzinfo=_tz.utc).timestamp()), "at": int(at.timestamp()),
            "type": typ, "group": grp, "priority": pri, "direction": dr,
        })
    return out


@router.get("/symbol/{symbol}/promises")
async def get_promises(symbol: str, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    return await Q.promises(session, symbol)


@router.get("/symbol/{symbol}/earnings")
async def get_earnings(symbol: str, event: str | None = None, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    out = await Q.cockpit(session, symbol, event)
    if out is None:
        raise HTTPException(404, "No results event for this stock yet")
    return out


@router.get("/base-rates")
async def get_base_rates(
    type: str | None = None, size: str | None = None, cap: str | None = None, dir: str | None = None, window: str | None = None,
    min_n: int = Query(0, ge=0), session: AsyncSession = Depends(get_db_session),
) -> list[dict[str, Any]]:
    return await Q.base_rates(session, type=type, size=size, cap=cap, dir=dir, window=window, min_n=min_n)


@router.get("/clusters")
async def get_clusters(days: int = Query(10, ge=1, le=90), session: AsyncSession = Depends(get_db_session)) -> list[dict[str, Any]]:
    return await Q.clusters(session, days)


@router.get("/health")
async def get_health(session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    from app.news_plugs.runner import runner

    out = await Q.health(session)
    r = runner()
    out["worker"] = {"running": r is not None, "last_batch": r.last_batch if r else None}
    return out


@router.get("/digest")
async def get_digest(user_id: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    return await Q.digest(session, user_id)


@router.post("/admin/run")
async def admin_run(job: str = Query(..., pattern="^(nightly|reactions|base_rates|calendar|promises|links|results|backfill|reclassify)$"), since: date | None = None, _: str = Depends(require_admin), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    from app.news_plugs import jobs

    if job == "backfill":
        import asyncio

        from app.news_plugs.backfill import backfill

        asyncio.create_task(backfill(since or date(2020, 1, 1)), name="news-backfill")
        return {"started": "backfill", "since": since}
    fn = {"nightly": jobs.nightly, "reactions": jobs.run_reactions, "base_rates": jobs.run_base_rates, "calendar": jobs.run_calendar, "promises": jobs.run_promises, "links": jobs.run_links, "results": jobs.run_results_direction, "reclassify": jobs.run_reclassify}[job]
    return {"job": job, "result": await fn(session)}
