"""OHLCV + indicator-overlay series for the per-stock candlestick chart.

Reuses data we already have -- no new source. `daily_prices` for the bars
(split/bonus/rights/div-adjusted via `adj_factor`, same convention as every
other chart/scanner field), `daily_metrics` for the SMA50/150/200 overlay
lines and pattern-flag markers (Pocket Pivot, Buyable Gap-Up, Stage 1->2
breakout) -- `daily_metrics` accumulates one row per symbol per day, so these
flags are real historical events, not just today's snapshot.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.persistence.models import (
    CorpActionModel,
    DailyMetricsModel,
    DailyPriceModel,
    NseFilingModel,
)

WEEK52_CALENDAR_DAYS = 365
QUARTER_CALENDAR_DAYS = 91


@dataclass(frozen=True, slots=True)
class HighestVolumeMarker:
    trading_date: date
    volume: int


@dataclass(frozen=True, slots=True)
class EarningsMarker:
    trading_date: date
    period_end: date | None


@dataclass(frozen=True, slots=True)
class CorpActionMarker:
    trading_date: date
    kind: str
    ratio_num: float | None
    ratio_den: float | None
    face_from: float | None
    face_to: float | None
    cash_amount: float | None
    issue_price: float | None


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
    ema_20: float | None
    ema_50: float | None
    pocket_pivot: bool
    buyable_gap_up: bool
    stage2_breakout: bool


@dataclass(frozen=True, slots=True)
class PriceHistory:
    points: list[PricePoint] = field(default_factory=list)
    week52_high: float | None = None
    week52_low: float | None = None
    earnings: list[EarningsMarker] = field(default_factory=list)
    corp_actions: list[CorpActionMarker] = field(default_factory=list)
    # Highest Volume Ever/Year/Quarter -- real all-time extremes from the
    # symbol's full history, NOT capped to the chart's fetched session
    # window (a stock can have its all-time-highest volume day years before
    # what's currently on screen; this stays "exact" regardless of range).
    hve: HighestVolumeMarker | None = None
    hvy: HighestVolumeMarker | None = None
    hvq: HighestVolumeMarker | None = None


class PriceHistoryService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def series(self, symbol_id: UUID, symbol: str, *, sessions: int = 252) -> PriceHistory:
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
            return PriceHistory()
        price_rows = price_rows[-sessions:]

        metric_rows = (
            await self._session.execute(
                select(
                    DailyMetricsModel.asof_date,
                    DailyMetricsModel.sma_50,
                    DailyMetricsModel.sma_150,
                    DailyMetricsModel.sma_200,
                    DailyMetricsModel.ema_20,
                    DailyMetricsModel.ema_50,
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

        week52_start = date.today() - timedelta(days=WEEK52_CALENDAR_DAYS)
        hilo = (
            await self._session.execute(
                select(
                    func.max(DailyPriceModel.high * DailyPriceModel.adj_factor),
                    func.min(DailyPriceModel.low * DailyPriceModel.adj_factor),
                )
                .where(DailyPriceModel.symbol_id == symbol_id)
                .where(DailyPriceModel.trading_date >= week52_start)
            )
        ).one()
        week52_high = float(hilo[0]) if hilo[0] is not None else None
        week52_low = float(hilo[1]) if hilo[1] is not None else None

        points: list[PricePoint] = []
        for r in price_rows:
            adj = float(r.adj_factor or 1)
            m = by_date.get(r.trading_date)
            # stage2_breakout_recent is "fired within the trailing 10 sessions as
            # of that day" -- only mark the actual reclaim day itself (offset 0)
            # so the chart doesn't paint a 10-session-wide smear.
            fired_today = bool(m and m.stage2_breakout_recent and (m.stage2_days_since or 0) == 0)
            points.append(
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
                    ema_20=float(m.ema_20) if m and m.ema_20 is not None else None,
                    ema_50=float(m.ema_50) if m and m.ema_50 is not None else None,
                    pocket_pivot=bool(m and m.pocket_pivot),
                    buyable_gap_up=bool(m and m.buyable_gap_up),
                    stage2_breakout=fired_today,
                )
            )
        chart_start = price_rows[0].trading_date
        chart_end = price_rows[-1].trading_date

        # Reported-results dates only -- these fall on real trading sessions the
        # chart already has bars for. Board-meeting intimations are almost
        # always still-upcoming (beyond the last bar), so there's nothing to
        # anchor a marker to; the earnings calendar page is the right place
        # for those, not a historical price chart.
        filing_rows = (
            await self._session.execute(
                select(NseFilingModel.broadcast_at, NseFilingModel.period_end)
                .where(NseFilingModel.symbol == symbol)
                .where(NseFilingModel.broadcast_at.is_not(None))
            )
        ).all()
        earnings: list[EarningsMarker] = []
        seen_days: set[date] = set()
        for broadcast_at, period_end in filing_rows:
            d = broadcast_at.date()
            if d < chart_start or d > chart_end or d in seen_days:
                continue
            seen_days.add(d)
            earnings.append(EarningsMarker(trading_date=d, period_end=period_end))
        earnings.sort(key=lambda e: e.trading_date)

        ca_rows = (
            await self._session.execute(
                select(CorpActionModel)
                .where(CorpActionModel.symbol == symbol)
                .where(CorpActionModel.ex_date >= chart_start)
                .where(CorpActionModel.ex_date <= chart_end)
                .order_by(CorpActionModel.ex_date)
            )
        ).scalars().all()
        corp_actions = [
            CorpActionMarker(
                trading_date=ca.ex_date,
                kind=ca.kind,
                ratio_num=float(ca.ratio_num) if ca.ratio_num is not None else None,
                ratio_den=float(ca.ratio_den) if ca.ratio_den is not None else None,
                face_from=float(ca.face_from) if ca.face_from is not None else None,
                face_to=float(ca.face_to) if ca.face_to is not None else None,
                cash_amount=float(ca.cash_amount) if ca.cash_amount is not None else None,
                issue_price=float(ca.issue_price) if ca.issue_price is not None else None,
            )
            for ca in ca_rows
        ]

        hve, hvy, hvq = await self._highest_volume(symbol_id)

        return PriceHistory(
            points=points,
            week52_high=week52_high,
            week52_low=week52_low,
            earnings=earnings,
            corp_actions=corp_actions,
            hve=hve,
            hvy=hvy,
            hvq=hvq,
        )

    async def _highest_volume(
        self, symbol_id: UUID
    ) -> tuple[HighestVolumeMarker | None, HighestVolumeMarker | None, HighestVolumeMarker | None]:
        async def top(cutoff: date | None) -> HighestVolumeMarker | None:
            stmt = select(DailyPriceModel.trading_date, DailyPriceModel.volume).where(
                DailyPriceModel.symbol_id == symbol_id
            )
            if cutoff is not None:
                stmt = stmt.where(DailyPriceModel.trading_date >= cutoff)
            stmt = stmt.order_by(DailyPriceModel.volume.desc()).limit(1)
            row = (await self._session.execute(stmt)).first()
            return HighestVolumeMarker(trading_date=row.trading_date, volume=int(row.volume or 0)) if row else None

        today = date.today()
        hve = await top(None)
        hvy = await top(today - timedelta(days=WEEK52_CALENDAR_DAYS))
        hvq = await top(today - timedelta(days=QUARTER_CALENDAR_DAYS))
        return hve, hvy, hvq
