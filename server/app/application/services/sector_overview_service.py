"""Sector Indices overview: one row per sector/industry with breadth, a
transparent volume-weighted "conviction score", turnover, valuation, and
multi-window returns -- the desk-style table real sector-rotation tools show
(index name, RSI, PE, turnover, 1D/5D/22D/66D%), built entirely from data we
already have (sector_index_daily for the index series, daily_prices +
symbol_meta for constituent-level breadth/turnover/PE).

Not a copy of any specific competitor's "Score" — this is our own disclosed
formula: conviction_score = sum over trailing N sessions of
(daily_return% x day's_volume / N-day_avg_volume) per stock, summed across a
sector's constituents. Rewards moves that happen on above-average volume;
flat/low-volume drift contributes ~0. When 5D score > 22D score, recent
activity is outpacing the trailing-month baseline -- i.e. accelerating.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.sector_index_service import LEVEL_INDUSTRY, LEVEL_SECTOR
from app.infrastructure.nse.taxonomy import get_nse_taxonomy
from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    DailyPriceModel,
    SectorIndexModel,
    SymbolMetaModel,
)

# A/B = top two of our disclosed A-E accumulation/distribution rating
# (65-session up-vs-down volume share, see daily_metrics_service.py) --
# same "accumulation" cutoff the acc_dis_min scanner clause defaults to.
ACC_DIS_STRONG = frozenset({"A", "B"})

RSI_PERIOD = 14
SCORE_WINDOWS = (5, 22)
TURNOVER_WINDOWS = (5, 22)
LOOKBACK_DAYS_INDEX = 120  # calendar days of sector_index_daily history for returns/RSI
LOOKBACK_DAYS_MEMBERS = 60  # calendar days of daily_prices for breadth/score/turnover


@dataclass(frozen=True, slots=True)
class SectorOverviewRow:
    sector: str
    member_count: int
    close: float | None
    chg_1d_pct: float | None
    chg_5d_pct: float | None
    chg_22d_pct: float | None
    chg_66d_pct: float | None
    rsi14: float | None
    pe_median: float | None
    avg_turnover_5d_cr: float | None
    avg_turnover_22d_cr: float | None
    turnover_surge_pct: float | None
    breadth_5d_up: int
    breadth_5d_total: int
    conviction_score_5d: float | None
    conviction_score_22d: float | None
    avg_delivery_pct: float | None = None
    acc_dis_ab_pct: float | None = None
    acc_dis_rated: int = 0
    # Where this sector's pe_median ranks against every other sector's pe_median
    # *today* (0 = cheapest, 100 = most expensive) -- a relative read, not a
    # historical one: we don't warehouse a PE time series per sector to compare
    # against its own past, only the live snapshot symbol_meta already carries.
    pe_percentile: float | None = None


class SectorOverviewService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def overview(self, *, level: str = LEVEL_SECTOR, asof: date | None = None) -> list[SectorOverviewRow]:
        if level not in (LEVEL_SECTOR, LEVEL_INDUSTRY):
            level = LEVEL_SECTOR
        asof = asof or await self.latest_date(level)
        if asof is None:
            return []

        index_hist = await self._index_history(level, asof)
        if not index_hist:
            return []

        member_map = await self._members(level)
        symbol_ids = {sid for ids in member_map.values() for sid in ids}
        price_hist = await self._member_price_history(symbol_ids, asof)
        pe_map = await self._pe_map(symbol_ids)
        snapshot = await self._member_snapshot(symbol_ids, asof)

        out: list[SectorOverviewRow] = []
        for sector, series in index_hist.items():
            series.sort()
            dates = [d for d, _v in series]
            values = [v for _d, v in series]
            close = values[-1] if values else None

            def chg(n: int) -> float | None:
                if len(values) <= n:
                    return None
                prev = values[-1 - n]
                return ((close / prev) - 1) * 100 if prev else None

            rsi = _rsi(values, RSI_PERIOD)

            members = member_map.get(sector, [])
            member_series = {sid: price_hist.get(sid, []) for sid in members}
            breadth_up, breadth_total = _breadth(member_series, 5)
            score_5d = _conviction_score(member_series, 5)
            score_22d = _conviction_score(member_series, 22)
            turn_5d = _avg_turnover_cr(member_series, 5)
            turn_22d = _avg_turnover_cr(member_series, 22)
            surge = None
            if turn_5d is not None and turn_22d not in (None, 0):
                surge = ((turn_5d / turn_22d) - 1) * 100

            pes = [pe_map[sid] for sid in members if sid in pe_map and pe_map[sid] and pe_map[sid] > 0]
            pe_median = sorted(pes)[len(pes) // 2] if pes else None

            delivs = [snapshot[sid]["deliv"] for sid in members if snapshot.get(sid, {}).get("deliv") is not None]
            avg_deliv = sum(delivs) / len(delivs) if delivs else None
            rated = [snapshot[sid]["acc_dis"] for sid in members if snapshot.get(sid, {}).get("acc_dis")]
            ab_pct = (sum(1 for r in rated if r in ACC_DIS_STRONG) / len(rated) * 100) if rated else None

            out.append(
                SectorOverviewRow(
                    sector=sector,
                    member_count=len(members),
                    close=close,
                    chg_1d_pct=chg(1),
                    chg_5d_pct=chg(5),
                    chg_22d_pct=chg(22),
                    chg_66d_pct=chg(66),
                    rsi14=rsi,
                    pe_median=pe_median,
                    avg_turnover_5d_cr=turn_5d,
                    avg_turnover_22d_cr=turn_22d,
                    turnover_surge_pct=surge,
                    breadth_5d_up=breadth_up,
                    breadth_5d_total=breadth_total,
                    conviction_score_5d=score_5d,
                    conviction_score_22d=score_22d,
                    avg_delivery_pct=avg_deliv,
                    acc_dis_ab_pct=ab_pct,
                    acc_dis_rated=len(rated),
                )
            )
        out.sort(key=lambda r: (r.conviction_score_5d is None, -(r.conviction_score_5d or 0)))
        return _with_pe_percentile(out)

    async def latest_date(self, level: str) -> date | None:
        from sqlalchemy import func

        result = await self._session.execute(
            select(func.max(SectorIndexModel.trading_date)).where(SectorIndexModel.level == level)
        )
        return result.scalar_one_or_none()

    async def _index_history(self, level: str, asof: date) -> dict[str, list[tuple[date, float]]]:
        start = asof - timedelta(days=LOOKBACK_DAYS_INDEX)
        rows = (
            await self._session.execute(
                select(SectorIndexModel.sector, SectorIndexModel.trading_date, SectorIndexModel.index_value)
                .where(SectorIndexModel.level == level)
                .where(SectorIndexModel.trading_date >= start)
                .where(SectorIndexModel.trading_date <= asof)
            )
        ).all()
        out: dict[str, list[tuple[date, float]]] = {}
        for sector, d, val in rows:
            out.setdefault(sector, []).append((d, float(val)))
        return out

    async def _members(self, level: str) -> dict[str, list[UUID]]:
        rows = (
            await self._session.execute(
                select(SymbolMetaModel.symbol_id, SymbolMetaModel.sector).where(SymbolMetaModel.sector.is_not(None))
            )
        ).all()
        out: dict[str, list[UUID]] = {}
        if level == LEVEL_INDUSTRY:
            for sid, screener_sector in rows:
                out.setdefault(screener_sector, []).append(sid)
            return out
        tax = get_nse_taxonomy()
        for sid, screener_sector in rows:
            nse_sector = tax.sector_for_industry(screener_sector)
            if nse_sector:
                out.setdefault(nse_sector, []).append(sid)
        return out

    async def _member_price_history(
        self, symbol_ids: set[UUID], asof: date
    ) -> dict[UUID, list[tuple[date, float, int]]]:
        """{symbol_id: [(date, adj_close, volume), ...]} trailing LOOKBACK_DAYS_MEMBERS."""
        if not symbol_ids:
            return {}
        start = asof - timedelta(days=LOOKBACK_DAYS_MEMBERS)
        rows = (
            await self._session.execute(
                select(
                    DailyPriceModel.symbol_id,
                    DailyPriceModel.trading_date,
                    DailyPriceModel.close,
                    DailyPriceModel.adj_factor,
                    DailyPriceModel.volume,
                )
                .where(DailyPriceModel.symbol_id.in_(symbol_ids))
                .where(DailyPriceModel.trading_date >= start)
                .where(DailyPriceModel.trading_date <= asof)
            )
        ).all()
        out: dict[UUID, list[tuple[date, float, int]]] = {}
        for sid, d, close, adj, vol in rows:
            out.setdefault(sid, []).append((d, float(close) * float(adj or 1), int(vol or 0)))
        for sid in out:
            out[sid].sort(key=lambda t: t[0])
        return out

    async def _pe_map(self, symbol_ids: set[UUID]) -> dict[UUID, float]:
        if not symbol_ids:
            return {}
        rows = (
            await self._session.execute(
                select(SymbolMetaModel.symbol_id, SymbolMetaModel.trailing_pe).where(
                    SymbolMetaModel.symbol_id.in_(symbol_ids)
                )
            )
        ).all()
        return {sid: float(pe) for sid, pe in rows if pe is not None}

    async def _member_snapshot(self, symbol_ids: set[UUID], asof: date) -> dict[UUID, dict]:
        """Asof-day delivery% (daily_prices) and Acc/Dis rating (daily_metrics)
        per member -- same fields the scanner's delivery_pct_min/acc_dis_min
        clauses already trust, just rolled up to sector level here."""
        if not symbol_ids:
            return {}
        out: dict[UUID, dict] = {}
        deliv_rows = (
            await self._session.execute(
                select(DailyPriceModel.symbol_id, DailyPriceModel.delivery_pct)
                .where(DailyPriceModel.symbol_id.in_(symbol_ids))
                .where(DailyPriceModel.trading_date == asof)
            )
        ).all()
        for sid, deliv in deliv_rows:
            out.setdefault(sid, {})["deliv"] = float(deliv) if deliv is not None else None
        acc_rows = (
            await self._session.execute(
                select(DailyMetricsModel.symbol_id, DailyMetricsModel.acc_dis)
                .where(DailyMetricsModel.symbol_id.in_(symbol_ids))
                .where(DailyMetricsModel.asof_date == asof)
            )
        ).all()
        for sid, acc_dis in acc_rows:
            out.setdefault(sid, {})["acc_dis"] = acc_dis
        return out


def _with_pe_percentile(rows: list[SectorOverviewRow]) -> list[SectorOverviewRow]:
    """Rank each sector's pe_median against every other sector's pe_median in
    this same snapshot -- 0 = cheapest, 100 = most expensive. Frozen dataclass,
    so this rebuilds rows via replace() rather than mutating in place."""
    from dataclasses import replace

    priced = sorted((r.pe_median, i) for i, r in enumerate(rows) if r.pe_median is not None)
    if len(priced) < 2:
        return rows
    percentile_by_index = {i: 100 * rank / (len(priced) - 1) for rank, (_pe, i) in enumerate(priced)}
    return [
        replace(r, pe_percentile=percentile_by_index[i]) if i in percentile_by_index else r
        for i, r in enumerate(rows)
    ]


def _rsi(values: list[float], period: int) -> float | None:
    if len(values) < period + 1:
        return None
    gains = []
    losses = []
    for i in range(len(values) - period, len(values)):
        d = values[i] - values[i - 1]
        gains.append(max(d, 0))
        losses.append(max(-d, 0))
    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period
    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return 100 - (100 / (1 + rs))


def _breadth(member_series: dict[UUID, list[tuple[date, float, int]]], window: int) -> tuple[int, int]:
    up = 0
    total = 0
    for series in member_series.values():
        if len(series) <= window:
            continue
        total += 1
        _d0, p0, _v0 = series[-1 - window]
        _d1, p1, _v1 = series[-1]
        if p1 > p0:
            up += 1
    return up, total


def _conviction_score(member_series: dict[UUID, list[tuple[date, float, int]]], window: int) -> float | None:
    """Sum over the trailing `window` sessions of (daily_return% x day's
    volume / trailing-window avg volume), per stock, summed across the
    sector. Real, disclosed formula -- see module docstring."""
    total = 0.0
    counted = 0
    for series in member_series.values():
        n = len(series)
        if n < window + 2:
            continue
        counted += 1
        vols = [v for _d, _p, v in series[-window:]]
        avg_vol = sum(vols) / len(vols) if vols else 0
        if avg_vol <= 0:
            continue
        for i in range(n - window, n):
            p0 = series[i - 1][1]
            p1 = series[i][1]
            v1 = series[i][2]
            if p0 <= 0:
                continue
            ret_pct = ((p1 / p0) - 1) * 100
            total += ret_pct * (v1 / avg_vol)
    return total if counted else None


def _avg_turnover_cr(member_series: dict[UUID, list[tuple[date, float, int]]], window: int) -> float | None:
    """Sector-aggregate average daily traded value (₹Cr) over the trailing
    `window` sessions -- sum of all constituents' close×volume per day,
    averaged across the days."""
    by_date: dict[date, float] = {}
    for series in member_series.values():
        for d, p, v in series[-window:]:
            by_date[d] = by_date.get(d, 0.0) + (p * v)
    if not by_date:
        return None
    days = sorted(by_date)[-window:]
    if not days:
        return None
    total_value = sum(by_date[d] for d in days)
    return (total_value / len(days)) / 1_00_00_000
