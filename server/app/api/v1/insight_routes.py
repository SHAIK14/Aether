"""Insight layers for the chart engine (techno-funda, connect the dots).

A plug of its own: drop this router from main.py and the chart simply has no
insight layers. Public data only (fundamentals, filings, prices), so no login."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.insight import build_layers, layer_infos
from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1/insight", tags=["insight"])


@router.get("/layers")
async def list_layers() -> dict[str, Any]:
    return {"layers": [{"id": i.id, "name": i.name, "group": i.group, "description": i.description} for i in layer_infos()]}


@router.get("/scan/patterns")
async def scan_patterns(
    status: str = Query("near", pattern="^(near|breakout|all)$"),
    within: float = Query(5.0, ge=0.5, le=25),
    kinds: str | None = Query(None, description="Comma list: flat,cup,cup_handle,double_bottom,vcp,consolidation"),
    min_rs: int = Query(0, ge=0, le=99),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    """Stocks in a base near the pivot, or just broken out (liquid universe, cached per day)."""
    from app.application.services.insight.discovery import pattern_scan

    return await pattern_scan(session, status, within, [k for k in (kinds or "").split(",") if k] or None, min_rs)


@router.get("/similar/{symbol}")
async def similar(symbol: str, sessions: int = Query(60, ge=20, le=250), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """Charts like this one: same shape over the last N sessions."""
    from app.application.services.insight.discovery import similar_charts

    out = await similar_charts(session, symbol, sessions)
    if out is None:
        raise HTTPException(status_code=404, detail=f"Not enough history for {symbol}")
    return out


@router.get("/{symbol}")
async def get_layers(
    symbol: str,
    layers: str = Query(..., description="Comma-separated layer ids"),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    ids = [x.strip() for x in layers.split(",") if x.strip()][:12]
    out = await build_layers(session, symbol, ids)
    if out is None:
        raise HTTPException(status_code=404, detail=f"Unknown symbol {symbol}")
    return out
