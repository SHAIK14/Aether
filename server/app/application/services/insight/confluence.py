"""Confluence: a marker only when the chart and the business agree on the same day.

  chart     -- a pocket pivot or a volume burst, in an uptrend (above the 50 and 200 DMA)
  earnings  -- the last published quarter grew, with profit growth speeding up
  holders   -- (when known) institutions not selling and pledge not rising

Every input is what was public on that day. The summary shows what happened
next, so the marker earns trust from its own record."""

from __future__ import annotations

from statistics import mean

from app.application.services.insight.base import LayerInfo, pct, register, ts
from app.application.services.insight.context import known_at
from app.application.services.signal_history import FLAGS

INFO = LayerInfo(
    id="confluence",
    name="Techno-funda confluence",
    group="Techno-funda",
    description="A marker when a breakout-type signal lands while earnings are speeding up and institutions aren't selling.",
)

SPACING = 10  # sessions between markers
TRIGGERS = FLAGS["pocket_pivot"] | FLAGS["burst"]
TREND = FLAGS["above50"] | FLAGS["above200"]


def holders_ok(shp, when):
    """True / False / None (no data) for 'institutions not selling, pledge not rising'."""
    known = [r for r in shp if r["public"] <= when]
    if len(known) < 2:
        return None
    cur, prev = known[-1], known[-2]
    if cur["fii"] is None or prev["fii"] is None:
        return None
    inst = (cur["fii"] + (cur["dii"] or 0)) - (prev["fii"] + (prev["dii"] or 0))
    pledge_up = (cur["pledge"] or 0) > (prev["pledge"] or 0) + 0.01
    return inst >= -0.25 and not pledge_up


@register(INFO)
async def build(ctx):
    flags = await ctx.signals()
    qs = await ctx.quarters()
    px = await ctx.prices()
    shp = await ctx.shareholding()
    if not flags or not qs or not px:
        return None
    index = {p.d: i for i, p in enumerate(px)}
    markers, hits = [], []
    last_i = -10_000
    for p in px:
        f = flags.get(p.d)
        if f is None or not (f & TRIGGERS) or (f & TREND) != TREND:
            continue
        q = known_at(qs, p.d, lambda x: x.announced)
        if not q or q.grade not in ("strong", "good") or not q.accelerating:
            continue
        h = holders_ok(shp, p.d)
        if h is False:
            continue
        i = index[p.d]
        if i - last_i < SPACING:
            continue
        last_i = i
        fwd = (px[i + 20].close / p.close - 1) * 100 if i + 20 < len(px) else None
        hits.append((p.d, q, h, fwd))
        signal = "Pocket pivot" if f & FLAGS["pocket_pivot"] else "Volume burst"
        markers.append(
            {
                "time": ts(p.d),
                "position": "below",
                "shape": "arrowUp",
                "color": "accent",
                "text": "TF",
                "detail": [
                    "Techno-funda confluence",
                    f"Chart ✓ {signal}, above 50 and 200 DMA",
                    f"Earnings ✓ {q.label}: profit {pct(q.pat_yoy, 0)} YoY, speeding up",
                    "Holders ✓ institutions not selling, pledge flat" if h else "Holders · no shareholding data",
                    f"20 sessions later: {pct(fwd)}" if fwd is not None else "Too recent to judge",
                ],
            }
        )
    done = [h[3] for h in hits if h[3] is not None]
    rows = [
        {"cells": [d.strftime("%d %b %y"), q.label, pct(q.pat_yoy, 0), "✓" if h else "·", pct(f)], "time": ts(d), "tone": "up" if (f or 0) > 0 else "down" if f is not None else None}
        for d, q, h, f in reversed(hits[-15:])
    ]
    wins = sum(1 for v in done if v > 0)
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "overlay",
        "markers": markers,
        "summary": {
            "headline": (f"{len(hits)} confluence days · rose 20 sessions later {wins} of {len(done)}" if done else f"{len(hits)} confluence days")
            if hits
            else "No confluence yet: chart and earnings haven't agreed",
            "items": [
                {"label": "Average 20 sessions later", "value": pct(mean(done)) if done else "—", "tone": "up" if done and mean(done) > 0 else "down" if done else None},
                {"label": "Best / worst", "value": f"{pct(max(done))} / {pct(min(done))}" if done else "—"},
            ],
            "table": {"columns": ["Day", "Quarter", "Profit", "Holders", "20 days"], "rows": rows},
            "footnote": "This stock only. A small sample is a hint, not proof.",
        },
    }
