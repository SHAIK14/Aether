"""News engine on the chart: one marker per story (size and direction in the colour,
type in the letter), each with what that kind of event has done before, plus the
dates coming up after the last bar. Data from the news engine's tables."""

from __future__ import annotations

from datetime import datetime, timedelta

from app.application.services.insight.base import LayerInfo, register, ts
from app.news_plugs import queries as Q
from news_engine.clock import IST

INFO = LayerInfo(
    id="news",
    name="News engine: events and what they did",
    group="Connect the dots",
    description="Every filing, order, deal, rating and headline as one marker per story, sized and scored, with its base rate and upcoming dates.",
)
MIN_PRIORITY = 35
DAYS = 750


def _tone(e: dict) -> str:
    if e["direction"] > 0:
        return "up"
    if e["direction"] < 0:
        return "down"
    return "muted"


@register(INFO)
async def build(ctx):
    since = datetime.now(IST) - timedelta(days=DAYS)
    evs = await Q.feed(ctx.session, symbols=[ctx.symbol], since=since, min_priority=MIN_PRIORITY, limit=400)
    upcoming = await Q.calendar(ctx.session, symbols=[ctx.symbol], start=datetime.now(IST).date(), end=datetime.now(IST).date() + timedelta(days=60))
    upcoming = [u for u in upcoming if u["symbol"]]
    if not evs and not upcoming:
        return None
    by_day: dict[int, list[dict]] = {}
    for e in evs:
        d = (e.get("reaction") or {}).get("date") or e["published_at"].astimezone(IST).date()
        by_day.setdefault(ts(d), []).append(e)
    markers = []
    for t, group in sorted(by_day.items()):
        lead = max(group, key=lambda e: e["priority"])
        detail = []
        for e in sorted(group, key=lambda e: -e["priority"]):
            line = f"{e['line']} (priority {e['priority']})"
            if (r := e.get("reaction")) and r.get("ar5") is not None:
                line += f" · 5 days later {r['ar5']:+.1f}% vs market"
            detail.append(line)
            if e.get("base_rate"):
                detail.append("  " + e["base_rate"]["text"])
        big = lead["size_tier"] == "large" or lead["priority"] >= 70
        markers.append({
            "time": t, "position": "aboveBar" if lead["direction"] >= 0 else "belowBar", "shape": "square" if big else "circle",
            "color": _tone(lead), "text": "".join(dict.fromkeys(e["mark"] for e in group))[:3], "detail": detail[:12],
        })
    for u in upcoming:
        markers.append({"time": ts(u["day"]), "position": "aboveBar", "shape": "arrowDown", "color": "warn", "text": "◷", "detail": [f"Coming: {u['title']} ({u['day']:%d %b})"] + [f"  past results day 1: {p['r1']:+.1f}%" for p in u.get("past_reactions", []) if p.get("r1") is not None][:4]})
    rows = [
        {"cells": [e["published_at"].astimezone(IST).strftime("%d %b %y"), e["line"][:110], str(e["priority"]), f"{e['reaction']['ar20']:+.1f}%" if e.get("reaction") and e["reaction"].get("ar20") is not None else "—"], "time": ts(e["published_at"].astimezone(IST).date()), "tone": _tone(e)}
        for e in sorted(evs, key=lambda e: -e["priority"])[:15]
    ]
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "overlay",
        "markers": markers,
        "summary": {
            "headline": f"{len(evs)} stories in two years" + (f", {len(upcoming)} dates coming" if upcoming else ""),
            "items": [{"label": "Next", "value": f"{upcoming[0]['title']} on {upcoming[0]['day']:%d %b}"}] if upcoming else [],
            "table": {"columns": ["Date", "Event", "Priority", "20 days vs market"], "rows": rows},
        },
    }
