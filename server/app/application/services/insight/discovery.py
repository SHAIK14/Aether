"""Finding stocks: a market-wide pattern scan (who is in a base near the pivot, who just
broke out) and "charts like this" (stocks whose recent path has the same shape).

Both run on one cached block of daily bars for the liquid universe, loaded once per
trading day (~1,200 stocks × 400 sessions)."""

from __future__ import annotations

import asyncio
import time
from datetime import date, timedelta

import numpy as np
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.insight.patterns import BUY_RANGE, Day, find_bases, stop_for

SESSIONS = 400
MIN_TURNOVER_CR = 2.0
MIN_PRICE = 20.0

_cache: dict[str, object] = {}
_lock = asyncio.Lock()


class Universe:
    def __init__(self, asof: date, meta: dict[str, dict], bars: dict[str, list[Day]]):
        self.asof = asof
        self.meta = meta
        self.bars = bars
        self._bases: dict[str, list] | None = None

    def bases(self) -> dict[str, list]:
        if self._bases is None:
            self._bases = {s: find_bases(d) for s, d in self.bars.items() if len(d) >= 120}
        return self._bases


async def universe(session: AsyncSession) -> Universe:
    async with _lock:
        hit = _cache.get("u")
        asof = (await session.execute(text("SELECT max(trading_date) FROM daily_prices"))).scalar_one()
        if isinstance(hit, Universe) and hit.asof == asof and time.monotonic() - float(_cache.get("t", 0)) < 6 * 3600:
            return hit
        start = asof - timedelta(days=int(SESSIONS * 1.45))
        liquid = (
            await session.execute(
                text(
                    """
                    WITH t AS (
                        SELECT symbol_id, avg(close * volume) / 1e7 AS tv, (array_agg(close ORDER BY trading_date DESC))[1] AS last
                        FROM daily_prices WHERE trading_date > :recent GROUP BY symbol_id
                    )
                    SELECT s.id, s.symbol, s.name, m.sector, m.industry, t.tv,
                           (SELECT rs_rating FROM daily_metrics dm WHERE dm.symbol_id = s.id ORDER BY asof_date DESC LIMIT 1) AS rs
                    FROM t JOIN symbols s ON s.id = t.symbol_id LEFT JOIN symbol_meta m ON m.symbol_id = s.id
                    WHERE s.is_active AND t.tv >= :tv AND t.last >= :px
                    """
                ),
                {"recent": asof - timedelta(days=30), "tv": MIN_TURNOVER_CR, "px": MIN_PRICE},
            )
        ).all()
        meta = {r.symbol: {"id": r.id, "name": r.name, "sector": r.sector, "industry": r.industry, "rs": r.rs, "tv": float(r.tv)} for r in liquid}
        ids = {r.id: r.symbol for r in liquid}
        rows = (
            await session.execute(
                text(
                    """
                    SELECT symbol_id, trading_date, open * adj_factor, high * adj_factor, low * adj_factor,
                           close * adj_factor, volume / NULLIF(adj_factor, 0)
                    FROM daily_prices WHERE trading_date >= :start AND symbol_id = ANY(:ids)
                    ORDER BY symbol_id, trading_date
                    """
                ),
                {"start": start, "ids": list(ids)},
            )
        ).all()
        bars: dict[str, list[Day]] = {}
        for sid, d, o, h, l, c, v in rows:
            bars.setdefault(ids[sid], []).append(Day(d, float(o), float(h), float(l), float(c), float(v or 0)))
        u = Universe(asof, meta, bars)
        _cache["u"] = u
        _cache["t"] = time.monotonic()
        return u


async def pattern_scan(session: AsyncSession, status: str = "near", within_pct: float = 5.0, kinds: list[str] | None = None, min_rs: int = 0) -> dict:
    """status: near (forming, price within `within_pct` under the pivot), breakout (in the buy range now), all."""
    u = await universe(session)
    bases = await asyncio.to_thread(u.bases)
    out = []
    for sym, bs in bases.items():
        if not bs:
            continue
        b = bs[-1]
        days = u.bars[sym]
        close = days[-1].close
        dist = (close / b.pivot - 1) * 100
        m = u.meta[sym]
        if kinds and b.kind not in kinds:
            continue
        if (m["rs"] or 0) < min_rs:
            continue
        if status == "near" and not (b.status == "forming" and -within_pct <= dist <= 0.5):
            continue
        if status == "breakout" and b.status != "breakout":
            continue
        if status == "all" and b.status not in ("forming", "breakout"):
            continue
        out.append(
            {
                "symbol": sym,
                "name": m["name"],
                "sector": m["sector"],
                "industry": m["industry"],
                "rs": m["rs"],
                "pattern": b.name,
                "kind": b.kind,
                "base_number": b.number,
                "depth_pct": b.depth_pct,
                "weeks": b.weeks,
                "pivot": round(b.pivot, 2),
                "buy_to": round(b.pivot * (1 + BUY_RANGE), 2),
                "stop": stop_for(b, days),
                "close": round(close, 2),
                "dist_pct": round(dist, 2),
                "status": b.status,
                "breakout_volume_x": b.breakout_volume_x,
            }
        )
    out.sort(key=lambda r: (-(r["rs"] or 0), abs(r["dist_pct"])))
    return {"asof": u.asof.isoformat(), "universe": len(u.bars), "rows": out}


async def similar_charts(session: AsyncSession, symbol: str, sessions: int = 60, limit: int = 25) -> dict | None:
    """Stocks whose last `sessions` closes have the most similar shape (correlation of the
    z-scored log path). Ranked by correlation; RS and sector shown so the user can judge."""
    u = await universe(session)
    sym = symbol.upper()
    target = u.bars.get(sym)
    if target is None:
        # Not in the liquid set: load just this one.
        rows = (
            await session.execute(
                text(
                    """
                    SELECT p.close * p.adj_factor FROM daily_prices p JOIN symbols s ON s.id = p.symbol_id
                    WHERE s.symbol = :s ORDER BY p.trading_date DESC LIMIT :n
                    """
                ),
                {"s": sym, "n": sessions},
            )
        ).scalars().all()
        if len(rows) < sessions:
            return None
        tgt = np.array([float(x) for x in reversed(rows)])
    else:
        if len(target) < sessions:
            return None
        tgt = np.array([d.close for d in target[-sessions:]])

    def shape(x: np.ndarray) -> np.ndarray | None:
        if (x <= 0).any():
            return None
        y = np.log(x)
        sd = y.std()
        return (y - y.mean()) / sd if sd > 0 else None

    t = shape(tgt)
    if t is None:
        return None
    scored = []
    for s, days in u.bars.items():
        if s == sym or len(days) < sessions:
            continue
        z = shape(np.array([d.close for d in days[-sessions:]]))
        if z is None:
            continue
        r = float(np.dot(t, z) / sessions)
        chg = (days[-1].close / days[-sessions].close - 1) * 100
        scored.append((r, s, chg))
    scored.sort(reverse=True)
    t_chg = (tgt[-1] / tgt[0] - 1) * 100
    return {
        "symbol": sym,
        "sessions": sessions,
        "change_pct": round(float(t_chg), 2),
        "asof": u.asof.isoformat(),
        "rows": [
            {"symbol": s, "name": u.meta[s]["name"], "sector": u.meta[s]["sector"], "rs": u.meta[s]["rs"], "corr": round(r, 3), "change_pct": round(chg, 2)}
            for r, s, chg in scored[:limit]
        ],
    }
