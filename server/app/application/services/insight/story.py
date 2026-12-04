"""Story lane: the stock's events on four rows (results, news, money, price), joined
into threads when they follow each other within two weeks. A thread such as
"results → gap up → promoter buys → block deal" reads as one story."""

from __future__ import annotations

from bisect import bisect_left
from dataclasses import dataclass, field
from datetime import date, timedelta

from app.application.services.insight.base import LayerInfo, cr, pct, register, ts

INFO = LayerInfo(
    id="story",
    name="Story lane",
    group="Connect the dots",
    description="Results, filings, insider and deal money and price events, joined into threads.",
)

ROWS = {"results": 4, "news": 3, "money": 2, "price": 1}
ROW_TONE = {"results": "#2563eb", "news": "#7c3aed", "money": "#d97706", "price": "muted"}
JOIN_DAYS = 14
NEWS_TAGS = {"order": "Order", "acquisition": "Acquisition", "fund_raise": "Fund raise", "capex": "Capex", "approval": "Approval", "rating": "Rating", "stake": "Stake"}
GRADE_WORD = {"strong": "strong", "good": "growing", "mixed": "mixed", "weak": "weak", "unknown": ""}


@dataclass
class Ev:
    d: date
    row: str
    short: str  # marker text
    text: str  # one line for the chain and hover
    tone: str | None = None


@dataclass
class Node:
    d: date
    events: list[Ev] = field(default_factory=list)
    joined: bool = False

    @property
    def row(self) -> str:
        return max(self.events, key=lambda e: ROWS[e.row]).row


def build_nodes(events: list[Ev]) -> list[Node]:
    """Same-day events share a node; a node joins the previous one within JOIN_DAYS."""
    nodes: list[Node] = []
    for e in sorted(events, key=lambda e: (e.d, -ROWS[e.row])):
        if nodes and nodes[-1].d == e.d:
            nodes[-1].events.append(e)
            continue
        joined = bool(nodes) and (e.d - nodes[-1].d).days <= JOIN_DAYS
        nodes.append(Node(e.d, [e], joined))
    return nodes


def threads(nodes: list[Node]) -> list[list[Node]]:
    out: list[list[Node]] = []
    for n in nodes:
        if n.joined and out:
            out[-1].append(n)
        else:
            out.append([n])
    return out


async def collect(ctx) -> list[Ev]:
    evs: list[Ev] = []
    for q in await ctx.quarters():
        if q.announced and not q.estimated:
            word = GRADE_WORD[q.grade]
            evs.append(Ev(q.announced, "results", "R", f"{q.label} results: profit {pct(q.pat_yoy, 0)}" + (f" ({word})" if word else ""), "up" if q.grade in ("strong", "good") else "down" if q.grade == "weak" else None))
    seen_tag_day = set()
    for c in await ctx.catalysts():
        name = NEWS_TAGS.get(c["tag"])
        if not name or (c["d"], c["tag"]) in seen_tag_day:
            continue
        seen_tag_day.add((c["d"], c["tag"]))
        size = f" {cr(c['value_cr'])}" if c["value_cr"] else ""
        evs.append(Ev(c["d"], "news", name[0], f"{name}{size}: {c['title'][:70]}"))
    for t in await ctx.insider():
        if not t["promoter"] and (t["value_cr"] or 0) < 0.5:
            continue
        who = "Promoter" if t["promoter"] else "Insider"
        evs.append(Ev(t["d"], "money", "I", f"{who} {'bought' if t['buy'] else 'sold'} {cr(t['value_cr'])}", "up" if t["buy"] else "down"))
    for dl in await ctx.deals():
        evs.append(Ev(dl["d"], "money", "D", f"Block/bulk {'buy' if dl['buy'] else 'sell'} {cr(dl['value_cr'])} ({(dl['who'] or '')[:40]})", "up" if dl["buy"] else "down"))
    last_high = None
    for d, kind, value in await ctx.stock_events():
        if kind == "high_52w":
            if last_high and (d - last_high).days < 30:
                last_high = d
                continue
            last_high = d
            evs.append(Ev(d, "price", "H", "New 52-week high", "up"))
        elif kind == "burst_up":
            evs.append(Ev(d, "price", "▲", f"Burst up {pct(value)}", "up"))
        elif kind == "burst_dn":
            evs.append(Ev(d, "price", "▼", f"Burst down {pct(value)}", "down"))
        elif kind == "gap_up":
            evs.append(Ev(d, "price", "G", f"Gap up {pct(value)}", "up"))
    return evs


@register(INFO)
async def build(ctx):
    px = await ctx.prices()
    if not px:
        return None
    start = px[max(0, len(px) - 750)].d
    nodes = [n for n in build_nodes(await collect(ctx)) if n.d >= start]
    if not nodes:
        return None
    nodes[0].joined = False
    days = [p.d for p in px]
    points, markers = [], []
    for n in nodes:
        points.append({"time": ts(n.d), "value": ROWS[n.row], "joined": n.joined})
        lead = max(n.events, key=lambda e: ROWS[e.row])
        tone = lead.tone or ROW_TONE[lead.row]
        markers.append(
            {
                "time": ts(n.d),
                "position": "inBar",
                "shape": "circle",
                "color": tone if lead.tone else ROW_TONE[lead.row],
                "text": "".join(dict.fromkeys(e.short for e in n.events))[:4],
                "detail": [e.text for e in n.events],
            }
        )

    def outcome(chain: list[Node]) -> float | None:
        i = bisect_left(days, chain[0].d)
        j = bisect_left(days, chain[-1].d + timedelta(days=28))
        if i < 1 or j >= len(days):
            return None
        return (px[j].close / px[i - 1].close - 1) * 100

    rows = []
    for chain in reversed(threads(nodes)):
        kinds = {e.row for n in chain for e in n.events}
        if len(chain) < 2 or len(kinds) < 2:
            continue
        text = " → ".join(n.events[0].text.split(":")[0] for n in chain[:6]) + (" …" if len(chain) > 6 else "")
        o = outcome(chain)
        rows.append({"cells": [chain[0].d.strftime("%d %b %y"), text, pct(o)], "time": ts(chain[0].d), "tone": "up" if (o or 0) > 0 else "down" if o is not None else None})
        if len(rows) >= 10:
            break
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "pane",
        "series": [{"key": "story", "label": "Story", "color": "muted", "kind": "thread", "format": "none", "points": points}],
        "markers": markers,
        "guides": [],
        "summary": {
            "headline": f"{len(rows)} recent stories (threads with two or more kinds of event)" if rows else "No joined stories yet",
            "items": [
                {"label": "Rows", "value": "Results · News · Money · Price (top to bottom)"},
            ],
            "table": {"columns": ["Started", "Story", "Price by 4 weeks after"], "rows": rows},
        },
    }
