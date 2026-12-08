"""IPO catalogue: GET /api/v1/ipos?days=365 (ipo_service.py)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.ipo_service import IpoService
from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1", tags=["ipos"])


@router.get("/ipos")
async def ipos(days: int = Query(365, ge=30, le=1100), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    return await IpoService(session).catalogue(days)
