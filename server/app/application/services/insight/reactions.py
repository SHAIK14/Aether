"""Results reaction memory: how the price moved after each results day, and the
habit across quarters ("rises after good results 6 times out of 8")."""

from __future__ import annotations

from statistics import mean

from app.application.services.insight.base import LayerInfo, pct, register, ts
from app.application.services.insight.context import reaction_index

INFO = LayerInfo(
    id="reactions",
    name="Results reaction",
    group="Techno-funda",
    description="On each results day: the gap, the day's move and the drift over the next 5 and 20 sessions.",
)


def reaction(px, i: int) -> dict[str, float | None]:
    base = px[i - 1].close

    def at(k: int) -> float | None:
        j = i + k - 1
        return (px[j].close / base - 1) * 100 if j < len(px) else None

    return {"gap": (px[i].open / base - 1) * 100, "day": at(1), "d5": at(5), "d20": at(20)}


@register(INFO)
async def build(ctx):
    qs = [q for q in await ctx.quarters() if q.announced and not q.estimated]
    px = await ctx.prices()
    if not qs or len(px) < 30:
        return None
    days = [p.d for p in px]
    markers, rows, done = [], [], []
    for q in qs:
        i = reaction_index(days, q.announced, q.announced_at)
        if i is None:
            continue
        r = reaction(px, i)
        done.append((q, r))
        up = (r["day"] or 0) >= 0
        markers.append(
            {
                "time": ts(px[i].d),
                "position": "above" if up else "below",
                "shape": "arrowUp" if up else "arrowDown",
                "color": "up" if up else "down",
                "text": f"{q.label.split()[0]} {r['day']:+.1f}%",
                "detail": [
                    f"{q.label} results reaction",
                    f"Gap {pct(r['gap'])} · day {pct(r['day'])}",
                    f"After 5 sessions {pct(r['d5'])} · after 20 {pct(r['d20'])}",
                    f"Profit {pct(q.pat_yoy, 0)} YoY" + ("" if q.accelerating is None else (", speeding up" if q.accelerating else ", slowing")),
                ],
            }
        )
    if not done:
        return None
    for q, r in reversed(done[-12:]):
        rows.append({"cells": [q.label, pct(q.pat_yoy, 0), pct(r["gap"]), pct(r["day"]), pct(r["d5"]), pct(r["d20"])], "time": ts(q.announced), "tone": "up" if (r["d20"] or r["day"] or 0) >= 0 else "down"})

    days_moves = [r["day"] for _, r in done if r["day"] is not None]
    d20 = [r["d20"] for _, r in done if r["d20"] is not None]
    rises = sum(1 for v in days_moves if v > 0)
    good = [r["d20"] for q, r in done if q.grade in ("strong", "good") and r["d20"] is not None]
    bad = [r["d20"] for q, r in done if q.grade in ("mixed", "weak") and r["d20"] is not None]
    items = [
        {"label": "Rose on results day", "value": f"{rises} of {len(days_moves)}"},
        {"label": "Average results-day move", "value": pct(mean(days_moves)) if days_moves else "—"},
        {"label": "Average 20 sessions later", "value": pct(mean(d20)) if d20 else "—", "tone": "up" if d20 and mean(d20) > 0 else "down"},
    ]
    if good:
        items.append({"label": f"After growing quarters ({len(good)})", "value": pct(mean(good))})
    if bad:
        items.append({"label": f"After weak quarters ({len(bad)})", "value": pct(mean(bad))})
    habit = "usually rises" if rises * 2 > len(days_moves) else "usually falls" if rises * 2 < len(days_moves) else "is split"
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "overlay",
        "markers": markers,
        "summary": {
            "headline": f"On results day this stock {habit} ({rises} of {len(days_moves)})",
            "items": items,
            "table": {"columns": ["Quarter", "Profit", "Gap", "Day", "5 days", "20 days"], "rows": rows},
            "footnote": "Filed after 3:30 pm counts from the next session. Quarters without a dated filing are left out.",
        },
    }
