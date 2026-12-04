"""Insight layers for the chart. Each module below registers one layer; remove an
import line to drop that layer. See base.py for the shape the chart engine reads."""

from __future__ import annotations

import time
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.insight import (  # noqa: F401  (registers the layers)
    cash,
    chartpatterns,
    confluence,
    earnings,
    fno,
    moves,
    news,
    options,
    ownership,
    peers,
    reactions,
    story,
    valuation,
)
from app.application.services.insight.base import layer_builder, layer_infos
from app.application.services.insight.context import InsightContext

_CACHE: dict[tuple[str, str], tuple[float, dict[str, Any] | None]] = {}
_TTL_S = 900
_MAX = 500


async def build_layers(session: AsyncSession, symbol: str, ids: list[str]) -> dict[str, Any] | None:
    """{symbol, layers: [...]} for the requested layer ids; None if the symbol is unknown."""
    sym = symbol.upper()
    now = time.monotonic()
    out: list[dict[str, Any]] = []
    ctx: InsightContext | None = None
    for layer_id in ids:
        builder = layer_builder(layer_id)
        if not builder:
            continue
        hit = _CACHE.get((sym, layer_id))
        if hit and now - hit[0] < _TTL_S:
            data = hit[1]
        else:
            if ctx is None:
                ctx = await InsightContext.load(session, sym)
                if ctx is None:
                    return None
            data = await builder(ctx)
            if len(_CACHE) >= _MAX:
                _CACHE.clear()
            _CACHE[(sym, layer_id)] = (now, data)
        out.append(data or {"id": layer_id, "title": layer_id, "placement": "overlay", "note": "No data for this stock yet."})
    return {"symbol": sym, "layers": out}


__all__ = ["build_layers", "layer_infos"]
