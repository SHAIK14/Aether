"""Cash check: does reported profit turn into cash? Operating cash flow against net
profit each year, flagged on the day the year's results came out when cash lags."""

from __future__ import annotations

from app.application.services.insight.base import LayerInfo, cr, register, ts

INFO = LayerInfo(
    id="cash",
    name="Cash check",
    group="Techno-funda",
    description="Flags years where profit grew but operating cash didn't follow.",
)

WEAK = 0.7  # cash flow under 70% of profit


@register(INFO)
async def build(ctx):
    years = [y for y in await ctx.annuals() if y["pat"] is not None and y["cfo"] is not None]
    if not years:
        return None
    qs = await ctx.quarters()
    q_by_end = {q.period_end: q for q in qs}
    px = await ctx.prices()
    first = px[0].d if px else None
    markers, rows = [], []
    for y in years:
        ratio = y["cfo"] / y["pat"] if y["pat"] > 0 else None
        q = q_by_end.get(y["period_end"])
        day = q.announced if q and q.announced else None
        fy = f"FY{(y['period_end'].year if y['period_end'].month <= 3 else y['period_end'].year + 1) % 100:02d}"
        verdict = "Loss year" if y["pat"] <= 0 else "Cash lags profit" if ratio < WEAK else "Cash backs profit"
        rows.append({"cells": [fy, cr(y["pat"]), cr(y["cfo"]), "—" if ratio is None else f"{ratio:.2f}×", verdict], "time": ts(day) if day else None, "tone": "down" if verdict != "Cash backs profit" else "up"})
        if ratio is not None and ratio < WEAK and day and first and day >= first:
            markers.append(
                {
                    "time": ts(day),
                    "position": "below",
                    "shape": "square",
                    "color": "warn",
                    "text": "Cash",
                    "detail": [f"{fy}: operating cash {cr(y['cfo'])} vs profit {cr(y['pat'])}", f"Only {ratio:.0%} of profit came in as cash"],
                }
            )
    total_cfo = sum(y["cfo"] for y in years[-3:])
    total_pat = sum(y["pat"] for y in years[-3:])
    ratio3 = total_cfo / total_pat if total_pat > 0 else None
    if ratio3 is None:
        headline = "No profit to compare cash against"
    else:
        word = "Profit is backed by cash" if ratio3 >= 0.9 else "Cash trails profit" if ratio3 < WEAK else "Cash mostly follows profit"
        headline = f"{word} ({len(years[-3:])}-year cash / profit {ratio3:.2f}×)"
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "overlay",
        "markers": markers,
        "summary": {
            "headline": headline,
            "items": [],
            "table": {"columns": ["Year", "Profit", "Operating cash", "Cash / profit", ""], "rows": list(reversed(rows))},
        },
    }
