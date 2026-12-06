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
    instructions="NSE market data (stock dossiers, fundamentals, technicals, quotes) and the chart workspace watchlists.",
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


# ---- chart workspace -----------------------------------------------------------
# The workspace stores the owner's watchlists under this key (client/lib/chartEngine/aetherStorage.ts).
# Aether is a personal desk: the owner is the first admin user id.
WATCHLISTS_KEY = "chart.watchlists"


def _owner() -> str | None:
    from app.core.config import settings

    ids = [u.strip() for u in settings.admin_user_ids.split(",") if u.strip()]
    return ids[0] if ids else None


@mcp.tool()
async def get_quotes(symbols: list[str]) -> list[dict[str, Any]]:
    """Latest end-of-day close and day change for up to 500 NSE symbols.

    Args:
        symbols: NSE trading symbols, e.g. ["RELIANCE", "TCS"].
    """
    from app.application.services.quotes_service import QuotesService

    async with SessionLocal() as session:
        rows = await QuotesService(session).quotes(symbols)
    return [{"symbol": q.symbol, "last": q.last, "change_pct": round(q.change_pct, 2), "volume": q.volume} for q in rows]


@mcp.tool()
async def list_watchlists() -> list[dict[str, Any]]:
    """The chart workspace's watchlists: name and symbols of each."""
    from app.application.services.user_store_service import UserStoreService

    owner = _owner()
    if not owner:
        return []
    async with SessionLocal() as session:
        lists = await UserStoreService(session).get(owner, WATCHLISTS_KEY) or []
    return [{"name": w.get("name"), "symbols": w.get("symbols", [])} for w in lists]


@mcp.tool()
async def add_to_watchlist(name: str, symbols: list[str]) -> dict[str, Any]:
    """Add NSE symbols to a chart workspace watchlist, creating the list if needed.
    Unknown symbols are skipped and reported.

    Args:
        name: Watchlist name, e.g. "Breakouts".
        symbols: NSE trading symbols to add.
    """
    import time

    from app.application.services.quotes_service import QuotesService
    from app.application.services.user_store_service import UserStoreService

    owner = _owner()
    if not owner:
        return {"error": "No admin user configured (ADMIN_USER_IDS)"}
    wanted = [s.strip().upper() for s in symbols if s.strip()]
    async with SessionLocal() as session:
        known = {q.symbol for q in await QuotesService(session).quotes(wanted)}
        store = UserStoreService(session)
        lists = await store.get(owner, WATCHLISTS_KEY) or []
        target = next((w for w in lists if str(w.get("name", "")).lower() == name.lower()), None)
        if target is None:
            target = {"id": f"w{int(time.time() * 1000):x}", "name": name, "symbols": []}
            lists.append(target)
        added = [s for s in wanted if s in known and s not in target["symbols"]]
        target["symbols"] = [*target["symbols"], *added]
        await store.put(owner, WATCHLISTS_KEY, lists)
    return {"watchlist": target["name"], "added": added, "unknown": [s for s in wanted if s not in known], "size": len(target["symbols"])}


# ---- news engine (docs/NEWS_ENGINE.md §14) --------------------------------------


def _clean(v: Any) -> Any:
    """JSON-safe: dates to ISO strings, Decimals to floats."""
    from datetime import date, datetime

    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items()}
    if isinstance(v, (list, tuple, set)):
        return [_clean(x) for x in v]
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return float(v)
    return v


@mcp.tool()
async def news_events(symbol: str | None = None, types: list[str] | None = None, min_priority: int = 40, days: int = 7, limit: int = 50) -> list[dict[str, Any]]:
    """News engine events: one per story (filings, orders, deals, ratings, results, headlines),
    newest first, each with its priority, size, reaction and base rate.

    Args:
        symbol: NSE symbol to filter on, or None for the whole market.
        types: event type codes (see news_taxonomy), e.g. ["order_win", "rating_down"].
        min_priority: 0-100; 50+ is usually worth reading.
        days: how far back.
        limit: at most this many (max 200).
    """
    from datetime import datetime, timedelta

    from app.news_plugs import queries as Q
    from news_engine.clock import IST

    async with SessionLocal() as session:
        rows = await Q.feed(session, symbols=[symbol] if symbol else None, types=types, min_priority=min_priority, since=datetime.now(IST) - timedelta(days=days), limit=min(limit, 200))
    keep = ("story_id", "symbol", "type", "type_label", "direction", "priority", "size_tier", "size_pct", "line", "published_at", "confirmed", "story", "reaction", "base_rate", "url", "facts")
    return _clean([{k: r.get(k) for k in keep} for r in rows])


