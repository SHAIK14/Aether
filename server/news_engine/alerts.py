"""Alerts (docs/NEWS_ENGINE.md §13): one alert per story, not per source. A later
source only sends an update ("confirmed by filing", "second source") to people who
already got the story. Latency is kept on every alert: published → seen → alerted.

A subscription is a plain dict, so any host can store it:
    {id, name, active, push, min_priority,
     symbols: [..] | None, watchlists: bool, types: [..] | None, groups: [..] | None,
     sectors: [..] | None, sizes: [..] | None, directions: [..] | None}
Empty filters match everything; a story must pass every filter that is set.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from news_engine.model import Event, Story

FRESH = timedelta(minutes=45)  # older items (a catch-up after downtime) don't alert
DEFAULT_SUB = {"id": "default", "name": "My watchlists", "active": True, "push": True, "min_priority": 55, "watchlists": True}
# Any stock, only the big stories (about five a day since 2020's data).
DEFAULT_MARKET_SUB = {"id": "market", "name": "Big stories, any stock", "active": True, "push": True, "min_priority": 70}
DEFAULT_SUBS = [DEFAULT_SUB, DEFAULT_MARKET_SUB]


def matches(sub: dict[str, Any], ev: Event, symbol: str | None, sector: str | None, watch: set[str]) -> bool:
    if not sub.get("active", True):
        return False
    if ev.priority + (30 if not ev.novelty else 0) < int(sub.get("min_priority", 0)):
        return False
    syms = set(sub.get("symbols") or [])
    if sub.get("watchlists"):
        syms |= watch
    if (sub.get("symbols") or sub.get("watchlists")) and (symbol is None or symbol not in syms):
        return False
    if sub.get("types") and ev.type not in sub["types"]:
        return False
    if sub.get("groups") and ev.group not in sub["groups"]:
        return False
    if sub.get("sectors") and (sector or "") not in sub["sectors"]:
        return False
    if sub.get("sizes") and (ev.size_tier or "none") not in sub["sizes"]:
        return False
    if sub.get("directions") and ev.direction not in sub["directions"]:
        return False
    return True


def plan(
    stories: list[Story],
    events: list[Event],
    subs: dict[str, list[dict[str, Any]]],
    lookup: dict[str, tuple[str | None, str | None]],
    watch: dict[str, set[str]],
    sent: set[tuple[str, str]],
    now: datetime,
) -> list[dict[str, Any]]:
    """Alerts to send. lookup: entity -> (symbol, sector); watch: user -> symbols;
    sent: (user, story id) pairs already alerted."""
    by_story: dict[str, list[Event]] = {}
    for e in events:
        if e.story_id:
            by_story.setdefault(e.story_id, []).append(e)
    out: list[dict[str, Any]] = []
    for st in stories:
        evs = by_story.get(st.id) or []
        if not evs:
            continue
        ev = max(evs, key=lambda e: e.seen_at)
        if ev.backfilled or now - ev.seen_at > FRESH:
            continue
        symbol, sector = lookup.get(st.entity, (None, None))
        for user, user_subs in subs.items():
            got = (user, st.id) in sent
            if st.changed == "new" and not got:
                kind = "new"
            elif st.changed in ("confirmed", "source") and got:
                kind = st.changed
            else:
                continue
            hit = next((s for s in user_subs if matches(s, ev, symbol, sector, watch.get(user, set()))), None)
            if hit is None:
                continue
            text = st.title if kind == "new" else ("Confirmed by filing: " if kind == "confirmed" else "Another source: ") + st.title
            out.append({
                "user": user,
                "story_id": st.id,
                "event_id": ev.id,
                "kind": kind,
                "symbol": symbol,
                "text": text,
                "priority": max(ev.priority, st.priority),
                "push": bool(hit.get("push", True)),
                "sub": hit.get("id"),
                "url": ev.url,
                "published_at": ev.published_at,
                "seen_at": ev.seen_at,
                "alerted_at": now,
            })
            sent.add((user, st.id))
    return out


def digest(events: list[dict[str, Any]], upcoming: list[dict[str, Any]], watch: set[str], top: int = 10) -> dict[str, Any]:
    """Daily digest: today's top events, tomorrow's calendar, and the watchlist."""
    fresh = [e for e in events if e.get("novelty", True)]
    best = sorted(fresh, key=lambda e: -e["priority"])[:top]
    mine = [e for e in fresh if e.get("symbol") in watch]
    return {
        "top": best,
        "watchlist": sorted(mine, key=lambda e: -e["priority"])[:top],
        "tomorrow": upcoming,
        "counts": {"events": len(fresh), "watchlist": len(mine)},
    }
