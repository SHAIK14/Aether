"""Build `stock_events` -- sparse price-event history -- from daily_prices.

One SQL pass with window functions; no rows leave the database. A rebuild of
a date range deletes and re-inserts that range, so reruns and corporate-action
restatements stay consistent. Definitions match fuel.py.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.fuel import (
    BURST_MAX_PCT,
    BURST_MIN_PCT,
    BURST_MIN_TURNOVER_CR,
    BURST_MIN_VOLUME,
)
from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository

PRICE_EVENT_KINDS = ("burst_up", "burst_dn", "gap_up", "high_52w")
# 252-session high needs a year of bars before the first date we emit.
LOOKBACK_DAYS = 420
GAP_MIN_VOL_MULT = 1.5
NEW_HIGH_MIN_BARS = 200
NEW_HIGH_QUIET_SESSIONS = 20

_INSERT = text(
    """
    WITH p AS (
        SELECT symbol_id, trading_date, volume,
               close * adj_factor AS c,
               open * adj_factor AS o,
               close * volume / 1e7 AS tv,
               lag(volume) OVER w AS pv,
               lag(close * adj_factor) OVER w AS pc,
               avg(volume) OVER (w ROWS BETWEEN 20 PRECEDING AND 1 PRECEDING) AS v20,
               max(close * adj_factor) OVER (w ROWS BETWEEN 252 PRECEDING AND 1 PRECEDING) AS hi252,
               count(*) OVER (w ROWS BETWEEN 252 PRECEDING AND 1 PRECEDING) AS n252
        FROM daily_prices
        WHERE trading_date >= :buf_start AND trading_date <= :to_date
        WINDOW w AS (PARTITION BY symbol_id ORDER BY trading_date)
    ), q AS (
        SELECT *,
               (c / NULLIF(pc, 0) - 1) * 100 AS pct,
               (o / NULLIF(pc, 0) - 1) * 100 AS gap,
               (n252 >= :nh_bars AND c > hi252) AS nh
        FROM p
    ), r AS (
        SELECT *,
               max(nh::int) OVER (
                   PARTITION BY symbol_id ORDER BY trading_date
                   ROWS BETWEEN :nh_quiet PRECEDING AND 1 PRECEDING
               ) AS nh_before
        FROM q
    ), e AS (
        SELECT symbol_id, trading_date, 'burst_up' AS kind, pct AS value FROM r
        WHERE pct BETWEEN :min_pct AND :max_pct
          AND volume > pv AND volume >= :min_vol AND tv >= :min_tv
        UNION ALL
        SELECT symbol_id, trading_date, 'burst_dn', pct FROM r
        WHERE pct BETWEEN -:max_pct AND -:min_pct
          AND volume > pv AND volume >= :min_vol AND tv >= :min_tv
        UNION ALL
        SELECT symbol_id, trading_date, 'gap_up', gap FROM r
        WHERE gap BETWEEN :min_pct AND :max_pct
          AND c >= o * 0.98 AND volume >= :gap_vol * v20 AND tv >= :min_tv
        UNION ALL
        SELECT symbol_id, trading_date, 'high_52w', pct FROM r
        WHERE nh AND COALESCE(nh_before, 0) = 0 AND tv >= :min_tv
    )
    INSERT INTO stock_events (symbol_id, event_date, kind, value)
    SELECT symbol_id, trading_date, kind, round(value::numeric, 2)
    FROM e
    WHERE trading_date >= :from_date
    ON CONFLICT ON CONSTRAINT pk_stock_events DO UPDATE SET value = EXCLUDED.value
    """
)

_DELETE = text(
    """
    DELETE FROM stock_events
    WHERE event_date >= :from_date AND event_date <= :to_date
      AND kind = ANY(:kinds)
    """
)


@dataclass(frozen=True, slots=True)
class StockEventsResult:
    from_date: date
    to_date: date
    rows: int


class StockEventsService:
    def __init__(self, session: AsyncSession, sync_runs: SyncRunRepository) -> None:
        self._session = session
        self._sync_runs = sync_runs

    async def rebuild(self, from_date: date, to_date: date) -> StockEventsResult:
        run = await self._sync_runs.create(SyncJobType.STOCK_EVENTS.value)
        await self._session.commit()
        try:
            await self._session.execute(
                _DELETE,
                {"from_date": from_date, "to_date": to_date, "kinds": list(PRICE_EVENT_KINDS)},
            )
            result = await self._session.execute(
                _INSERT,
                {
                    "buf_start": from_date - timedelta(days=LOOKBACK_DAYS),
                    "from_date": from_date,
                    "to_date": to_date,
                    "min_pct": BURST_MIN_PCT,
                    "max_pct": BURST_MAX_PCT,
                    "min_vol": BURST_MIN_VOLUME,
                    "min_tv": BURST_MIN_TURNOVER_CR,
                    "gap_vol": GAP_MIN_VOL_MULT,
                    "nh_bars": NEW_HIGH_MIN_BARS,
                    "nh_quiet": NEW_HIGH_QUIET_SESSIONS,
                },
            )
            rows = result.rowcount or 0
            await self._sync_runs.complete_success(run.id, rows)
            await self._session.commit()
            return StockEventsResult(from_date=from_date, to_date=to_date, rows=rows)
        except Exception as exc:
            await self._session.rollback()
            try:
                await self._sync_runs.complete_failed(run.id, str(exc)[:2000])
                await self._session.commit()
            except Exception:
                await self._session.rollback()
            raise
