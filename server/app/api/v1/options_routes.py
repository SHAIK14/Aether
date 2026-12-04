"""Option chains, IV history and expected moves (from the NSE F&O bhavcopy, end of day).

A plug of its own: drop it from main.py and nothing else changes."""

from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.options import service as S
from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1/options", tags=["options"])


@router.get("/symbols")
async def symbols(session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    return await S.option_symbols(session)


@router.get("/{symbol}/chain")
async def chain(
    symbol: str,
    day: date | None = Query(None, alias="date"),
    expiry: date | None = None,
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    out = await S.chain(session, symbol, day, expiry)
    if out is None:
        raise HTTPException(status_code=404, detail=f"No option chain for {symbol.upper()}")
    return out


@router.get("/{symbol}/history")
async def history(symbol: str, days: int = Query(400, ge=10, le=2000), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    out = await S.history(session, symbol, days)
    if out is None:
        raise HTTPException(status_code=404, detail=f"No option history for {symbol.upper()}")
    return out
