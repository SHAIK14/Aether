"""Valuation shading: tints the chart background when the P/E is cheap or expensive
against the stock's own past. Each day uses only the profit already published and
only the P/E history up to that day, so old shading never knew the future."""

from __future__ import annotations

import bisect
from statistics import median

from app.application.services.insight.base import LayerInfo, register, ts
from app.application.services.insight.context import known_at

INFO = LayerInfo(
    id="valuation",
    name="Valuation zones",
    group="Techno-funda",
    description="Background tint when P/E is in the cheapest or dearest fifth of its own history.",
)

MIN_HISTORY = 250  # sessions of P/E before calling anything cheap or dear
CHEAP, DEAR = 20.0, 80.0


def ttm_profit(quarters, when):
    """Sum of the last four published quarters (consecutive), as known on `when`."""
    known = [q for q in quarters if q.announced and q.announced <= when and q.pat is not None]
    if len(known) < 4:
        return None
    last4 = known[-4:]
    if (last4[-1].period_end - last4[0].period_end).days > 290:  # a gap: not a real trailing year
        return None
    return sum(q.pat for q in last4)


def pe_rank_series(days_pe: list[tuple]) -> list[tuple]:
    """(day, pe) → (day, pe, percentile vs all earlier P/E values, or None while history is short)."""
    seen: list[float] = []
    out = []
    for d, pe in days_pe:
        rank = None
        if len(seen) >= MIN_HISTORY:
            rank = bisect.bisect_left(seen, pe) / len(seen) * 100
        out.append((d, pe, rank))
        bisect.insort(seen, pe)
    return out


@register(INFO)
async def build(ctx):
    if not ctx.shares:
        return None
    qs = await ctx.quarters()
    px = await ctx.prices()
    if len(qs) < 4 or not px:
        return None
    days_pe = []
    q_idx = 0
    for p in px:
        while q_idx < len(qs) and qs[q_idx].announced and qs[q_idx].announced <= p.d:
            q_idx += 1
        ttm = ttm_profit(qs[:q_idx], p.d)
        if ttm and ttm > 0:
            mcap_cr = p.close * ctx.shares / 1e7
            days_pe.append((p.d, mcap_cr / ttm))
    if len(days_pe) < 30:
        return None
    ranked = pe_rank_series(days_pe)

    segments = []
    cur = None
    for d, pe, rank in ranked:
        zone = None if rank is None else "cheap" if rank <= CHEAP else "dear" if rank >= DEAR else None
        if cur and cur["zone"] == zone:
            cur["to"] = d
            continue
        if cur and cur["zone"]:
            segments.append(cur)
        cur = {"zone": zone, "from": d, "to": d}
    if cur and cur["zone"]:
        segments.append(cur)

    seg_out = [
        {
            "from": ts(s["from"]),
            "to": ts(s["to"]),
            "color": "upSoft" if s["zone"] == "cheap" else "downSoft",
            "label": "Cheap" if s["zone"] == "cheap" else "Expensive",
            "detail": [
                "P/E in the cheapest fifth of its own history" if s["zone"] == "cheap" else "P/E in the dearest fifth of its own history"
            ],
        }
        for s in segments
    ]
    series = [
        {"key": "pe", "label": "P/E", "color": "muted", "kind": "line", "hidden": True, "format": "num", "points": [{"time": ts(d), "value": round(pe, 1)} for d, pe, _ in ranked]},
        {"key": "rank", "label": "Cheaper than", "color": "muted", "kind": "line", "hidden": True, "format": "rank", "points": [{"time": ts(d), "value": round(100 - r, 0)} for d, _, r in ranked if r is not None]},
    ]
    d, pe, rank = ranked[-1]
    all_pe = [v for _, v, _ in ranked]
    verdict = "—" if rank is None else ("cheap" if rank <= CHEAP else "expensive" if rank >= DEAR else "fair")
    last_q = known_at(qs, d, lambda q: q.announced)
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "background",
        "segments": seg_out,
        "series": series,
        "summary": {
            "headline": f"P/E {pe:.1f}: {verdict} against its own history" if rank is not None else f"P/E {pe:.1f}",
            "items": [
                {"label": "P/E now", "value": f"{pe:.1f}"},
                {"label": "Cheaper than its past", "value": "—" if rank is None else f"{100 - rank:.0f}% of days"},
                {"label": "Median P/E", "value": f"{median(all_pe):.1f}"},
                {"label": "Range", "value": f"{min(all_pe):.1f} – {max(all_pe):.1f}"},
                {"label": "Profit used", "value": f"4 quarters to {last_q.label}" if last_q else "—"},
            ],
            "footnote": f"From {ranked[0][0]:%b %Y}. Market cap uses today's share count on split-adjusted prices.",
        },
    }
