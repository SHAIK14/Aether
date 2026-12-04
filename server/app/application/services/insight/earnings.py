"""Earnings ribbon: one coloured block per quarter, from the day its results came out
until the next results. Green = growing, dark green = growth speeding up, amber =
mixed, red = shrinking or a loss."""

from __future__ import annotations

from app.application.services.insight.base import LayerInfo, cr, pct, register, ts

INFO = LayerInfo(
    id="earnings",
    name="Earnings ribbon",
    group="Techno-funda",
    description="A strip under the chart: each quarter's growth, from the day its results came out.",
)

GRADE_TONE = {"strong": "up", "good": "upSoft", "mixed": "warn", "weak": "down", "unknown": "muted"}
GRADE_SHORT = {"strong": "Strong", "good": "Growing", "mixed": "Mixed", "weak": "Weak", "unknown": "No YoY yet"}
GRADE_TEXT = {
    "strong": "Strong: profit +20% or more and speeding up",
    "good": "Growing",
    "mixed": "Mixed: one of sales or profit fell",
    "weak": "Shrinking or a loss",
    "unknown": "Not enough history to compare",
}


def quarter_detail(q) -> list[str]:
    lines = [
        f"Sales {cr(q.sales)} · {pct(q.sales_yoy)} YoY",
        f"Profit {cr(q.pat)} · {pct(q.pat_yoy)} YoY",
    ]
    if q.accelerating is not None:
        lines.append("Profit growth speeding up" if q.accelerating else "Profit growth slowing")
    when = q.announced.strftime("%d %b %Y") if q.announced else "?"
    lines.append(f"Public from {when}" + (" (by the filing deadline; exact day unknown)" if q.estimated else ""))
    return lines


@register(INFO)
async def build(ctx):
    qs = [q for q in await ctx.quarters() if q.announced]
    px = await ctx.prices()
    if not qs or not px:
        return None
    first_day, last_day = px[0].d, px[-1].d
    segments = []
    rows = []
    for i, q in enumerate(qs):
        end = qs[i + 1].announced if i + 1 < len(qs) else last_day
        if end < first_day or q.announced > last_day:
            continue
        segments.append(
            {
                "from": ts(max(q.announced, first_day)),
                "to": ts(end),
                "color": GRADE_TONE[q.grade],
                "label": q.label,
                "detail": [GRADE_TEXT[q.grade], *quarter_detail(q)],
            }
        )
    for q in reversed(qs[-12:]):
        rows.append(
            {
                "cells": [q.label, q.announced.strftime("%d %b") + ("*" if q.estimated else ""), pct(q.sales_yoy, 0), pct(q.pat_yoy, 0), GRADE_SHORT[q.grade]],
                "time": ts(q.announced),
                "tone": GRADE_TONE[q.grade],
            }
        )
    last = qs[-1]
    streak = 0
    for q in reversed(qs):
        if q.grade in ("strong", "good"):
            streak += 1
        else:
            break
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "pane",
        "segments": segments,
        "summary": {
            "headline": f"Latest {last.label}: {GRADE_TEXT[last.grade].split(':')[0].lower()}"
            + (f" · {streak} growing quarters in a row" if streak >= 2 else ""),
            "items": [
                {"label": "Sales growth", "value": pct(last.sales_yoy), "tone": "up" if (last.sales_yoy or 0) > 0 else "down"},
                {"label": "Profit growth", "value": pct(last.pat_yoy), "tone": "up" if (last.pat_yoy or 0) > 0 else "down"},
                {"label": "Profit growth trend", "value": "—" if last.accelerating is None else ("Speeding up" if last.accelerating else "Slowing")},
            ],
            "table": {"columns": ["Quarter", "Out on", "Sales", "Profit", "Grade"], "rows": rows},
            "footnote": "* no filing found; placed on the legal deadline so the chart never shows numbers early.",
        },
    }
