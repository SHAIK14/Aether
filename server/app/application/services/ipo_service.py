"""IPO catalogue: stocks listed on NSE in a window, with how each has done since listing
and where it is in its first base. Listing dates come from NSE's EQUITY_L.csv (synced
weekly into symbols.listed_on); lock-in expiries come from the news engine calendar.

Listing price = the open of the first trading session on or after the listing date.
States (from closes since listing):
  New high      closed at its highest close since listing today
  Basing        10+ sessions since that high, still within 25% of it (the first IPO base)
  Below listing closed below the listing price
  Pulled back   anything else (more than 25% off the high, or a fresh pullback)
IPO base breakout = a new post-listing high after 10+ sessions of basing.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import numpy as np
import pandas as pd
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

_LISTED = text(
    """
    SELECT s.id, s.symbol, s.name, s.listed_on, m.sector, m.industry, m.market_cap_cr::float8, dm.rs_rating
    FROM symbols s
    LEFT JOIN symbol_meta m ON m.symbol_id = s.id
    LEFT JOIN LATERAL (SELECT rs_rating FROM daily_metrics d WHERE d.symbol_id = s.id ORDER BY asof_date DESC LIMIT 1) dm ON TRUE
    WHERE s.is_active AND s.series = 'EQ' AND s.listed_on >= :since
    """
)
_PRICES = text(
    """
    SELECT p.symbol_id, p.trading_date, (p.open * p.adj_factor)::float8, (p.close * p.adj_factor)::float8,
           (p.close * p.volume)::float8 / 1e7 AS tv_cr, p.delivery_pct::float8
    FROM daily_prices p WHERE p.symbol_id = ANY(:ids) AND p.trading_date >= :since ORDER BY p.trading_date
    """
)
_LOCKINS = text("SELECT symbol_id, min(day), (array_agg(title ORDER BY day))[1] FROM ne_calendar WHERE kind = 'lockin_expiry' AND day >= current_date AND symbol_id = ANY(:ids) GROUP BY symbol_id")


def ipo_state(closes: list[float], listing_price: float) -> tuple[str, bool, int]:
    """(state, base breakout today, sessions since the post-listing high). Pure; unit-tested."""
    c = np.asarray(closes, dtype=float)
    hi_i = int(np.argmax(c))
    since_hi = len(c) - 1 - hi_i
    hi = c[hi_i]
    last = c[-1]
    breakout = False
    if since_hi == 0 and len(c) > 11:
        prev_hi_i = int(np.argmax(c[:-1]))
        breakout = (len(c) - 2 - prev_hi_i) >= 10
    if since_hi == 0:
        state = "New high"
    elif last < listing_price:
        state = "Below listing"
    elif since_hi >= 10 and last >= hi * 0.75:
        state = "Basing"
    else:
        state = "Pulled back"
    return state, breakout, since_hi


class IpoService:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def catalogue(self, days: int = 365) -> dict[str, Any]:
        since = date.today() - timedelta(days=days)
        listed = (await self._s.execute(_LISTED, {"since": since})).all()
        if not listed:
            return {"days": days, "count": 0, "rows": []}
        ids = [r.id for r in listed]
        px = pd.DataFrame((await self._s.execute(_PRICES, {"ids": ids, "since": since - timedelta(days=7)})).all(), columns=["sid", "d", "open", "close", "tv", "deliv"])
        lock = {r[0]: (r[1], r[2]) for r in (await self._s.execute(_LOCKINS, {"ids": ids})).all()}
        by = {k: g for k, g in px.groupby("sid")}
        rows = []
        for r in listed:
            g = by.get(r.id)
            g = g[g["d"] >= r.listed_on] if g is not None else None
            base = {
                "symbol": r.symbol, "name": r.name, "sector": r.sector, "industry": r.industry, "listed_on": r.listed_on.isoformat(),
                "days_listed": (date.today() - r.listed_on).days, "market_cap_cr": None if r.market_cap_cr is None else round(r.market_cap_cr, 0),
                "rs_rating": r.rs_rating, "lockin_day": None, "lockin_title": None,
            }
            if r.id in lock:
                base["lockin_day"], base["lockin_title"] = lock[r.id][0].isoformat(), lock[r.id][1]
            if g is None or g.empty or not np.isfinite(g["open"].iloc[0]):
                rows.append({**base, "state": "No trades yet", "sessions": 0})
                continue
            closes = [float(x) for x in g["close"]]
            listing_price = float(g["open"].iloc[0])
            state, breakout, since_hi = ipo_state(closes, listing_price)
            last = closes[-1]
            rows.append({
                **base,
                "sessions": len(closes),
                "listing_price": round(listing_price, 2),
                "listing_day_pct": round((closes[0] / listing_price - 1) * 100, 2),
                "close": round(last, 2),
                "since_listing_pct": round((last / listing_price - 1) * 100, 1),
                "from_high_pct": round((last / max(closes) - 1) * 100, 1),
                "sessions_since_high": since_hi,
                "state": state,
                "base_breakout": breakout,
                "tv20_cr": None if g["tv"].tail(20).isna().all() else round(float(g["tv"].tail(20).mean()), 2),
                "delivery_pct": None if g["deliv"].tail(20).isna().all() else round(float(g["deliv"].tail(20).mean()), 1),
                "spark": [round(x, 2) for x in closes[-120:]],
            })
        rows.sort(key=lambda x: x["listed_on"], reverse=True)
        states: dict[str, int] = {}
        for x in rows:
            states[x["state"]] = states.get(x["state"], 0) + 1
        return {
            "days": days, "count": len(rows), "states": states, "breakouts": sum(1 for x in rows if x.get("base_breakout")),
            "lockins_30d": sum(1 for x in rows if x["lockin_day"] and x["lockin_day"] <= (date.today() + timedelta(days=30)).isoformat()),
            "rows": rows,
            "rule": "Listing price = the first session's open. Basing = 10+ sessions since the post-listing high and within 25% of it. Breakout = a new post-listing high after 10+ sessions of basing.",
        }
