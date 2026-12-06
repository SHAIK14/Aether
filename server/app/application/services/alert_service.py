"""Price alerts from the chart workspace, checked on the server so they fire with the
page closed: after the end-of-day prices land, and every few seconds while the live
hub streams. A hit is marked in the user's store and pushed to their devices.

Alerts live in user_store under "chart.alerts" (the workspace's format, see
client/chart-engine/workspace/model.ts). Push subscriptions live under
"push.subscriptions".
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.infrastructure.persistence.models import UserStoreModel

log = logging.getLogger(__name__)

ALERTS_KEY = "chart.alerts"
PUSH_KEY = "push.subscriptions"
LOG_KEY = "chart.alertsLog"
LOG_MAX = 300


@dataclass(frozen=True)
class Price:
    last: float
    change_pct: float
    time: int  # UTC seconds of the price


def alert_text(a: dict[str, Any]) -> str:
    sym, v = a.get("symbol"), a.get("value")
    return {
        "above": f"{sym} crosses above {v}",
        "below": f"{sym} crosses below {v}",
        "changeUp": f"{sym} up {v}% on the day",
        "changeDown": f"{sym} down {v}% on the day",
        "lineCross": f"{sym} crosses {a.get('side', 'above')} the drawn line",
    }.get(a.get("kind", ""), f"{sym} alert")


def line_value(line: dict[str, Any], t: float) -> float:
    """A drawn line's price at time t (seconds), extended through its two points."""
    t1, p1, t2, p2 = float(line["t1"]), float(line["p1"]), float(line["t2"]), float(line["p2"])
    return p1 if t2 == t1 else p1 + (p2 - p1) * (t - t1) / (t2 - t1)


def is_hit(a: dict[str, Any], p: Price) -> bool:
    v = float(a.get("value", 0))
    kind = a.get("kind")
    if kind == "above":
        return p.last >= v
    if kind == "below":
        return p.last <= v
    if kind == "changeUp":
        return p.change_pct >= v
    if kind == "changeDown":
        return p.change_pct <= -v
    if kind == "lineCross" and isinstance(a.get("line"), dict):
        lv = line_value(a["line"], p.time)
        return p.last <= lv if a.get("side") == "below" else p.last >= lv
    return False


def evaluate(alerts: list[dict[str, Any]], prices: dict[str, Price], now_ms: int) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Pure: returns (updated alerts, the ones that fired now). Prices older than a day
    before an alert was created don't count, so a new alert never fires on stale data."""
    out, fired = [], []
    for a in alerts:
        p = prices.get(str(a.get("symbol", "")).upper())
        if not a.get("active") or p is None or p.time * 1000 < int(a.get("createdAt", 0)) - 86_400_000 or not is_hit(a, p):
            out.append(a)
            continue
        hit = {**a, "active": False, "triggeredAt": now_ms, "triggeredPrice": round(p.last, 2)}
        out.append(hit)
        fired.append(hit)
    return out, fired


async def active_alert_symbols(session: AsyncSession) -> set[str]:
    rows = (await session.execute(select(UserStoreModel.value).where(UserStoreModel.key == ALERTS_KEY))).scalars()
    return {str(a.get("symbol", "")).upper() for alerts in rows for a in (alerts or []) if a.get("active")}


async def run_alerts(session: AsyncSession, prices: dict[str, Price]) -> int:
    """Check every user's alerts against `prices`; save and push the hits. Returns hits."""
    rows = (await session.execute(select(UserStoreModel).where(UserStoreModel.key == ALERTS_KEY))).scalars().all()
    total = 0
    now_ms = int(time.time() * 1000)
    for row in rows:
        updated, fired = evaluate(list(row.value or []), prices, now_ms)
        if not fired:
            continue
        row.value = updated
        total += len(fired)
        await session.commit()
        await append_log(
            session,
            row.user_id,
            [{"time": now_ms, "symbol": a.get("symbol"), "text": f"{alert_text(a)} (now {a['triggeredPrice']})", "source": "price", "note": a.get("note")} for a in fired],
        )
        await push_to_user(session, row.user_id, fired)
    return total


async def append_log(session: AsyncSession, user_id: str, entries: list[dict[str, Any]]) -> None:
    """Newest first, capped. Read by the workspace's Alerts tab (engine storage key "alertsLog")."""
    if not entries:
        return
    from app.application.services.user_store_service import UserStoreService

    store = UserStoreService(session)
    old = await store.get(user_id, LOG_KEY) or []
    await store.put(user_id, LOG_KEY, (entries + list(old))[:LOG_MAX])


async def eod_prices(session: AsyncSession, symbols: set[str]) -> dict[str, Price]:
    from app.application.services.quotes_service import QuotesService

    quotes = await QuotesService(session).quotes(sorted(symbols))
    return {q.symbol: Price(q.last, q.change_pct, q.time) for q in quotes}


async def run_eod_alerts(session: AsyncSession) -> int:
    symbols = await active_alert_symbols(session)
    if not symbols:
        return 0
    return await run_alerts(session, await eod_prices(session, symbols))


# ---- web push --------------------------------------------------------------------


def push_configured() -> bool:
    return bool(settings.vapid_public_key and settings.vapid_private_key)


async def push_to_user(session: AsyncSession, user_id: str, fired: list[dict[str, Any]]) -> None:
    body = "\n".join(f"{alert_text(a)} (now {a['triggeredPrice']})" + (f" — {a['note']}" if a.get("note") else "") for a in fired)
    title = "Aether alert" if len(fired) == 1 else f"Aether: {len(fired)} alerts"
    await push_message(session, user_id, title, body, f"/chart?symbol={fired[0].get('symbol', '')}")


async def push_message(session: AsyncSession, user_id: str, title: str, body: str, url: str) -> None:
    if not push_configured():
        return
    row = await session.get(UserStoreModel, (user_id, PUSH_KEY))
    subs: list[dict[str, Any]] = list(row.value or []) if row else []
    if not subs:
        return
    payload = json.dumps({"title": title, "body": body, "url": url})
    keep = []
    for sub in subs:
        ok = await asyncio.to_thread(_send, sub, payload)
        if ok is not False:  # drop only subscriptions the push service says are gone
            keep.append(sub)
    if row is not None and len(keep) != len(subs):
        row.value = keep
        await session.commit()


def _send(sub: dict[str, Any], payload: str) -> bool | None:
    from pywebpush import WebPushException, webpush

    try:
        webpush(
            subscription_info=sub,
            data=payload,
            vapid_private_key=settings.vapid_private_key,
            vapid_claims={"sub": settings.vapid_subject or "mailto:alerts@localhost"},
            ttl=3600,
        )
        return True
    except WebPushException as e:
        status = getattr(e.response, "status_code", None)
        if status in (404, 410):
            return False
        log.warning("push failed: %s", e)
        return None
