"""Leader or follower: the stock against its industry, and who moved first.

  * a line: the stock ÷ its industry (equal-weight peers without it), rebased to 100.
    Rising = beating its industry.
  * lead/lag: does the stock's move today show up in its industry tomorrow, or the
    other way round? (correlation one session apart, over the last year)
  * the latest industry move: when each peer joined it. Early names led; the ones
    still flat may be the next to follow."""

from __future__ import annotations

from datetime import timedelta

from app.application.services.insight.base import LayerInfo, pct, register, ts

INFO = LayerInfo(
    id="peers",
    name="Leader or follower",
    group="Connect the dots",
    description="The stock against its industry, whether it leads or follows, and who moved first in the latest sector move.",
)

SESSIONS = 250
MOVE_LOOKBACK = 60
MIN_MOVE = 4.0  # % rise in the industry index to count as a move


def corr(a: list[float], b: list[float]) -> float | None:
    n = len(a)
    if n < 30:
        return None
    ma, mb = sum(a) / n, sum(b) / n
    va = sum((x - ma) ** 2 for x in a)
    vb = sum((y - mb) ** 2 for y in b)
    if va <= 0 or vb <= 0:
        return None
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (va * vb) ** 0.5


def lead_lag(stock: list[float], industry: list[float]) -> tuple[float | None, float | None]:
    """(stock today → industry tomorrow, industry today → stock tomorrow)."""
    return corr(stock[:-1], industry[1:]), corr(industry[:-1], stock[1:])


def biggest_rise(levels: list[float]) -> tuple[int, int, float]:
    """(start, end, %) of the largest low-to-later-high rise."""
    best = (0, 0, 0.0)
    lo = 0
    for i, v in enumerate(levels):
        if v < levels[lo]:
            lo = i
        gain = (v / levels[lo] - 1) * 100
        if gain > best[2]:
            best = (lo, i, gain)
    return best


def joined_day(path: list[float]) -> int | None:
    """First index where a cumulative % path reached half its final gain (None if it didn't rise)."""
    final = path[-1]
    if final <= 0:
        return None
    return next(i for i, v in enumerate(path) if v >= final / 2)


@register(INFO)
async def build(ctx):
    rets = await ctx.returns()
    days = sorted(rets)[-SESSIONS:]
    if len(days) < 60 or not ctx.industry:
        return None
    peers = await ctx.member_returns(days[0] - timedelta(days=7))
    peers.pop(ctx.symbol, None)
    if len(peers) < 3:
        return None
    ind: dict = {}
    for d in days:
        vals = [p[d] for p in peers.values() if d in p]
        if len(vals) >= 3:
            ind[d] = sum(vals) / len(vals)
    days = [d for d in days if d in ind]
    s_ret = [rets[d] for d in days]
    i_ret = [ind[d] for d in days]

    # RS line vs industry, rebased to 100.
    s_lvl, i_lvl, rs = 1.0, 1.0, []
    i_levels = []
    for d, a, b in zip(days, s_ret, i_ret):
        s_lvl *= 1 + a / 100
        i_lvl *= 1 + b / 100
        i_levels.append(i_lvl)
        rs.append({"time": ts(d), "value": round(s_lvl / i_lvl * 100, 2)})

    leads, follows = lead_lag(s_ret, i_ret)
    if leads is None or follows is None:
        verdict = "Not enough history"
    elif leads - follows > 0.05:
        verdict = "Tends to lead its industry"
    elif follows - leads > 0.05:
        verdict = "Tends to follow its industry"
    else:
        verdict = "Moves with its industry"

    # Who moved first in the latest industry move.
    tail = i_levels[-MOVE_LOOKBACK:]
    off = len(i_levels) - len(tail)
    a, b, gain = biggest_rise(tail)
    table, markers = [], []
    move_text = "No industry move of 4% or more in the last 3 months"
    if gain >= MIN_MOVE and b > a:
        start_i, end_i = off + a, off + b
        window = days[start_i + 1 : end_i + 1]
        move_text = f"Industry rose {gain:.1f}% from {days[start_i]:%d %b} to {days[end_i]:%d %b}"
        ranked = []
        for sym, r in [(ctx.symbol, rets), *peers.items()]:
            path, lvl = [], 1.0
            for d in window:
                lvl *= 1 + r.get(d, 0) / 100
                path.append((lvl - 1) * 100)
            j = joined_day(path) if path else None
            ranked.append((j if j is not None else 10_000, -(path[-1] if path else 0), sym, path[-1] if path else 0, j))
        ranked.sort()
        for pos, (_, _, sym, g, j) in enumerate(ranked[:15], 1):
            table.append(
                {
                    "cells": [str(pos), sym + (" ◀" if sym == ctx.symbol else ""), window[j].strftime("%d %b") if j is not None else "not yet", pct(g)],
                    "symbol": sym,
                    "time": ts(window[j]) if j is not None else None,
                    "tone": "accent" if sym == ctx.symbol else ("up" if g > 0 else "down"),
                }
            )
        me = next((i for i, r in enumerate(ranked, 1) if r[2] == ctx.symbol), None)
        if me:
            move_text += f" · this stock joined #{me} of {len(ranked)}"
        markers.append({"time": ts(days[start_i]), "position": "below", "shape": "arrowUp", "color": "sector", "text": "Sector move", "detail": [move_text]})

    rel_3m = (rs[-1]["value"] / rs[max(0, len(rs) - 63)]["value"] - 1) * 100
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "pane",
        "series": [{"key": "rs", "label": f"vs {ctx.industry}", "color": "sector", "kind": "line", "format": "num", "points": rs}],
        "markers": markers,
        "guides": [100],
        "summary": {
            "headline": verdict,
            "items": [
                {"label": "Industry", "value": f"{ctx.industry} ({len(peers)} peers)"},
                {"label": "Against industry, 3 months", "value": pct(rel_3m), "tone": "up" if rel_3m > 0 else "down"},
                {"label": "Its move → industry next day", "value": "—" if leads is None else f"{leads:.2f}"},
                {"label": "Industry move → it next day", "value": "—" if follows is None else f"{follows:.2f}"},
                {"label": "Latest sector move", "value": move_text},
            ],
            "table": {"columns": ["#", "Stock", "Joined", "Gain"], "rows": table},
            "footnote": "Joined = the day a stock had made half of its gain in the move. Click a name to open it.",
        },
    }
