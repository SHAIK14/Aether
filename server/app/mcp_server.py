"""Aether's own MCP server — exposes curated read-only market data as tools
for external agents. Opposite direction from docs/MCP.md (which documents
Aether *consuming* Kite's MCP server during development).

Auth: reuses the API-key layer (app/core/auth.py), NOT Clerk — an agent
connecting here is an external caller, not a signed-in dashboard user.
Mounted onto the main FastAPI app at /mcp (see app/main.py), guarded by
McpAuthMiddleware so no tool call reaches the MCP server unauthenticated.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from mcp.server.fastmcp import FastMCP
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.application.services.api_key_service import ApiKeyService
from app.core.database import SessionLocal

mcp = FastMCP(
    name="aether",
    instructions="Read-only NSE/BSE market data: stock dossiers, fundamentals, technicals.",
)
# We mount the returned Starlette app at /mcp ourselves (app/main.py) — its
# own internal route would otherwise ALSO default to /mcp, doubling up to
# /mcp/mcp. Root it at "/" so our outer mount is the only /mcp in the path.
mcp.settings.streamable_http_path = "/"


def _dec(v: Decimal | None) -> float | None:
    return float(v) if v is not None else None


@mcp.tool()
async def get_stock_dossier(symbol: str) -> dict[str, Any]:
    """Price, fundamentals, and technicals snapshot for one NSE-listed stock.

    Args:
        symbol: NSE trading symbol, e.g. "RELIANCE", "TCS".
    """
    from app.application.services.stock_dossier_service import StockDossierService
    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    async with SessionLocal() as session:
        row = await SqlAlchemySymbolRepository(session).get_by_symbol(symbol)
        if row is None:
            return {"error": f"{symbol.upper()} not in NSE universe"}
        d = await StockDossierService(session).get(row)
        return {
            "symbol": d.symbol,
            "name": d.name,
            "sector": d.sector,
            "industry": d.industry,
            "trading_date": d.trading_date.isoformat() if d.trading_date else None,
            "close": _dec(d.close),
            "change_pct": _dec(d.change_pct),
            "high_52w": _dec(d.high_52w),
            "low_52w": _dec(d.low_52w),
            "pct_from_52w_high": _dec(d.pct_from_52w_high),
            "market_cap_cr": _dec(d.market_cap_cr),
            "trailing_pe": _dec(d.trailing_pe),
            "dividend_yield": _dec(d.dividend_yield),
            "rs_rating": d.rs_rating,
            "above_sma50": d.above_sma50,
            "above_sma200": d.above_sma200,
        }


class McpAuthMiddleware:
    """ASGI-level guard in front of the MCP mount — plain FastAPI `Depends`
    doesn't apply to a mounted sub-app, so auth has to happen here instead."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        request = Request(scope, receive=receive)
        raw_key = request.headers.get("x-api-key")
        if not raw_key:
            response = JSONResponse({"detail": "Missing X-API-Key header"}, status_code=401)
            return await response(scope, receive, send)

        async with SessionLocal() as session:
            record = await ApiKeyService(session).validate(raw_key)
        if record is None:
            response = JSONResponse({"detail": "Invalid or revoked API key"}, status_code=401)
            return await response(scope, receive, send)

        await self.app(scope, receive, send)
