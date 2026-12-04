"""Why it moved: each day's % change split into market, sector and the stock's own part.

    move = market part + sector part + own part
    market part = beta_m × Nifty move
    sector part = beta_s × (industry move − Nifty move)   industry = equal-weight peers, excluding this stock
    own part    = what's left

The betas come from a least-squares fit over the window shown. A bar is coloured
by its biggest part, so a run of orange bars means the stock is moving on its own story."""

from __future__ import annotations

from datetime import timedelta

from app.application.services.insight.base import LayerInfo, pct, register, ts

INFO = LayerInfo(
    id="moves",
    name="Why it moved",
    group="Connect the dots",
    description="Splits every day's move into market, sector and the stock's own part.",
)

WINDOW = 750  # sessions (~3 years)
MIN_PEERS = 3
TONES = {"market": "market", "sector": "sector", "own": "own"}
NAMES = {"market": "Market", "sector": "Sector", "own": "Own"}


def fit_betas(rows: list[tuple[float, float, float]]) -> tuple[float, float]:
    """Least squares r ≈ a + bm·m + bs·x (x = sector − market); betas clamped to [0, 2.5]."""
    n = len(rows)
    if n < 30:
        return 1.0, 1.0
    mr = sum(r for r, _, _ in rows) / n
    mm = sum(m for _, m, _ in rows) / n
    mx = sum(x for _, _, x in rows) / n
    smm = sum((m - mm) ** 2 for _, m, _ in rows)
    sxx = sum((x - mx) ** 2 for _, _, x in rows)
    smx = sum((m - mm) * (x - mx) for _, m, x in rows)
    srm = sum((r - mr) * (m - mm) for r, m, _ in rows)
    srx = sum((r - mr) * (x - mx) for r, _, x in rows)
    det = smm * sxx - smx * smx
    if abs(det) < 1e-9:
        return (srm / smm if smm else 1.0), 0.0
    bm = (srm * sxx - srx * smx) / det
    bs = (srx * smm - srm * smx) / det
    clamp = lambda v: max(0.0, min(2.5, v))  # noqa: E731
    return clamp(bm), clamp(bs)


def split(r: float, m: float, s: float | None, bm: float, bs: float) -> dict[str, float]:
    market = bm * m
    sector = bs * (s - m) if s is not None else 0.0
    return {"market": market, "sector": sector, "own": r - market - sector}


def dominant(parts: dict[str, float]) -> str:
    return max(parts, key=lambda k: abs(parts[k]))


@register(INFO)
async def build(ctx):
    rets = await ctx.returns()
    market = await ctx.market_returns()
    days = sorted(d for d in rets if d in market)[-WINDOW:]
    if len(days) < 60:
        return None
    peers = await ctx.member_returns(days[0] - timedelta(days=7))
    peers.pop(ctx.symbol, None)
    sector: dict = {}
    for d in days:
        vals = [p[d] for p in peers.values() if d in p]
        if len(vals) >= MIN_PEERS:
            sector[d] = sum(vals) / len(vals)
    rows = [(rets[d], market[d], sector.get(d, market[d]) - market[d]) for d in days if abs(rets[d]) <= 25]
    bm, bs = fit_betas(rows)

    bars, parts_by_key = [], {"market": [], "sector": [], "own": []}
    totals = {"market": 0.0, "sector": 0.0, "own": 0.0}
    split_days = []
    for d in days:
        r = rets[d]
        if abs(r) > 25:
            continue
        parts = split(r, market[d], sector.get(d), bm, bs)
        split_days.append((d, r, parts))
        bars.append({"time": ts(d), "value": round(r, 2), "color": TONES[dominant(parts)]})
        for k, v in parts.items():
            parts_by_key[k].append({"time": ts(d), "value": round(v, 2)})
    for _, _, parts in split_days[-250:]:
        for k, v in parts.items():
            totals[k] += v * v
    total = sum(totals.values()) or 1
    share = {k: v / total * 100 for k, v in totals.items()}

    # The biggest own-story days lately, with what was filed that day: the dots, connected.
    cats = await ctx.catalysts()
    by_day: dict = {}
    for c in cats:
        by_day.setdefault(c["d"], []).append(c["title"])
    qs = await ctx.quarters()
    results_days = {q.announced for q in qs if q.announced and not q.estimated}
    recent = sorted(split_days[-120:], key=lambda x: -abs(x[2]["own"]))[:8]
    table = []
    for d, r, parts in sorted(recent, key=lambda x: x[0], reverse=True):
        why = []
        for k in (d, d - timedelta(days=1)):
            if k in results_days:
                why.append("Results")
            why.extend(by_day.get(k, [])[:1])
        table.append(
            {
                "cells": [d.strftime("%d %b"), pct(r), pct(parts["market"]), pct(parts["sector"]), pct(parts["own"]), (why[0][:60] if why else "No filing that day")],
                "time": ts(d),
                "tone": "up" if r > 0 else "down",
            }
        )
    lead = max(share, key=share.get)
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "pane",
        "series": [
            {"key": "move", "label": "Move", "color": "muted", "kind": "histogram", "format": "pct", "points": bars},
            *[{"key": k, "label": NAMES[k], "color": TONES[k], "kind": "line", "hidden": True, "format": "pct", "points": parts_by_key[k]} for k in ("market", "sector", "own")],
        ],
        "summary": {
            "headline": f"Over the last year, {share[lead]:.0f}% of its swings were {'its own story' if lead == 'own' else 'the ' + NAMES[lead].lower()}",
            "items": [
                {"label": "Market", "value": f"{share['market']:.0f}% of swings · beta {bm:.2f}", "tone": "market"},
                {"label": f"Sector ({ctx.industry or 'none'})", "value": f"{share['sector']:.0f}% · beta {bs:.2f}", "tone": "sector"},
                {"label": "Own story", "value": f"{share['own']:.0f}%", "tone": "own"},
            ],
            "table": {"columns": ["Day", "Move", "Market", "Sector", "Own", "Filed that day"], "rows": table},
            "footnote": "Bar colour = the biggest part that day. Sector = equal-weight peers in the same industry, without this stock.",
        },
    }
