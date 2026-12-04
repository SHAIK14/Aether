"""Ownership flow: promoter, FII and DII holding as steps, placed on the day each
shareholding pattern was published. Flags pledge going up and big institution moves."""

from __future__ import annotations

from app.application.services.insight.base import LayerInfo, register, ts

INFO = LayerInfo(
    id="ownership",
    name="Ownership flow",
    group="Techno-funda",
    description="Promoter, FII and DII holding each quarter, with pledge warnings.",
)

LINES = [("promoter", "Promoter", "accent"), ("fii", "FII", "#0ea5e9"), ("dii", "DII", "#a855f7"), ("pledge", "Pledged", "down")]
INST_MOVE_PP = 1.0


def _chg(a, b):
    return None if a is None or b is None else round(a - b, 2)


@register(INFO)
async def build(ctx):
    rows = await ctx.shareholding()
    if not rows:
        return None
    series = []
    for key, label, color in LINES:
        pts = [{"time": ts(r["public"]), "value": r[key]} for r in rows if r[key] is not None]
        if key == "pledge" and not any(p["value"] > 0 for p in pts):
            continue
        if pts:
            series.append({"key": key, "label": label, "color": color, "kind": "step", "format": "pct", "points": pts})

    markers = []
    for prev, cur in zip(rows, rows[1:]):
        pledge = _chg(cur["pledge"], prev["pledge"])
        inst = _chg((cur["fii"] or 0) + (cur["dii"] or 0), (prev["fii"] or 0) + (prev["dii"] or 0)) if cur["fii"] is not None and prev["fii"] is not None else None
        promoter = _chg(cur["promoter"], prev["promoter"])
        detail = []
        if pledge and pledge > 0:
            detail.append(f"Pledge up {pledge:+.2f} pts to {cur['pledge']:.2f}%")
        if inst is not None and abs(inst) >= INST_MOVE_PP:
            detail.append(f"FII + DII {inst:+.2f} pts")
        if promoter is not None and abs(promoter) >= 0.5:
            detail.append(f"Promoter {promoter:+.2f} pts")
        if not detail:
            continue
        bad = (pledge or 0) > 0 or (inst or 0) <= -INST_MOVE_PP or (promoter or 0) <= -0.5
        markers.append(
            {
                "time": ts(cur["public"]),
                "position": "below" if bad else "above",
                "shape": "circle",
                "color": "down" if bad else "up",
                "text": "Pledge↑" if (pledge or 0) > 0 else ("Inst+" if (inst or 0) > 0 else "Inst−" if inst else "Prom"),
                "detail": [f"Shareholding for {cur['period_end']:%b %Y}", *detail],
            }
        )

    last, prev = rows[-1], rows[-2] if len(rows) > 1 else None
    year_ago = next((r for r in reversed(rows) if (last["period_end"] - r["period_end"]).days >= 360), None)

    def item(key, label):
        v = last[key]
        if v is None:
            return None
        q = _chg(v, prev[key]) if prev else None
        y = _chg(v, year_ago[key]) if year_ago else None
        extra = " · ".join(x for x in [f"{q:+.2f} q/q" if q is not None else "", f"{y:+.2f} in a year" if y is not None else ""] if x)
        return {"label": label, "value": f"{v:.2f}%" + (f"  ({extra})" if extra else ""), "tone": "up" if (q or 0) > 0 and key != "pledge" else "down" if (q or 0) < 0 and key != "pledge" else None}

    items = [i for i in (item(k, lbl) for k, lbl, _ in LINES) if i]
    inst_q = _chg((last["fii"] or 0) + (last["dii"] or 0), (prev["fii"] or 0) + (prev["dii"] or 0)) if prev and last["fii"] is not None and prev["fii"] is not None else None
    headline = (
        "Institutions are adding" if (inst_q or 0) > 0.25 else "Institutions are trimming" if (inst_q or 0) < -0.25 else "Institutions roughly unchanged"
    ) if inst_q is not None else "Shareholding history"
    if (last["pledge"] or 0) > 0 and prev and (last["pledge"] or 0) > (prev["pledge"] or 0):
        headline += " · pledge rising"
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "pane",
        "series": series,
        "markers": markers,
        "summary": {"headline": headline, "items": items},
    }
