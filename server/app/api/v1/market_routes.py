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
