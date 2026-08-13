"""OHLCV + indicator-overlay series for the per-stock candlestick chart.

Reuses data we already have -- no new source. `daily_prices` for the bars
(split/bonus/rights/div-adjusted via `adj_factor`, same convention as every
other chart/scanner field), `daily_metrics` for the SMA50/150/200 overlay
lines and pattern-flag markers (Pocket Pivot, Buyable Gap-Up, Stage 1->2
breakout) -- `daily_metrics` accumulates one row per symbol per day, so these
flags are real historical events, not just today's snapshot.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.persistence.models import DailyMetricsModel, DailyPriceModel


@dataclass(frozen=True, slots=True)
class PricePoint:
    trading_date: date
    open: float
    high: float
    low: float
    close: float
    volume: int
    sma_50: float | None
    sma_150: float | None
    sma_200: float | None
    pocket_pivot: bool
    buyable_gap_up: bool
    stage2_breakout: bool


class PriceHistoryService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def series(self, symbol_id: UUID, *, sessions: int = 252) -> list[PricePoint]:
        # Calendar-day lookback with generous padding for weekends/holidays.
        calendar_days = int(sessions * 1.6) + 15
        start = date.today() - timedelta(days=calendar_days)

        price_rows = (
            await self._session.execute(
                select(
                    DailyPriceModel.trading_date,
                    DailyPriceModel.open,
                    DailyPriceModel.high,
                    DailyPriceModel.low,
                    DailyPriceModel.close,
                    DailyPriceModel.volume,
                    DailyPriceModel.adj_factor,
                )
                .where(DailyPriceModel.symbol_id == symbol_id)
                .where(DailyPriceModel.trading_date >= start)
                .order_by(DailyPriceModel.trading_date)
            )
        ).all()
        if not price_rows:
            return []
        price_rows = price_rows[-sessions:]

        metric_rows = (
            await self._session.execute(
                select(
                    DailyMetricsModel.asof_date,
                    DailyMetricsModel.sma_50,
                    DailyMetricsModel.sma_150,
                    DailyMetricsModel.sma_200,
                    DailyMetricsModel.pocket_pivot,
                    DailyMetricsModel.buyable_gap_up,
                    DailyMetricsModel.stage2_breakout_recent,
                    DailyMetricsModel.stage2_days_since,
                )
                .where(DailyMetricsModel.symbol_id == symbol_id)
                .where(DailyMetricsModel.asof_date >= start)
            )
        ).all()
        by_date = {m.asof_date: m for m in metric_rows}

        out: list[PricePoint] = []
        for r in price_rows:
            adj = float(r.adj_factor or 1)
            m = by_date.get(r.trading_date)
            # stage2_breakout_recent is "fired within the trailing 10 sessions as
            # of that day" -- only mark the actual reclaim day itself (offset 0)
            # so the chart doesn't paint a 10-session-wide smear.
            fired_today = bool(m and m.stage2_breakout_recent and (m.stage2_days_since or 0) == 0)
            out.append(
                PricePoint(
                    trading_date=r.trading_date,
                    open=float(r.open) * adj,
                    high=float(r.high) * adj,
                    low=float(r.low) * adj,
                    close=float(r.close) * adj,
                    volume=int(r.volume or 0),
                    sma_50=float(m.sma_50) if m and m.sma_50 is not None else None,
                    sma_150=float(m.sma_150) if m and m.sma_150 is not None else None,
                    sma_200=float(m.sma_200) if m and m.sma_200 is not None else None,
                    pocket_pivot=bool(m and m.pocket_pivot),
                    buyable_gap_up=bool(m and m.buyable_gap_up),
                    stage2_breakout=fired_today,
                )
            )
        return out
