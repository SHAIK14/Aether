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
async def admin_run(job: str = Query(..., pattern="^(nightly|reactions|base_rates|calendar|promises|links|results|backfill)$"), since: date | None = None, _: str = Depends(require_admin), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    from app.news_plugs import jobs

    if job == "backfill":
        import asyncio

        from app.news_plugs.backfill import backfill

        asyncio.create_task(backfill(since or date(2020, 1, 1)), name="news-backfill")
        return {"started": "backfill", "since": since}
    fn = {"nightly": jobs.nightly, "reactions": jobs.run_reactions, "base_rates": jobs.run_base_rates, "calendar": jobs.run_calendar, "promises": jobs.run_promises, "links": jobs.run_links, "results": jobs.run_results_direction}[job]
    return {"job": job, "result": await fn(session)}
