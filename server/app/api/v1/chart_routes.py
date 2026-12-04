"""Routes for the chart engine workspace: quotes, per-user storage, live prices.

Kept apart from router.py so the chart side plugs in and out as one unit.
"""

from __future__ import annotations

import asyncio
import contextlib
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.live_hub import live_hub, tick_dict
from app.application.services.quotes_service import QuotesService
from app.application.services.user_store_service import UserStoreError, UserStoreService
from app.core.auth import get_current_user_id, optional_admin, require_admin, verify_session_token
from app.core.config import settings
from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1", tags=["chart"])


class QuoteSchema(BaseModel):
    symbol: str
    last: float
    change: float
    change_pct: float
    volume: int | None
    time: int
    live: bool


class QuotesResponse(BaseModel):
    quotes: list[QuoteSchema]


@router.get("/quotes", response_model=QuotesResponse)
async def get_quotes(
    symbols: str = Query(..., description="Comma-separated NSE symbols, up to 500"),
    is_admin: bool = Depends(optional_admin),
    session: AsyncSession = Depends(get_db_session),
) -> QuotesResponse:
    syms = [s for s in symbols.split(",") if s.strip()]
    if len(syms) > 500:
        raise HTTPException(status_code=422, detail="At most 500 symbols per request")
    rows = await QuotesService(session).quotes(syms, include_live=is_admin)
    return QuotesResponse(quotes=[QuoteSchema(**r.__dict__) for r in rows])


# ---- per-user storage ---------------------------------------------------------


