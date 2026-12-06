"""Script alerts and scheduled scans, checked on the server after the close.

User store keys (written by the chart workspace):
  "chart.scriptAlerts": [{id, name, code, symbols: [..] | null, active, createdAt, lastRun}]
      alert(cond, "text") lines in a script, for some symbols or the whole market
  "chart.scans": [{id, name, code, notify, lastRun, ...}]
      saved formula scans; notify = tell me about stocks newly matching
  "scan.watch": [{id, name, groups: [{mode, clauses: [{id, value}]}], index, lastRun}]
      saved /scan screens with the bell on: tell me about stocks that entered today

Hits are added to "chart.alertsLog" and pushed to the user's devices. Each entry runs once
per trading day (lastRun), so a re-run of the job never repeats a hit."""

from __future__ import annotations

import logging
import time
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.alert_service import append_log, push_message
from app.application.services.script import market as M
from app.application.services.user_store_service import UserStoreService
from app.infrastructure.persistence.models import UserStoreModel

log = logging.getLogger(__name__)

ALERTS_KEY = "chart.scriptAlerts"
SCANS_KEY = "chart.scans"
WATCH_KEY = "scan.watch"


async def _watched_screens(session: AsyncSession, store: UserStoreService, user_id: str, today: str, force: bool) -> list[dict[str, Any]]:
    """Saved /scan screens: stocks that match today but did not match the session before."""
    from app.application.services.scanner_service import ScanClause, ScanGroup, ScannerService

    items = list(await store.get(user_id, WATCH_KEY) or [])
    out: list[dict[str, Any]] = []
    changed = False
    for it in items:
        if it.get("lastRun") == today and not force:
            continue
        groups = [
            ScanGroup(mode="any" if g.get("mode") == "any" else "all", clauses=[ScanClause(id=c["id"], value=c.get("value")) for c in g.get("clauses", [])])
            for g in it.get("groups", [])
        ]
        try:
            res = await ScannerService(session).run(groups, limit=500, index=it.get("index"), compare_sessions_back=1)
            entered = [r.symbol for r in res.entered]
            it.pop("error", None)
        except ValueError as e:
            it["error"] = str(e)
            entered = []
        it["lastRun"] = today
        it["lastHits"] = len(entered)
        changed = True
        name = it.get("name") or "Saved scan"
        now = int(time.time() * 1000)
        for sym in entered:
            out.append({"time": now, "symbol": sym, "text": f"{sym}: {name} — new match", "source": "scan", "name": name, "date": today})
    if changed:
        await store.put(user_id, WATCH_KEY, items)
    return out


async def run_user_script_alerts(session: AsyncSession, user_id: str, *, force: bool = False) -> list[dict[str, Any]]:
    store = UserStoreService(session)
    m = await M.market(session)
    today = m.asof.isoformat()
    entries: list[dict[str, Any]] = []
    for key, is_scan in ((ALERTS_KEY, False), (SCANS_KEY, True)):
        items = list(await store.get(user_id, key) or [])
        changed = False
        for it in items:
            if is_scan and not it.get("notify"):
                continue
            if not is_scan and not it.get("active", True):
                continue
            if it.get("lastRun") == today and not force:
                continue
            try:
                hits = await M.script_alert_hits(session, str(it.get("code", "")), None if is_scan else it.get("symbols"))
                it.pop("error", None)
            except M.ScanInputError as e:
                it["error"] = str(e)
                hits = []
            if is_scan:
                hits = [h for h in hits if h["message"].startswith("New match")]
            it["lastRun"] = today
            it["lastHits"] = len(hits)
            changed = True
            name = it.get("name") or ("Scan" if is_scan else "Script alert")
            now = int(time.time() * 1000)
            for h in hits:
                entries.append(
                    {
                        "time": now,
                        "symbol": h["symbol"],
                        "text": f"{h['symbol']}: {name} — new match (close {h['close']})" if is_scan else f"{h['symbol']}: {h['message']} (close {h['close']})",
                        "source": "scan" if is_scan else "script",
                        "name": name,
                        "date": h["date"],
                    }
                )
        if changed:
            await store.put(user_id, key, items)
    entries += await _watched_screens(session, store, user_id, today, force)
    if entries:
        await append_log(session, user_id, entries)
        title = "Aether: 1 alert" if len(entries) == 1 else f"Aether: {len(entries)} alerts"
        body = "\n".join(e["text"] for e in entries[:8]) + (f"\n…and {len(entries) - 8} more" if len(entries) > 8 else "")
        await push_message(session, user_id, title, body, f"/chart?symbol={entries[0]['symbol']}")
    return entries


async def run_all_script_alerts(session: AsyncSession) -> int:
    users = (
        await session.execute(select(UserStoreModel.user_id).where(UserStoreModel.key.in_([ALERTS_KEY, SCANS_KEY, WATCH_KEY])).distinct())
    ).scalars().all()
    total = 0
    for uid in users:
        try:
            total += len(await run_user_script_alerts(session, uid))
        except Exception:  # noqa: BLE001 - one user's bad script must not stop the rest
            log.exception("script alerts failed for a user")
            await session.rollback()
    return total