@mcp.tool()
async def news_story(story_id: str) -> dict[str, Any]:
    """One story with every source that reported it, its events and links (news → filing, order → concall ...)."""
    from app.news_plugs import queries as Q

    async with SessionLocal() as session:
        out = await Q.story(session, story_id)
    return _clean(out or {"error": "No such story"})


@mcp.tool()
async def news_calendar(symbols: list[str] | None = None, days: int = 14) -> list[dict[str, Any]]:
    """What is coming: results dates, ex-dates, F&O expiry, bans. Results items carry the stock's last four day-1 reactions."""
    from datetime import datetime, timedelta

    from app.news_plugs import queries as Q
    from news_engine.clock import IST

    today = datetime.now(IST).date()
    async with SessionLocal() as session:
        return _clean(await Q.calendar(session, symbols=symbols, start=today, end=today + timedelta(days=days)))


@mcp.tool()
async def news_base_rate(type: str, size: str | None = None, cap: str | None = None) -> list[dict[str, Any]]:
    """What this kind of event has done to prices before: count, average and median return against the
    market at day 0/1/5/20/60, and the share that were positive.

    Args:
        type: event type code, e.g. "order_win".
        size: small | medium | large | none, or None for all.
        cap: large | mid | small | micro, or None for all.
    """
    from app.news_plugs import queries as Q

    async with SessionLocal() as session:
        rows = await Q.base_rates(session, type=type, size=size or "*", cap=cap or "*", dir="*", window="*")
    return _clean(rows)


@mcp.tool()
async def news_promises(symbol: str) -> dict[str, Any]:
    """Management guidance from concalls and whether it was kept (met, beat, missed, raised, cut, open), with a credibility score."""
    from app.news_plugs import queries as Q

    async with SessionLocal() as session:
        return _clean(await Q.promises(session, symbol))


@mcp.tool()
async def news_earnings(symbol: str) -> dict[str, Any]:
    """The earnings chain for the latest results: run-up, quality flags and grade, surprise against
    the company's own trend, guidance credibility, reaction, and where the readings disagree."""
    from app.news_plugs import queries as Q

    async with SessionLocal() as session:
        out = await Q.cockpit(session, symbol)
    return _clean(out or {"error": "No results event for this stock yet"})


@mcp.tool()
async def news_taxonomy() -> list[dict[str, Any]]:
    """The news engine's event types: code, group, label, default direction and base priority."""
    from news_engine import taxonomy

    return [{"code": t.code, "group": t.group, "label": t.label, "direction": t.direction, "base": t.base} for t in taxonomy.TYPES.values()]


# ---- chart, scanner, scripts, options (for the AI layer, docs/AI_AGENTS.md §4) ----------


@mcp.tool()
async def insight_layers(symbol: str, layers: list[str] | None = None) -> dict[str, Any]:
    """The chart's insight layers for one stock as data: earnings, reactions, valuation,
    ownership, confluence, cash, moves (why it moved), story lane, peers, F&O, options,
    news, patterns. Each has a summary (headline, items, table) and dated markers.

    Args:
        symbol: NSE symbol.
        layers: layer ids; None = all of them.
    """
    from app.application.services.insight import build_layers, layer_infos

    ids = layers or [i.id for i in layer_infos()]
    async with SessionLocal() as session:
        out = await build_layers(session, symbol, ids)
    if out is None:
        return {"error": f"Unknown symbol {symbol}"}
    slim = []
    for l in out["layers"]:
        slim.append({"id": l.get("id"), "title": l.get("title"), "note": l.get("note"), "summary": l.get("summary"),
                     "markers": [{"time": m.get("time"), "text": m.get("text"), "detail": m.get("detail")} for m in (l.get("markers") or [])][-40:]})
    return _clean({"symbol": out["symbol"], "layers": slim})