@router.get("/me/store/{key}")
async def get_store(key: str, user_id: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    try:
        return {"key": key, "value": await UserStoreService(session).get(user_id, key)}
    except UserStoreError as e:
        raise HTTPException(status_code=422, detail=str(e)) from None


@router.put("/me/store/{key}")
async def put_store(
    key: str,
    value: Any = Body(..., embed=True),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, str]:
    try:
        await UserStoreService(session).put(user_id, key, value)
    except UserStoreError as e:
        raise HTTPException(status_code=422, detail=str(e)) from None
    return {"key": key, "status": "saved"}


# ---- web push for alerts -----------------------------------------------------------


@router.get("/push/key")
async def push_key() -> dict[str, str | None]:
    """VAPID public key for the browser's push subscription (null when push is off)."""
    return {"key": settings.vapid_public_key or None}


@router.put("/me/push")
async def push_subscribe(
    subscription: dict[str, Any] = Body(..., embed=True),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    from app.application.services.alert_service import PUSH_KEY

    endpoint = subscription.get("endpoint")
    if not isinstance(endpoint, str) or not endpoint.startswith("https://") or not isinstance(subscription.get("keys"), dict):
        raise HTTPException(status_code=422, detail="Not a push subscription")
    store = UserStoreService(session)
    subs = [s for s in (await store.get(user_id, PUSH_KEY) or []) if s.get("endpoint") != endpoint]
    subs.append({"endpoint": endpoint, "keys": subscription["keys"]})
    await store.put(user_id, PUSH_KEY, subs[-10:])
    return {"devices": len(subs[-10:])}


@router.post("/me/push/test")
async def push_test(user_id: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_db_session)) -> dict[str, str]:
    from app.application.services.alert_service import push_configured, push_to_user

    if not push_configured():
        raise HTTPException(status_code=503, detail="Push is not configured (VAPID keys)")
    await push_to_user(session, user_id, [{"symbol": "TEST", "kind": "above", "value": 0, "triggeredPrice": 0, "note": "Test notification"}])
    return {"status": "sent"}


# ---- live (admin only) -----------------------------------------------------------


@router.get("/live/status")
async def live_status(_: str = Depends(require_admin)) -> dict[str, Any]:
    return live_hub.status()


class CandleSchema(BaseModel):
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: int


@router.get("/live/candles", response_model=list[CandleSchema])
async def live_candles(
    symbol: str,
    interval: str = Query("5m", pattern="^(1m|3m|5m|10m|15m|30m|1h|1D)$"),
    days: int = Query(30, ge=1, le=2000),
    _: str = Depends(require_admin),
) -> list[CandleSchema]:
    if not live_hub.configured:
        raise HTTPException(status_code=503, detail="Live feed not configured (ANGEL_* keys)")
    end = datetime.now(timezone.utc)
    try:
        rows = await live_hub.candles(symbol.upper(), interval, end - timedelta(days=days), end)
    except Exception as e:  # noqa: BLE001 - broker errors are shown to the admin as-is
        raise HTTPException(status_code=502, detail=str(e)) from None
    return [CandleSchema(**c.__dict__) for c in rows]


@router.get("/live/flow")
async def live_flow(symbol: str, _: str = Depends(require_admin)) -> dict[str, Any]:
    """Today's per-minute order flow for one symbol (tick-rule buy/sell volume, book totals)."""
    return {"symbol": symbol.upper(), "minutes": live_hub.flow.minutes(symbol.upper())}


@router.get("/live/depth")
async def live_depth(symbol: str, _: str = Depends(require_admin)) -> dict[str, Any]:
    """Five-level market depth for one symbol (poll about once a second)."""
    if not live_hub.configured:
        raise HTTPException(status_code=503, detail="Live data is not configured")
    try:
        return await live_hub.depth(symbol)
    except Exception as e:  # noqa: BLE001 - broker login etc.
        raise HTTPException(status_code=503, detail=str(e)) from None


@router.post("/live/universe")
async def live_universe(_: str = Depends(require_admin), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """Stream every active stock (for live sector and industry heat)."""
    from app.infrastructure.persistence.models import SymbolModel

    syms = list((await session.execute(select(SymbolModel.symbol).where(SymbolModel.is_active.is_(True)))).scalars())
    try:
        n = await live_hub.subscribe_universe(syms)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(e)) from None
    return {"streaming": n, "requested": len(syms)}


@router.get("/live/heat")
async def live_heat(_: str = Depends(require_admin), session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    """Industries and sectors ranked by the average live change of their members."""
    from app.infrastructure.persistence.models import SymbolMetaModel, SymbolModel

    ticks = live_hub.latest_all()
    if not ticks:
        return {"industries": [], "sectors": [], "stocks": 0}
    rows = (
        await session.execute(
            select(SymbolModel.symbol, SymbolMetaModel.sector, SymbolMetaModel.industry)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(SymbolModel.symbol.in_(list(ticks)))
        )
    ).all()

    def group(idx: int) -> list[dict[str, Any]]:
        acc: dict[str, list[float]] = {}
        for row in rows:
            name = row[idx]
            t = ticks.get(row[0])
            if not name or not t or not t.prev_close:
                continue
            acc.setdefault(name, []).append((t.ltp - t.prev_close) / t.prev_close * 100)
        out = [
            {"name": k, "members": len(v), "avg_change_pct": round(sum(v) / len(v), 2), "up": sum(1 for x in v if x > 0)}
            for k, v in acc.items()
            if len(v) >= 3
        ]
        return sorted(out, key=lambda x: x["avg_change_pct"], reverse=True)

    return {"industries": group(2), "sectors": group(1), "stocks": len(ticks)}


@router.websocket("/live/ws")
async def live_ws(ws: WebSocket, token: str = Query(...)) -> None:
    """Browser ↔ live hub. Client sends {"symbols": [...]}; server sends {"ticks": [...]} batches."""
    try:
        user = verify_session_token(token)
    except HTTPException:
        await ws.close(code=4401)
        return
    if user not in settings.admin_user_id_set:
        await ws.close(code=4403)
        return
    await ws.accept()
    if not live_hub.configured:
        await ws.send_json({"error": "Live feed not configured (ANGEL_* keys)"})
        await ws.close()
        return

    client = None

    async def pump() -> None:
        while True:
            first = await client.queue.get()
            batch = {first.symbol: first}
            await asyncio.sleep(0.25)  # coalesce a quarter-second of ticks
            while not client.queue.empty():
                t = client.queue.get_nowait()
                batch[t.symbol] = t
            await ws.send_json({"ticks": [tick_dict(t) for t in batch.values()]})

    sender: asyncio.Task | None = None
    try:
        while True:
            msg = await ws.receive_json()
            symbols = [str(s) for s in msg.get("symbols", [])][:3000]
            try:
                if client is None:
                    client, live = await live_hub.add_client(symbols)
                    sender = asyncio.create_task(pump())
                else:
                    live = await live_hub.set_symbols(client, symbols)
                await ws.send_json({"subscribed": live})
            except Exception as e:  # noqa: BLE001 - tell the browser why live is off
                await ws.send_json({"error": str(e)})
    except WebSocketDisconnect:
        pass
    finally:
        if sender:
            sender.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await sender
        if client:
            await live_hub.remove_client(client)
