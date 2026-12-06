"""Trading dates, fast. `SELECT DISTINCT trading_date FROM daily_prices` reads every
price row (3M+); walking the (trading_date, symbol) index one date at a time touches
one index entry per date. ~0.1 s instead of 2-40 s. Cached per (as-of, count)."""

from __future__ import annotations

from datetime import date

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

_SQL = text(
    """
    WITH RECURSIVE t(d) AS (
        SELECT max(trading_date) FROM daily_prices WHERE trading_date <= :asof
        UNION ALL
        SELECT (SELECT max(trading_date) FROM daily_prices WHERE trading_date < t.d) FROM t WHERE t.d IS NOT NULL
    )
    SELECT d FROM t WHERE d IS NOT NULL LIMIT :n
    """
)
_cache: dict[date, list[date]] = {}
MIN_FETCH = 300  # one walk covers every look-back the scanner uses (up to 252 sessions)


async def trading_dates(session: AsyncSession, asof: date, n: int) -> list[date]:
    """The last `n` trading dates on or before `asof`, newest first."""
    hit = _cache.get(asof)
    if hit is None or (len(hit) < n and len(hit) == max(MIN_FETCH, len(hit))):
        rows = list((await session.execute(_SQL, {"asof": asof, "n": max(n, MIN_FETCH)})).scalars().all())
        if len(_cache) > 64:
            _cache.clear()
        _cache[asof] = hit = rows
    return hit[:n]