@mcp.tool()
async def scan_stocks(clauses: list[dict[str, Any]], mode: str = "all", limit: int = 50) -> dict[str, Any]:
    """Run the stock scanner with ready-made filters (no code). Each clause is
    {"id": ..., "value": ...}, e.g. {"id": "rs_min", "value": 80},
    {"id": "ev_order_large_30d", "value": true}, {"id": "ev_results_good", "value": true},
    {"id": "above_sma50", "value": true}. Catalyst clauses start with ev_.

    Args:
        clauses: filters, all must match (mode "all") or any (mode "any").
        mode: "all" or "any".
        limit: at most this many rows (max 200).
    """
    from app.application.services.scanner_service import ScanClause, ScanGroup, ScannerService

    async with SessionLocal() as session:
        r = await ScannerService(session).run([ScanGroup(mode=mode, clauses=[ScanClause(id=c["id"], value=c.get("value")) for c in clauses])], limit=min(limit, 200))
    keep = ("symbol", "name", "sector", "industry", "close", "change_pct", "rs", "pct_from_52w", "story", "story_priority", "fuel_state")
    return _clean({"asof": r.asof, "matched": r.hit_count, "rows": [{k: getattr(h, k, None) for k in keep} for h in r.rows]})


@mcp.tool()
async def script_scan(code: str, as_of: str | None = None, limit: int = 100) -> dict[str, Any]:
    """Run an AetherScript scan over every liquid stock: scan(cond) filters, column(x, "Title")
    adds columns. Functions include sma, ema, rsi, atr, highest, crossover, within, barssince,
    security("W", ...), event("order_win"|"good"|"bad"|group), story_priority().
    A past as_of (YYYY-MM-DD) also shows what happened 5/20/60 sessions later.
    """
    from datetime import date as _date

    from app.application.services.script import market as M

    async with SessionLocal() as session:
        try:
            out = await M.scan(session, code, as_of=_date.fromisoformat(as_of) if as_of else None, limit=min(limit, 500))
        except M.ScanInputError as e:
            return {"error": str(e)}
    return _clean(out)


@mcp.tool()
async def script_test(code: str, sessions: int = 500) -> dict[str, Any]:
    """How a scan(cond) did historically across all liquid stocks: every signal bought at
    the next open, returns at 5/20/60 sessions against all stocks, win rate, by year.
    Stocks are today's liquid list (survivorship bias: real results a bit worse)."""
    from app.application.services.script import market as M

    async with SessionLocal() as session:
        try:
            out = await M.scan_test(session, code, sessions=min(max(sessions, 60), 1450))
        except M.ScanInputError as e:
            return {"error": str(e)}
    return _clean(out)


@mcp.tool()
async def options_summary(symbol: str) -> dict[str, Any]:
    """End-of-day options read for an F&O stock or index (NIFTY, BANKNIFTY…): ATM implied
    volatility and IV rank, expected move to expiry and for a week, call/put walls, gamma
    strike, PCR and max pain, from NSE closing prices."""
    from app.application.services.options import service as O

    async with SessionLocal() as session:
        h = await O.history(session, symbol.upper(), days=260)
    if not h:
        return {"error": f"No option data for {symbol}"}
    h = dict(h)
    for k in ("series", "history"):
        if isinstance(h.get(k), list):
            h[k] = h[k][-30:]
    return _clean(h)


@mcp.tool()
async def news_why(symbols: list[str], days: int = 4) -> dict[str, Any]:
    """For a list of stocks: each one's most important news-engine story in the last few
    days, with what that kind of event usually does (base rate). Use it to explain moves."""
    from app.news_plugs import queries as Q

    async with SessionLocal() as session:
        return _clean(await Q.stories_for_symbols(session, symbols, days=days, min_priority=30))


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
