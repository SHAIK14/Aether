"""F&O positioning: what futures open interest says about each day's move.

  price up,   OI up   → long buildup     (new buyers)
  price down, OI up   → short buildup    (new sellers)
  price up,   OI down → short covering   (sellers leaving)
  price down, OI down → long unwinding   (buyers leaving)

Plus put/call ratio of open interest, max pain for the nearest expiry, rollover and
ban status. F&O stocks only."""

from __future__ import annotations

from app.application.services.insight.base import LayerInfo, pct, register, ts

INFO = LayerInfo(
    id="fno",
    name="F&O buildup",
    group="Derivatives",
    description="Long/short buildup and covering from futures OI, put/call ratio, max pain (F&O stocks).",
)

CLASSES = {
    (1, 1): ("Long buildup", "up"),
    (-1, 1): ("Short buildup", "down"),
    (1, -1): ("Short covering", "upSoft"),
    (-1, -1): ("Long unwinding", "downSoft"),
}


def classify(price_chg: float, oi_chg: float) -> tuple[str, str] | None:
    if price_chg == 0 or oi_chg == 0:
        return None
    return CLASSES[(1 if price_chg > 0 else -1, 1 if oi_chg > 0 else -1)]


@register(INFO)
async def build(ctx):
    rows = await ctx.fno()
    if not rows:
        return {"id": INFO.id, "title": INFO.name, "placement": "overlay", "note": "Not an F&O stock (or no derivatives data yet)."}
    rets = await ctx.returns()
    bars, pcr_pts, table = [], [], []
    counts: dict[str, int] = {}
    for r in rows:
        d = r["trade_date"]
        oi_chg = float(r["futures_oi_chg"] or 0)
        prev_oi = float(r["futures_oi"] or 0) - oi_chg
        oi_pct = oi_chg / prev_oi * 100 if prev_oi > 0 else 0.0
        ch = rets.get(d)
        c = classify(ch or 0, oi_chg)
        if c:
            bars.append({"time": ts(d), "value": round(oi_pct, 2), "color": c[1]})
        if r["call_oi"]:
            pcr_pts.append({"time": ts(d), "value": round(float(r["put_oi"] or 0) / float(r["call_oi"]), 2)})
    for r in rows[-10:]:
        d = r["trade_date"]
        oi_chg = float(r["futures_oi_chg"] or 0)
        c = classify(rets.get(d) or 0, oi_chg)
        if c:
            counts[c[0]] = counts.get(c[0], 0) + 1
    for r in reversed(rows[-15:]):
        d = r["trade_date"]
        oi_chg = float(r["futures_oi_chg"] or 0)
        prev_oi = float(r["futures_oi"] or 0) - oi_chg
        c = classify(rets.get(d) or 0, oi_chg)
        table.append(
            {
                "cells": [d.strftime("%d %b"), pct(rets.get(d)), pct(oi_chg / prev_oi * 100 if prev_oi > 0 else None), c[0] if c else "—"],
                "time": ts(d),
                "tone": c[1] if c else None,
            }
        )
    last = rows[-1]
    pcr = float(last["put_oi"] or 0) / float(last["call_oi"]) if last["call_oi"] else None
    levels = []
    if last["max_pain_strike"]:
        levels.append({"group": "maxpain", "from": ts(rows[max(0, len(rows) - 15)]["trade_date"]), "to": ts(last["trade_date"]), "price": float(last["max_pain_strike"]), "color": "#a855f7", "style": "dashed", "label": "Max pain"})
    lead = max(counts, key=counts.get) if counts else None
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "pane",
        "series": [
            {"key": "oi", "label": "Fut OI", "color": "muted", "kind": "histogram", "format": "pct", "points": bars},
            {"key": "pcr", "label": "PCR", "color": "#a855f7", "kind": "line", "hidden": True, "format": "num", "points": pcr_pts},
        ],
        "levels": levels,
        "guides": [0],
        "summary": {
            "headline": (f"Last 10 sessions mostly {lead.lower()} ({counts[lead]} days)" if lead else "No clear positioning") + (" · IN BAN" if last["in_ban"] else ""),
            "items": [
                {"label": "Put/call ratio (OI)", "value": "—" if pcr is None else f"{pcr:.2f}"},
                {"label": "Max pain (nearest expiry)", "value": "—" if not last["max_pain_strike"] else f"{float(last['max_pain_strike']):,.2f}"},
                {"label": "Rollover", "value": "—" if last["rollover_pct"] is None else f"{float(last['rollover_pct']):.1f}%"},
            ],
            "table": {"columns": ["Day", "Price", "Fut OI", "Reading"], "rows": table},
            "footnote": "Bar height = futures OI change %. Green = long buildup, red = short buildup, light = covering / unwinding.",
        },
    }
