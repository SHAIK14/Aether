"""Options for a swing trader: what the options market expects (end of day).

- ATM implied volatility over time, with IV rank (cheap or expensive vs the past year)
- the expected move: ±1 standard deviation to expiry and for one week, from ATM IV
- call wall / put wall (largest open interest) and the strike with the most gamma,
  drawn as levels that often act like resistance and support near expiry
- did price stay inside yesterday's 1-day implied range? (how often moves beat the
  options market's guess)

F&O stocks only. IV and Greeks are ours, from NSE closing prices."""

from __future__ import annotations

import math

from sqlalchemy import text

from app.application.services.insight.base import LayerInfo, register, ts

INFO = LayerInfo(
    id="options",
    name="Options: IV and expected move",
    group="Derivatives",
    description="ATM implied volatility and IV rank, expected-move band, call/put walls and gamma strike (F&O stocks).",
)

TRADING_DAYS = 252


@register(INFO)
async def build(ctx):
    rows = (
        await ctx.session.execute(
            text(
                """
                SELECT trade_date, spot, expiry, dte, atm_iv, straddle, call_wall, put_wall, gamma_strike, net_gex_cr, pcr
                FROM option_daily WHERE symbol = :s AND atm_iv IS NOT NULL ORDER BY trade_date
                """
            ),
            {"s": ctx.symbol},
        )
    ).all()
    if not rows:
        return {"id": INFO.id, "title": INFO.name, "placement": "overlay", "note": "No option data for this stock (not in F&O, or chains not loaded yet)."}
    iv_pts = [{"time": ts(r.trade_date), "value": round(r.atm_iv * 100, 2)} for r in rows]
    last = rows[-1]
    year = [r.atm_iv for r in rows[-TRADING_DAYS:]]
    lo, hi = min(year), max(year)
    rank = (last.atm_iv - lo) / (hi - lo) * 100 if hi > lo and len(year) >= 20 else None
    # 1-day implied range from the day before vs the actual close.
    by_date = {r.trade_date: r for r in rows}
    days = sorted(by_date)
    inside = total = 0
    upper, lower = [], []
    for a, b in zip(days, days[1:]):
        ra, rb = by_date[a], by_date[b]
        if not ra.spot or not rb.spot:
            continue
        band = float(ra.spot) * ra.atm_iv / math.sqrt(TRADING_DAYS)
        upper.append({"time": ts(b), "value": round(float(ra.spot) + band, 2)})
        lower.append({"time": ts(b), "value": round(float(ra.spot) - band, 2)})
        total += 1
        inside += abs(float(rb.spot) - float(ra.spot)) <= band
    spot = float(last.spot)
    to_exp = spot * last.atm_iv * math.sqrt(max(last.dte or 0, 0.5) / 365)
    week = spot * last.atm_iv * math.sqrt(7 / 365)
    start = ts(days[max(0, len(days) - 10)])
    end = ts(last.trade_date)
    exp_label = last.expiry.strftime("%d %b") if last.expiry else "expiry"
    levels = [
        {"group": "em1u", "from": start, "to": end, "price": round(spot + to_exp, 2), "color": "accent", "style": "dashed", "label": f"+1σ to {exp_label}"},
        {"group": "em1d", "from": start, "to": end, "price": round(spot - to_exp, 2), "color": "accent", "style": "dashed", "label": f"−1σ to {exp_label}"},
        {"group": "emwu", "from": start, "to": end, "price": round(spot + week, 2), "color": "muted", "style": "dotted", "label": "+1σ week"},
        {"group": "emwd", "from": start, "to": end, "price": round(spot - week, 2), "color": "muted", "style": "dotted", "label": "−1σ week"},
    ]
    if last.call_wall:
        levels.append({"group": "cw", "from": start, "to": end, "price": float(last.call_wall), "color": "down", "style": "solid", "label": "Call wall"})
    if last.put_wall:
        levels.append({"group": "pw", "from": start, "to": end, "price": float(last.put_wall), "color": "up", "style": "solid", "label": "Put wall"})
    if last.gamma_strike:
        levels.append({"group": "gs", "from": start, "to": end, "price": float(last.gamma_strike), "color": "warn", "style": "dotted", "label": "Gamma strike"})
    table = [
        {
            "cells": [r.trade_date.strftime("%d %b"), f"{r.atm_iv * 100:.1f}%", "—" if r.straddle is None else f"{float(r.straddle):,.1f}", "—" if r.pcr is None else f"{r.pcr:.2f}"],
            "time": ts(r.trade_date),
        }
        for r in reversed(rows[-12:])
    ]
    cheap = None if rank is None else "cheap" if rank < 25 else "expensive" if rank > 75 else "middle of its range"
    gex = last.net_gex_cr
    return {
        "id": INFO.id,
        "title": INFO.name,
        "placement": "pane",
        "series": [
            {"key": "iv", "label": "ATM IV", "color": "#a855f7", "kind": "line", "format": "num", "points": iv_pts},
            {"key": "up1d", "label": "1-day range high", "color": "muted", "kind": "step", "hidden": True, "format": "num", "points": upper},
            {"key": "dn1d", "label": "1-day range low", "color": "muted", "kind": "step", "hidden": True, "format": "num", "points": lower},
        ],
        "levels": levels,
        "summary": {
            "headline": f"Options expect ±{to_exp / spot * 100:.1f}% by {exp_label} (±{week / spot * 100:.1f}% in a week)"
            + (f" · IV {cheap}" if cheap else ""),
            "items": [
                {"label": "ATM IV", "value": f"{last.atm_iv * 100:.1f}%"},
                {"label": "IV rank (1 year)", "value": "—" if rank is None else f"{rank:.0f}", "tone": None if rank is None else "warn" if rank > 75 else "up" if rank < 25 else None},
                {"label": f"Expected move to {exp_label}", "value": f"₹{spot - to_exp:,.0f} – ₹{spot + to_exp:,.0f}"},
                {"label": "Call wall / put wall", "value": f"{float(last.call_wall or 0):,.0f} / {float(last.put_wall or 0):,.0f}"},
                {"label": "Dealer gamma", "value": "—" if gex is None else ("damping moves" if gex > 0 else "adding to moves"), "tone": None if gex is None else "up" if gex > 0 else "warn"},
                {"label": "Days inside the 1-day implied range", "value": "—" if not total else f"{inside / total * 100:.0f}% of {total}"},
            ],
            "table": {"columns": ["Day", "ATM IV", "Straddle", "PCR"], "rows": table},
            "footnote": "IV from closing option prices (Black-Scholes, 6.5% rate). 1σ ≈ 68% of outcomes if IV is right. Walls are the strikes with the most open interest; near expiry price often pins between them. IV rank needs about a year of data to mean much.",
        },
    }
