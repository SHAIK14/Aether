"""AetherScript over the whole market: formula scanner, exploration, past-date scans,
scan tests, the portfolio backtest and script alerts.

A plug of its own: remove it from main.py and the chart keeps working (scripts still
run on the open chart). Public data only, so no login except for the alert routes."""

from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.script import market as M
from app.application.services.script.library import LIBRARY
from app.core.auth import get_current_user_id
from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1/script", tags=["script"])

MAX_CODE = 20_000


class Base(BaseModel):
    code: str = Field(..., max_length=MAX_CODE)
    min_rs: int = Field(0, ge=0, le=99)
    sectors: list[str] | None = None
    inputs: dict[str, Any] | None = None


class ScanBody(Base):
    as_of: date | None = None
    symbols: list[str] | None = Field(None, max_length=3000)
    limit: int = Field(500, ge=1, le=3000)


class TestBody(Base):
    sessions: int = Field(500, ge=20, le=1450)
    first_day_only: bool = True


class PortfolioBody(Base):
    sessions: int = Field(750, ge=20, le=1450)
    capital: float = Field(1_000_000, gt=0, le=1e11)
    max_positions: int = Field(10, ge=1, le=100)
    costs: dict[str, Any] | None = None


def _bad(e: Exception) -> HTTPException:
    return HTTPException(status_code=422, detail=str(e))


@router.get("/library")
async def library() -> dict[str, Any]:
    return {"scans": LIBRARY}


@router.post("/scan")
async def scan(body: ScanBody, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """Stocks matching scan(cond) on a date (default: latest), with column() values. When
    the date is in the past, what happened 5/20/60 sessions later."""
    try:
        return await M.scan(session, body.code, as_of=body.as_of, min_rs=body.min_rs, sectors=body.sectors, symbols=body.symbols, overrides=body.inputs, limit=body.limit)
    except M.ScanInputError as e:
        raise _bad(e) from None


@router.post("/test")
async def test(body: TestBody, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """How did this scan do: every past match, bought at the next open, 5/20/60 sessions later."""
    try:
        return await M.scan_test(session, body.code, sessions=body.sessions, min_rs=body.min_rs, sectors=body.sectors, first_day_only=body.first_day_only, overrides=body.inputs)
    except M.ScanInputError as e:
        raise _bad(e) from None


@router.post("/portfolio")
async def portfolio(body: PortfolioBody, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """The script's buy/sell/stop/target on every stock at once, with a capital limit,
    a maximum number of positions and Indian trading costs."""
    try:
        return await M.portfolio(
            session,
            body.code,
            sessions=body.sessions,
            capital=body.capital,
            max_positions=body.max_positions,
            min_rs=body.min_rs,
            sectors=body.sectors,
            costs=body.costs,
            overrides=body.inputs,
        )
    except M.ScanInputError as e:
        raise _bad(e) from None
    except TypeError as e:  # unknown cost fields
        raise _bad(e) from None


@router.post("/alerts/check")
async def check_my_alerts(user_id: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """Run my script alerts and scheduled scans now (normally after the close)."""
    from app.application.services.script.alerts import run_user_script_alerts

    hits = await run_user_script_alerts(session, user_id, force=True)
    return {"hits": hits}
