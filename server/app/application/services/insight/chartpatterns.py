"""Chart patterns layer: bases (flat, cup, cup with handle, double bottom, VCP), their
pivot and buy range, breakouts with volume, failures, base count, and the RS line
"blue dot" (relative strength at a new high before price)."""

from __future__ import annotations

from app.application.services.insight.base import LayerInfo, pct, register, ts
from app.application.services.insight.patterns import BUY_RANGE, find_bases, stop_for
from app.application.services.signal_history import FLAGS

INFO = LayerInfo(
    id="patterns",
    name="Bases and buy points",
    group="Patterns",
    description="Flat base, cup, cup with handle, double bottom, VCP: pivot, buy range, stop, breakouts and base count.",
)

RS_INFO = LayerInfo(
    id="rsdots",
    name="RS line blue dots",
    group="Patterns",
    description="Relative strength line at a new high before the price: a leader showing its hand early.",
)

STATUS_TEXT = {
    "forming": "Forming: not broken out yet",
    "breakout": "Broke out: still in the buy range",
    "extended": "Extended: more than 5% past the pivot",
    "failed": "Failed: fell back under the pivot",
    "done": "Done",
}


@register(INFO)
async def build(ctx):
    days = await ctx.ohlcv()
    if len(days) < 60:
        return None
    bases = find_bases(days)
    if not bases:
        return {"id": INFO.id, "title": INFO.name, "placement": "overlay", "note": "No base found: no 20%+ advance followed by a consolidation."}
    last_day = days[-1].d
    levels, markers = [], []
    for b in bases[-12:]:
        start, end = days[b.start].d, days[min(b.end + 1, len(days) - 1)].d
        right = days[b.breakout].d if b.breakout is not None else last_day
        levels.append({"group": "pivot", "from": ts(days[b.formed if b.formed < len(days) else b.start].d), "to": ts(right), "price": round(b.pivot, 2), "color": "accent", "style": "dashed"})
        levels.append({"group": "low", "from": ts(start), "to": ts(end), "price": round(b.low, 2), "color": "muted", "style": "dotted"})
        if b.status in ("forming", "breakout"):
            levels.append({"group": "buy", "from": ts(days[b.formed if b.formed < len(days) else b.start].d), "to": ts(last_day), "price": round(b.pivot * (1 + BUY_RANGE), 2), "color": "upSoft", "style": "dotted"})
            levels.append({"group": "stop", "from": ts(days[b.formed if b.formed < len(days) else b.start].d), "to": ts(last_day), "price": stop_for(b, days), "color": "downSoft", "style": "dotted"})
        detail = [
            f"{b.name} · base {b.number} · {b.weeks:g} weeks · {b.depth_pct:g}% deep",
            f"Pivot {b.pivot:,.2f}" + (f" · contractions {' → '.join(f'{c:g}%' for c in b.contractions[-4:])}" if b.kind == "vcp" else ""),
            STATUS_TEXT[b.status],
        ]
        markers.append({"time": ts(start), "position": "above", "shape": "circle", "color": "accent", "text": f"{b.name} {b.number}", "detail": detail})
        if b.breakout is not None:
            bo = days[b.breakout]
            vol = f" on {b.breakout_volume_x:g}× volume" if b.breakout_volume_x else ""
            markers.append(
                {
                    "time": ts(bo.d),
                    "position": "below",
                    "shape": "arrowUp",
                    "color": "down" if b.status == "failed" else "up",
                    "text": "BO" if b.status != "failed" else "BO ✗",
                    "detail": [
                        f"Breakout above {b.pivot:,.2f}{vol}",
                        f"20 sessions later {pct(b.gain_20)} · 60 later {pct(b.gain_60)}",
                        STATUS_TEXT[b.status],
                    ],
                }
            )
    cur = bases[-1]
    close = days[-1].close
    dist = (close / cur.pivot - 1) * 100
    past = [b for b in bases if b.gain_60 is not None]
    wins = sum(1 for b in past if b.gain_60 > 0)
    rows = [
        {
            "cells": [days[b.start].d.strftime("%b %y"), b.name, str(b.number), f"{b.depth_pct:g}%", f"{b.weeks:g}w", STATUS_TEXT[b.status].split(":")[0], pct(b.gain_60)],
            "time": ts(days[b.breakout].d if b.breakout is not None else days[b.start].d),
            "tone": "up" if (b.gain_60 or 0) > 0 else "down" if b.gain_60 is not None else None,
        }
        for b in reversed(bases[-12:])
    ]
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "overlay",
        "levels": levels,
        "markers": markers,
        "summary": {
            "headline": f"{cur.name} (base {cur.number}): {STATUS_TEXT[cur.status].lower()}",
            "items": [
                {"label": "Pivot (buy point)", "value": f"{cur.pivot:,.2f}"},
                {"label": "Buy range", "value": f"{cur.pivot:,.2f} – {cur.pivot * (1 + BUY_RANGE):,.2f}"},
                {"label": "Price vs pivot", "value": pct(dist), "tone": "up" if dist > 0 else "down"},
                {"label": "Stop idea", "value": f"{stop_for(cur, days):,.2f}"},
                {"label": "Depth · length", "value": f"{cur.depth_pct:g}% · {cur.weeks:g} weeks"},
                {"label": "Base count", "value": f"{cur.number}" + (" (late stage: more risk)" if cur.number >= 3 else "")},
                {"label": "Past breakouts here", "value": f"{wins} of {len(past)} up 60 sessions later" if past else "—"},
            ],
            "table": {"columns": ["Started", "Pattern", "#", "Depth", "Length", "Result", "60 days"], "rows": rows},
            "footnote": "Bases need a 20%+ advance first. Pivot = the high to beat; buy range = up to 5% above it; failed = closed 8% under the pivot within 40 sessions.",
        },
    }


@register(RS_INFO)
async def build_rs(ctx):
    flags = await ctx.signals()
    if not flags:
        return None
    days = sorted(flags)
    markers = []
    last = None
    for d in days:
        f = flags[d]
        if not f & FLAGS["rs_line_leads"]:
            continue
        if last and (d - last).days < 10:
            continue
        last = d
        markers.append(
            {
                "time": ts(d),
                "position": "above",
                "shape": "circle",
                "color": "#2563eb",
                "text": "",
                "detail": ["RS line blue dot", "Relative strength vs Nifty 500 at a new high while price is still below its high"],
            }
        )
    recent = [m for m in markers if m["time"] >= ts(days[-1]) - 30 * 86400]
    return {
        "id": RS_INFO.id,
        "title": RS_INFO.name,
        "placement": "overlay",
        "markers": markers,
        "summary": {
            "headline": f"{len(recent)} blue dot{'s' if len(recent) != 1 else ''} in the last 30 days" if markers else "No blue dots yet",
            "items": [{"label": "All blue dots", "value": str(len(markers))}],
            "footnote": "RS line = price ÷ Nifty 500 (from July 2023).",
        },
    }
