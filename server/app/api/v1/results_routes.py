"""Results season (results_season_service.py).
GET /api/v1/results/season?quarter=YYYY-MM-DD  the season in one payload (no per-company rows)
GET /api/v1/results/season/rows?grade=&industry=  the companies behind any count"""

from __future__ import annotations

import asyncio
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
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
