"""Sector Rotation Graph (RRG-style) — RS-Ratio / RS-Momentum / quadrant per
NSE Sector, from sector_index_daily (§ sector_index_service.py).

Transparent, not a clone of Julius de Kempenaer's proprietary RRG normalization
(the exact JdK RS-Ratio/RS-Momentum formulas were never published — third-party
reproductions are all approximations). RS-Ratio here = sector/benchmark ratio,
rebased to 100 at the window start (same rebasing convention as RS Line, §20),
then EMA-smoothed with the real exponential-smoothing formula JdK's own writing
describes his indicator as using: alpha = 2/(m+1), `ema_periods` sessions
(default 14) -- this is what actually damps the day-to-day noise that would
otherwise cause the dot to flicker between quadrants. RS-Momentum = smoothed
RS-Ratio now minus smoothed RS-Ratio `momentum_sessions` ago, in points.
Quadrant from the sign of each.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.sector_index_service import (
    BENCHMARK_KEY,
    BENCHMARK_KEYS,
    LEVEL_BENCHMARK,
    LEVEL_INDUSTRY,
    LEVEL_SECTOR,
)
from app.infrastructure.nse.taxonomy import get_nse_taxonomy
from app.infrastructure.persistence.models import (
    DailyPriceModel,
    SectorIndexModel,
    SymbolMetaModel,
    SymbolModel,
)

LEVEL_STOCK = "stock"
LEVELS = [LEVEL_SECTOR, LEVEL_INDUSTRY]

INTERVAL_DAILY = "daily"
INTERVAL_WEEKLY = "weekly"
INTERVAL_MONTHLY = "monthly"
INTERVALS = [INTERVAL_DAILY, INTERVAL_WEEKLY, INTERVAL_MONTHLY]


def _resample(series: list[tuple[date, float]], interval: str) -> list[tuple[date, float]]:
    """Collapse a daily (date, value) series to one bar per ISO week or
    calendar month, keeping the last observation in each period -- the usual
    weekly/monthly bar-close convention. `series` must be sorted ascending."""
    if interval == INTERVAL_DAILY or not series:
        return series
    key_fn = (lambda d: d.isocalendar()[:2]) if interval == INTERVAL_WEEKLY else (lambda d: (d.year, d.month))
    out: list[tuple[date, float]] = []
    last_key = None
    for d, v in series:
        k = key_fn(d)
        if k == last_key:
            out[-1] = (d, v)
        else:
            out.append((d, v))
            last_key = k
    return out


def _formula(benchmark: str, ema_periods: int, interval: str = "daily") -> str:
    smoothing = (
        f"EMA-smoothed, {ema_periods} bars (alpha = 2/({ema_periods}+1))"
        if ema_periods > 1
        else "unsmoothed (ema_periods<=1)"
    )
    bar = {"daily": "daily close", "weekly": "weekly close (last trading day of each ISO week)",
           "monthly": "monthly close (last trading day of each calendar month)"}.get(interval, "daily close")
    return (
        f"RS-Ratio = 100 * (sector_index / {benchmark}_index) rebased to 100 at the window start "
        f"(both are our own equal-weight indices, sector_index_daily, resampled to {bar}), then {smoothing}. "
        "RS-Momentum = smoothed RS-Ratio now minus smoothed RS-Ratio N bars ago, in points. "
        "Leading: ratio>100 & momentum>0. Weakening: ratio>100 & momentum<=0. "
        "Lagging: ratio<=100 & momentum<=0. Improving: ratio<=100 & momentum>0."
    )


def _ema(dated_values: list[tuple[date, float]], periods: int) -> list[tuple[date, float]]:
    """Standard exponential moving average, alpha = 2/(periods+1), seeded with
    the first observation (the conventional seed when there's no prior EMA to
    chain from)."""
    if periods <= 1 or not dated_values:
        return dated_values
    alpha = 2 / (periods + 1)
    out: list[tuple[date, float]] = []
    prev = dated_values[0][1]
    for d, v in dated_values:
        prev = alpha * v + (1 - alpha) * prev
        out.append((d, prev))
    return out


@dataclass(frozen=True, slots=True)
class RotationPoint:
    trading_date: date
    rs_ratio: float
    rs_momentum: float | None


@dataclass(frozen=True, slots=True)
class SectorRotation:
    sector: str
    quadrant: str | None
    rs_ratio: float | None
    rs_momentum: float | None
    member_count: int
    trail: list[RotationPoint]
    crossed: bool = False


@dataclass(frozen=True, slots=True)
class SectorRotationResult:
    asof: date | None
    window_sessions: int
    momentum_sessions: int
    benchmark: str
    level: str
    formula: str
    sectors: list[SectorRotation]


def _quadrant(ratio: float | None, momentum: float | None) -> str | None:
    if ratio is None or momentum is None:
        return None
    if ratio > 100 and momentum > 0:
        return "leading"
    if ratio > 100 and momentum <= 0:
        return "weakening"
    if ratio <= 100 and momentum <= 0:
        return "lagging"
    return "improving"


class SectorRotationService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def rotation(
        self,
        *,
        window_sessions: int = 60,
        momentum_sessions: int = 10,
        trail_points: int = 15,
        ema_periods: int = 14,
        interval: str = INTERVAL_DAILY,
        benchmark: str = BENCHMARK_KEY,
        level: str = LEVEL_SECTOR,
    ) -> SectorRotationResult:
        if benchmark not in BENCHMARK_KEYS:
            benchmark = BENCHMARK_KEY
        if level not in LEVELS:
            level = LEVEL_SECTOR
        if interval not in INTERVALS:
            interval = INTERVAL_DAILY
        formula = _formula(benchmark, ema_periods, interval)

        rows = (
            await self._session.execute(
                select(SectorIndexModel.sector, SectorIndexModel.trading_date, SectorIndexModel.index_value)
                .where(SectorIndexModel.level == level)
                .order_by(SectorIndexModel.trading_date.asc())
            )
        ).all()
        bench_rows = (
            await self._session.execute(
                select(SectorIndexModel.trading_date, SectorIndexModel.index_value)
                .where(SectorIndexModel.level == LEVEL_BENCHMARK)
                .where(SectorIndexModel.sector == benchmark)
                .order_by(SectorIndexModel.trading_date.asc())
            )
        ).all()
        if not rows or not bench_rows:
            return SectorRotationResult(
                asof=None, window_sessions=window_sessions, momentum_sessions=momentum_sessions,
                benchmark=benchmark, level=level, formula=formula, sectors=[],
            )

        by_group: dict[str, list[tuple[date, float]]] = {}
        for name, d, val in rows:
            by_group.setdefault(name, []).append((d, float(val)))

        member_counts = (
            await self._session.execute(
                select(SectorIndexModel.sector, SectorIndexModel.member_count)
                .where(SectorIndexModel.level == level)
                .where(SectorIndexModel.trading_date == bench_rows[-1][0])
            )
        ).all()
        member_count_map = {s: c for s, c in member_counts}

        return self._assemble(
            by_group=by_group,
            bench=[(d, float(val)) for d, val in bench_rows],
            member_count_map=member_count_map,
            window_sessions=window_sessions,
            momentum_sessions=momentum_sessions,
            trail_points=trail_points,
            ema_periods=ema_periods,
            interval=interval,
            benchmark=benchmark,
            level=level,
            formula=formula,
        )

    async def rotation_stocks(
        self,
        *,
        parent: str,
        parent_level: str = LEVEL_SECTOR,
        window_sessions: int = 60,
        momentum_sessions: int = 10,
        trail_points: int = 15,
        ema_periods: int = 14,
        interval: str = INTERVAL_DAILY,
        benchmark: str = BENCHMARK_KEY,
    ) -> SectorRotationResult:
        """RS-Ratio/RS-Momentum per individual stock within one sector or industry.

        Unlike sector/industry level, stocks don't need a synthetic index —
        each stock's own daily_prices x adj_factor series is already a valid
        RS-Ratio numerator, so this reads DailyPriceModel directly rather than
        sector_index_daily.
        """
        if benchmark not in BENCHMARK_KEYS:
            benchmark = BENCHMARK_KEY
        if parent_level not in LEVELS:
            parent_level = LEVEL_SECTOR
        if interval not in INTERVALS:
            interval = INTERVAL_DAILY
        formula = _formula(benchmark, ema_periods, interval)

        tax = get_nse_taxonomy()
        meta_rows = (
            await self._session.execute(
                select(SymbolModel.id, SymbolModel.symbol, SymbolMetaModel.sector)
                .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
                .where(SymbolMetaModel.sector.is_not(None))
            )
        ).all()
        if parent_level == LEVEL_SECTOR:
            symbol_map = {
                sid: sym for sid, sym, screener_sector in meta_rows
                if tax.sector_for_industry(screener_sector) == parent
            }
        else:
            symbol_map = {sid: sym for sid, sym, screener_sector in meta_rows if screener_sector == parent}

        bench_rows = (
            await self._session.execute(
                select(SectorIndexModel.trading_date, SectorIndexModel.index_value)
                .where(SectorIndexModel.level == LEVEL_BENCHMARK)
                .where(SectorIndexModel.sector == benchmark)
                .order_by(SectorIndexModel.trading_date.asc())
            )
        ).all()
        if not symbol_map or not bench_rows:
            return SectorRotationResult(
                asof=None, window_sessions=window_sessions, momentum_sessions=momentum_sessions,
                benchmark=benchmark, level=LEVEL_STOCK, formula=formula, sectors=[],
            )

        price_rows = (
            await self._session.execute(
                select(
                    DailyPriceModel.symbol_id,
                    DailyPriceModel.trading_date,
                    DailyPriceModel.close,
                    DailyPriceModel.adj_factor,
                ).where(DailyPriceModel.symbol_id.in_(set(symbol_map)))
            )
        ).all()
        by_group: dict[str, list[tuple[date, float]]] = {}
        for sid, d, close, adj in price_rows:
            sym = symbol_map[sid]
            by_group.setdefault(sym, []).append((d, float(close) * float(adj or 1)))

        member_count_map = {sym: 1 for sym in symbol_map.values()}

        return self._assemble(
            by_group=by_group,
            bench=[(d, float(val)) for d, val in bench_rows],
            member_count_map=member_count_map,
            window_sessions=window_sessions,
            momentum_sessions=momentum_sessions,
            trail_points=trail_points,
            ema_periods=ema_periods,
            interval=interval,
            benchmark=benchmark,
            level=LEVEL_STOCK,
            formula=formula,
        )

    def _assemble(
        self,
        *,
        by_group: dict[str, list[tuple[date, float]]],
        bench: list[tuple[date, float]],
        member_count_map: dict[str, int],
        window_sessions: int,
        momentum_sessions: int,
        trail_points: int,
        ema_periods: int,
        interval: str,
        benchmark: str,
        level: str,
        formula: str,
    ) -> SectorRotationResult:
        bench = _resample(bench, interval)
        by_group = {name: _resample(series, interval) for name, series in by_group.items()}
        bench_map = dict(bench[-window_sessions:])
        window_dates = [d for d, _ in bench[-window_sessions:]]
        if len(window_dates) < momentum_sessions + 2:
            momentum_sessions = max(1, len(window_dates) - 2)
        start_date = window_dates[0]
        asof = window_dates[-1]

        out: list[SectorRotation] = []
        for name, series in by_group.items():
            s_map = dict(series)
            bench_start = bench_map.get(start_date)
            sec_start = s_map.get(start_date)
            if not bench_start or not sec_start:
                continue
            ratio_start = sec_start / bench_start

            trail: list[RotationPoint] = []
            rs_ratios: dict[date, float] = {}
            for d in window_dates:
                sv, bv = s_map.get(d), bench_map.get(d)
                if sv is None or bv is None:
                    continue
                rs_ratios[d] = 100 * (sv / bv) / ratio_start

            dated = _ema(sorted(rs_ratios.items()), ema_periods)
            for i, (d, ratio) in enumerate(dated):
                momentum = None
                if i >= momentum_sessions:
                    prior = dated[i - momentum_sessions][1]
                    momentum = ratio - prior
                trail.append(RotationPoint(trading_date=d, rs_ratio=ratio, rs_momentum=momentum))

            tail = trail[-trail_points:] if trail else []
            latest = tail[-1] if tail else None
            latest_quadrant = _quadrant(latest.rs_ratio, latest.rs_momentum) if latest else None
            crossed = False
            if latest_quadrant is not None and len(trail) >= 2:
                prior_point = trail[-2]
                prior_quadrant = _quadrant(prior_point.rs_ratio, prior_point.rs_momentum)
                crossed = prior_quadrant is not None and prior_quadrant != latest_quadrant
            out.append(
                SectorRotation(
                    sector=name,
                    quadrant=latest_quadrant,
                    rs_ratio=latest.rs_ratio if latest else None,
                    rs_momentum=latest.rs_momentum if latest else None,
                    member_count=member_count_map.get(name, 0),
                    trail=tail,
                    crossed=crossed,
                )
            )

        out.sort(key=lambda r: (r.rs_ratio is None, -(r.rs_ratio or 0)))
        return SectorRotationResult(
            asof=asof, window_sessions=window_sessions, momentum_sessions=momentum_sessions,
            benchmark=benchmark, level=level, formula=formula, sectors=out,
        )
