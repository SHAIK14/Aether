"""Custom scan: groups of clauses (ALL/ANY), AND across groups. No mystery scores."""

from __future__ import annotations

import hashlib
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache_get, cache_set

from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    DailyPriceModel,
    FnoDailyModel,
    FundamentalsPeriodModel,
    InsiderTradeModel,
    ShareholdingPeriodModel,
    ShariahScreenModel,
    SymbolMetaModel,
    SymbolModel,
)

CLAUSE_IDS = frozenset(
    {
        "rs_min",
        "rs_max",
        "above_sma50",
        "above_sma150",
        "above_sma200",
        "ma_stack",
        "trend_stack",
        "updown_vol_ratio_min",
        "no_demand",
        "no_supply",
        "pocket_pivot",
        "buyable_gap_up",
        "bb_squeeze",
        "vs_sma50_min",
        "vs_sma200_min",
        "near_52w",
        "near_52w_low",
        "mcap_min",
        "mcap_max",
        "pe_max",
        "pb_max",
        "yield_min",
        "price_min",
        "price_max",
        "chg_1d_min",
        "chg_1d_max",
        "chg_1w_min",
        "chg_1w_max",
        "chg_1m_min",
        "chg_1m_max",
        "chg_3m_min",
        "chg_6m_min",
        "vol_min",
        "rvol_min",
        "tv_min",
        "adr_min",
        "above_ema20",
        "new_52w",
        "beta_max",
        "peer_rank_max",
        "sector_has",
        "industry_has",
        "sector_eq",
        "industry_eq",
        "sales_yoy_min",
        "sales_qoq_min",
        "pat_yoy_min",
        "pat_qoq_min",
        "eps_yoy_min",
        "opm_min",
        "roe_min",
        "roce_min",
        "de_max",
        "pat_pos_n",
        "sales_up_n",
        "fcf_pos",
        "ret",
        "band",
        "growth",
        "streak",
        "gap_min",
        "tv20_min",
        "above_ema50",
        "no_circuit",
        "peg_max",
        "latest_q",
        "turnaround",
        "accel_sales",
        "accel_eps",
        "accel_opm",
        "year_eps_up",
        "sales_cagr_min",
        "opm_ttm_min",
        "delivery_pct_min",
        "deliv_avg_min",
        "deliv_ratio_min",
        "mcap_div_max",
        "acc_dis_min",
        "is_fno",
        "pledge_pct_max",
        "public_pct_max",
        "pcr_min",
        "pcr_max",
        "fno_ban",
        "inst_qoq_min",
        "insider_net_90d_min",
        "insider_cluster_min",
        "adr_max",
        "rollover_pct_min",
        "max_pain_dist_pct_max",
        "fii_holder_min",
        "dii_holder_min",
        "sma150_rising",
        "vs_sma150_max",
        "vcp_ready",
        "vcp_contractions_min",
        "stage2_breakout_recent",
        "rs_1m_min",
        "rs_chg_1m_min",
        "rs_line_high",
        "rs_line_leads",
        "ext_atr_max",
        "bursts_3m_min",
        "down_capture_max",
        "shariah",
        "group_hot_min",
        "order_pct_min",
        "order_book_years_min",
        "ma",
        # News engine events (point in time: only events published by the scan date).
        "ev_order_large_30d",
        "ev_promoter_buy_30d",
        "ev_insider_buy_30d",
        "ev_rating_up_90d",
        "ev_results_good",
        "ev_results_soon",
        "ev_index_add_60d",
        "ev_fund_raise_30d",
        "ev_capacity_90d",
        "ev_approval_90d",
        "ev_no_bad_news_30d",
        "ev_story_priority_7d_min",
        "ev_lockin_soon",
    }
)


def _d(v) -> Decimal | None:
    if v is None:
        return None
    return Decimal(str(v))


def _yoy(now: Decimal | None, then: Decimal | None) -> Decimal | None:
    if now is None or then is None or then == 0:
        return None
    return (now / then) - Decimal(1)


_MIN_SALES_CR = Decimal("1")


def _opm(sales: Decimal | None, op: Decimal | None) -> Decimal | None:
    # Below ~₹1 Cr quarterly sales, op/sales is numerically unstable — undefined,
    # not just small. See earnings_calendar_service._opm for the same fix.
    if sales is None or op is None or abs(sales) < _MIN_SALES_CR:
        return None
    return (op / sales) * Decimal("100")


def _roe(pat: Decimal | None, eq: Decimal | None) -> Decimal | None:
    if pat is None or eq is None or eq == 0:
        return None
    return (pat / eq) * Decimal("100")


def _roce(ebit: Decimal | None, eq: Decimal | None, debt: Decimal | None, cash: Decimal | None) -> Decimal | None:
    if ebit is None:
        return None
    cap = (eq or Decimal(0)) + (debt or Decimal(0)) - (cash or Decimal(0))
    if cap <= 0:
        return None
    return (ebit / cap) * Decimal("100")


def _de(debt: Decimal | None, eq: Decimal | None) -> Decimal | None:
    if debt is None or eq is None or eq == 0:
        return None
    return debt / eq


def _ret(now: Decimal | None, then: Decimal | None) -> Decimal | None:
    if now is None or then is None or then == 0:
        return None
    return ((now / then) - Decimal(1)) * Decimal("100")


@dataclass(slots=True)
class ScanClause:
    id: str
    value: float | int | bool | str | None = None


@dataclass(slots=True)
class ScanGroup:
    mode: str  # all | any
    clauses: list[ScanClause] = field(default_factory=list)


@dataclass(slots=True)
class ScanHit:
    symbol: str
    name: str
    sector: str | None
    industry: str | None
    close: Decimal | None
    change_pct: Decimal | None
    chg_1w: Decimal | None
    chg_1m: Decimal | None
    chg_3m: Decimal | None
    chg_6m: Decimal | None
    rs_rating: int | None
    pct_from_52w: Decimal | None
    market_cap_cr: Decimal | None
    trailing_pe: Decimal | None
    volume: int | None
    rvol: Decimal | None
    tv_cr: Decimal | None
    adr: Decimal | None
    beta: Decimal | None
    peer_rank: int | None
    above_sma50: bool | None
    above_sma150: bool | None
    above_sma200: bool | None
    above_ema20: bool | None
    sales_yoy: Decimal | None
    pat_yoy: Decimal | None
    opm_pct: Decimal | None
    roe: Decimal | None
    roce: Decimal | None
    de: Decimal | None
    delivery_pct: Decimal | None = None
    deliv_avg_pct: Decimal | None = None
    deliv_ratio: Decimal | None = None
    mcap_divergence_pct: Decimal | None = None
    acc_dis: str | None = None
    is_fno: bool | None = None
    promoter_pledge_pct: Decimal | None = None
    public_pct: Decimal | None = None
    pcr: Decimal | None = None
    fno_ban: bool | None = None
    inst_qoq_pp: Decimal | None = None
    insider_net_90d_cr: Decimal | None = None
    rollover_pct: Decimal | None = None
    max_pain_strike: Decimal | None = None
    fii_holder_count: int | None = None
    dii_holder_count: int | None = None
    insider_cluster_count: int = 0
    trend_stack: bool | None = None
    updown_vol_ratio: Decimal | None = None
    atr14: Decimal | None = None
    no_demand: bool = False
    no_supply: bool = False
    pocket_pivot: bool = False
    buyable_gap_up: bool = False
    bb_width_pct: Decimal | None = None
    bb_squeeze: bool = False
    atr_pct: Decimal | None = None
    sma150_rising: bool = False
    vcp_contractions: int = 0
    vcp_ready: bool = False
    stage2_breakout_recent: bool = False
    stage2_days_since: int | None = None
    rs_1m: int | None = None
    rs_chg_1m: int | None = None
    rs_line_high: bool = False
    rs_line_leads: bool = False
    ext_atr: Decimal | None = None
    bursts_3m: int | None = None
    days_since_burst: int | None = None
    run_pct: Decimal | None = None
    down_capture: Decimal | None = None
    fuel_state: str | None = None
    shariah_tasis: str | None = None
    shariah_aaoifi: str | None = None
    group_hot_pct: Decimal | None = None
    order_pct: Decimal | None = None
    order_book_years: Decimal | None = None
    story: str | None = None  # the news engine's top story of the last 30 days
    story_priority: int | None = None  # highest story priority in the last 7 days
    conviction_5d: Decimal | None = None
    conviction_22d: Decimal | None = None
    conviction_accel: bool = False


@dataclass(slots=True)
class ScanSlice:
    name: str
    count: int
    sector: str | None = None


class _CompareSyms(BaseModel):
    """Redis payload: the symbol set that matched a clause set at a past
    metrics snapshot. Immutable history -> safe to cache indefinitely."""

    symbols: list[str]


@dataclass(slots=True)
class ScanResult:
    asof: date | None
    universe: int
    hit_count: int
    shown: int
    windows: dict[str, date | None] = field(default_factory=dict)
    sectors: list[ScanSlice] = field(default_factory=list)
    industries: list[ScanSlice] = field(default_factory=list)
    rows: list[ScanHit] = field(default_factory=list)
    # stocks that newly entered the screen vs `compare_asof` -- only when
    # run() got compare_sessions_back
    compare_asof: date | None = None
    entered: list[ScanHit] = field(default_factory=list)


class ScannerService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def taxonomy(self) -> tuple[list[str], list[tuple[str, str]]]:
        rows = (
            await self._session.execute(
                select(SymbolMetaModel.sector, SymbolMetaModel.industry).where(
                    (SymbolMetaModel.sector.is_not(None)) | (SymbolMetaModel.industry.is_not(None))
                )
            )
        ).all()
        sectors = sorted({r.sector for r in rows if r.sector})
        pairs = sorted({(r.industry, r.sector or "") for r in rows if r.industry})
        return sectors, list(pairs)

    async def run(
        self,
        groups: list[ScanGroup],
        *,
        limit: int = 200,
        index: str | None = None,
        compare_sessions_back: int | None = None,
    ) -> ScanResult:
        flat = [c for g in groups for c in g.clauses]
        bad = [c.id for c in flat if c.id not in CLAUSE_IDS]
        if bad:
            raise ValueError(f"unknown clause: {', '.join(bad)}")

        # All metrics snapshots, newest first. daily_metrics carries only a
        # rolling ~3 weeks, so the entered/exited compare is clamped to the
        # oldest snapshot we actually have.
        dates = (
            await self._session.execute(
                select(DailyMetricsModel.asof_date).distinct().order_by(DailyMetricsModel.asof_date.desc())
            )
        ).scalars().all()
        if not dates:
            return ScanResult(asof=None, universe=0, hit_count=0, shown=0, windows={})
        asof = dates[0]

        index_ids: set[UUID] | None = None
        if index:
            from app.infrastructure.persistence.models import IndexMemberModel

            index_ids = set(
                (
                    await self._session.execute(
                        select(IndexMemberModel.symbol_id).where(IndexMemberModel.code == index.upper())
                    )
                ).scalars().all()
            )
            if not index_ids:
                raise ValueError(f"unknown index universe: {index}")

        hits, universe, windows = await self._run_at(asof, groups, index_ids)
        hits.sort(key=lambda h: (-(h.rs_rating or -1), h.symbol))

        compare_asof: date | None = None
        entered: list[ScanHit] = []
        if compare_sessions_back and compare_sessions_back > 0 and len(dates) > 1:
            compare_asof = dates[min(compare_sessions_back, len(dates) - 1)]
            # The compare snapshot + clause set is immutable history. Cache the
            # matched symbol set so toggling the "NEW" lens isn't a permanent
            # 2x scan cost -- only the first run for a given screen pays it.
            gkey = hashlib.sha1(
                "|".join(
                    f"{g.mode}:" + ",".join(f"{c.id}={c.value}" for c in g.clauses) for g in groups
                ).encode()
            ).hexdigest()[:16]
            ckey = f"aether:v1:scan_prev:{compare_asof}:{index or '-'}:{gkey}"
            cached_syms = await cache_get(ckey, _CompareSyms)
            if cached_syms is not None:
                prev_syms = set(cached_syms.symbols)
            else:
                prev_hits, _, _ = await self._run_at(compare_asof, groups, index_ids)
                prev_syms = {h.symbol for h in prev_hits}
                await cache_set(ckey, _CompareSyms(symbols=sorted(prev_syms)))
            entered = [h for h in hits if h.symbol not in prev_syms]

        sec = Counter(h.sector or "Unmapped" for h in hits)
        ind = Counter((h.industry or "Unmapped", h.sector or "Unmapped") for h in hits)
        return ScanResult(
            asof=asof,
            universe=universe,
            hit_count=len(hits),
            shown=min(len(hits), limit),
            windows=windows,
            sectors=[ScanSlice(name=k, count=n) for k, n in sec.most_common(16)],
            industries=[ScanSlice(name=k[0], sector=k[1], count=n) for k, n in ind.most_common(16)],
            rows=hits[:limit],
            compare_asof=compare_asof,
            entered=entered[:limit],
        )

    async def _run_at(
        self,
        asof: date,
        groups: list[ScanGroup],
        index_ids: set[UUID] | None,
    ) -> tuple[list[ScanHit], int, dict[str, date | None]]:
        """Evaluate the clause set against one metrics snapshot. `row` fields
        (returns, RS, RVOL, SMAs, mcap, 52w) are as-of `asof`; the prints /
        shareholding / F&O / insider `feat` fields are always latest -- fine
        for the common entered/exited diff, a known caveat for clauses keyed
        off those few flags."""
        base, windows = await self._universe(asof)
        if index_ids is not None:
            base = [(sid, row) for sid, row in base if sid in index_ids]
        sids = {sid for sid, _ in base}
        prints = await self._prints(sids)
        shp = await self._shp(sids)
        fno = await self._fno(sids)
        insider = await self._insider(sids)
        hits: list[ScanHit] = []
        for sid, row in base:
            feat = {**prints.get(sid, {}), **shp.get(sid, {}), **fno.get(sid, {}), **insider.get(sid, {})}
            if groups_match(groups, row, feat):
                hits.append(_hit(row, feat))
        return hits, len(base), windows

    async def universe_rows(self, asof: date) -> tuple[list[tuple[UUID, dict]], dict[str, date | None]]:
        """Public entry point for other services (e.g. group_rotation_service.py)
        that want the same per-stock computation the scanner uses -- correct
        adj_factor handling, RS, RVOL, multi-window returns -- without going
        through scan clause matching. One source of truth for "what did this
        stock do," rather than a second slightly-different aggregator."""
        return await self._universe(asof)

    async def close_map(self, day: date | None) -> dict[UUID, Decimal]:
        """Public wrapper around _close_map for the same reuse reason."""
        return await self._close_map(day)

    async def _on_or_before(self, target: date) -> date | None:
        return (
            await self._session.execute(
                select(func.max(DailyPriceModel.trading_date)).where(DailyPriceModel.trading_date <= target)
            )
        ).scalar_one_or_none()

    async def _close_map(self, day: date | None) -> dict[UUID, Decimal]:
        if day is None:
            return {}
        rows = (
            await self._session.execute(
                select(DailyPriceModel.symbol_id, (DailyPriceModel.close * DailyPriceModel.adj_factor)).where(
                    DailyPriceModel.trading_date == day
                )
            )
        ).all()
        return {sid: _d(px) for sid, px in rows if _d(px) is not None}  # type: ignore[misc]

    async def _session_back(self, asof: date, n: int) -> date | None:
        rows = (
            await self._session.execute(
                select(DailyPriceModel.trading_date)
                .where(DailyPriceModel.trading_date <= asof)
                .distinct()
                .order_by(DailyPriceModel.trading_date.desc())
                .limit(n + 1)
            )
        ).scalars().all()
        return rows[n] if len(rows) > n else None

    async def _universe(self, asof: date) -> tuple[list[tuple[UUID, dict]], dict[str, date | None]]:
        start = asof - timedelta(days=365)
        # Conviction score cutoffs — 22 and 5 trading sessions back.
        conv_d22 = await self._session_back(asof, 22)
        conv_d5 = await self._session_back(asof, 5)
        w_day = await self._session_back(asof, 5)
        m_day = await self._session_back(asof, 21)
        m3_day = await self._session_back(asof, 63)
        m6_day = await self._session_back(asof, 126)
        y_day = await self._session_back(asof, 252)
        close_w = await self._close_map(w_day)
        close_m = await self._close_map(m_day)
        close_3 = await self._close_map(m3_day)
        close_6 = await self._close_map(m6_day)
        close_y = await self._close_map(y_day)
        windows = {"1w": w_day, "1m": m_day, "3m": m3_day, "6m": m6_day, "1y": y_day}
        hilo = (
            select(
                DailyPriceModel.symbol_id.label("sid"),
                func.max(DailyPriceModel.high * DailyPriceModel.adj_factor).label("h52"),
                func.min(DailyPriceModel.low * DailyPriceModel.adj_factor).label("l52"),
            )
            .where(DailyPriceModel.trading_date >= start)
            .where(DailyPriceModel.trading_date <= asof)
            .group_by(DailyPriceModel.symbol_id)
        ).subquery()
        vol20 = (
            select(
                DailyPriceModel.symbol_id.label("sid"),
                func.avg(DailyPriceModel.volume).label("v20"),
                func.avg(
                    (DailyPriceModel.high - DailyPriceModel.low)
                    / func.nullif(DailyPriceModel.close, 0)
                    * 100
                ).label("adr"),
                func.avg(DailyPriceModel.close * DailyPriceModel.volume / 10_000_000).label("tv20"),
                # ~1-month average deliverable %, for Momentum Movers'
                # "delivery-backed" variant.
                func.avg(DailyPriceModel.delivery_pct).label("dlv20"),
            )
            .where(DailyPriceModel.trading_date >= asof - timedelta(days=40))
            .where(DailyPriceModel.trading_date <= asof)
            .group_by(DailyPriceModel.symbol_id)
        ).subquery()
        # ~3-month baseline deliverable % -- the stock's own norm, so the diff
        # (dlv20 / dlv90) shows delivery *elevated vs its usual*, which is a
        # stronger accumulation read than an absolute level.
        dlv90 = (
            select(
                DailyPriceModel.symbol_id.label("sid"),
                func.avg(DailyPriceModel.delivery_pct).label("d90"),
            )
            .where(DailyPriceModel.trading_date >= asof - timedelta(days=130))
            .where(DailyPriceModel.trading_date <= asof)
            .where(DailyPriceModel.delivery_pct.isnot(None))
            .group_by(DailyPriceModel.symbol_id)
        ).subquery()
        # Per-stock Conviction Score — same transparent formula as Sector
        # Indices / Rotation Groups (sector_overview_service._conviction_score),
        # single-stock case: sum over the trailing N sessions of
        #   session_return_% x day's volume / N-session average volume
        # = SUM(change_pct * volume) / AVG(volume) over that window.
        conv = None
        if conv_d22 is not None:
            conv = (
                select(
                    DailyPriceModel.symbol_id.label("sid"),
                    (
                        func.sum(DailyPriceModel.change_pct * DailyPriceModel.volume)
                        / func.nullif(func.avg(DailyPriceModel.volume), 0)
                    ).label("c22"),
                    (
                        func.sum(DailyPriceModel.change_pct * DailyPriceModel.volume).filter(
                            DailyPriceModel.trading_date > conv_d5
                        )
                        / func.nullif(
                            func.avg(DailyPriceModel.volume).filter(DailyPriceModel.trading_date > conv_d5),
                            0,
                        )
                    ).label("c5"),
                )
                .where(DailyPriceModel.trading_date > conv_d22)
                .where(DailyPriceModel.trading_date <= asof)
                .where(DailyPriceModel.change_pct.isnot(None))
                .group_by(DailyPriceModel.symbol_id)
            ).subquery()
        stmt = (
            select(
                SymbolModel.id,
                SymbolModel.symbol,
                SymbolModel.name,
                SymbolMetaModel.sector,
                SymbolMetaModel.industry,
                SymbolMetaModel.market_cap_cr,
                SymbolMetaModel.trailing_pe,
                SymbolMetaModel.price_to_book,
                SymbolMetaModel.dividend_yield,
                SymbolMetaModel.beta,
                SymbolMetaModel.float_shares,
                SymbolMetaModel.shares_outstanding,
                SymbolMetaModel.mcap_divergence_pct,
                SymbolMetaModel.is_fno,
                DailyMetricsModel.close,
                DailyMetricsModel.rs_rating,
                DailyMetricsModel.peer_rank,
                DailyMetricsModel.ema_20,
                DailyMetricsModel.ema_50,
                DailyMetricsModel.sma_50,
                DailyMetricsModel.sma_150,
                DailyMetricsModel.sma_200,
                DailyMetricsModel.updown_vol_ratio_50,
                DailyMetricsModel.atr14,
                DailyMetricsModel.no_demand,
                DailyMetricsModel.no_supply,
                DailyMetricsModel.pocket_pivot,
                DailyMetricsModel.buyable_gap_up,
                DailyMetricsModel.bb_width_pct,
                DailyMetricsModel.bb_squeeze,
                DailyMetricsModel.sma150_rising,
                DailyMetricsModel.vcp_contractions,
                DailyMetricsModel.vcp_ready,
                DailyMetricsModel.stage2_breakout_recent,
                DailyMetricsModel.stage2_days_since,
                DailyMetricsModel.rs_1m,
                DailyMetricsModel.rs_chg_1m,
                DailyMetricsModel.rs_line_high,
                DailyMetricsModel.rs_line_leads,
                DailyMetricsModel.ext_atr,
                DailyMetricsModel.bursts_3m,
                DailyMetricsModel.days_since_burst,
                DailyMetricsModel.run_pct,
                DailyMetricsModel.down_capture,
                DailyMetricsModel.acc_dis,
                DailyPriceModel.change_pct,
                DailyPriceModel.volume,
                DailyPriceModel.open,
                DailyPriceModel.prev_close,
                DailyPriceModel.delivery_pct,
                ShariahScreenModel.tasis_status,
                ShariahScreenModel.aaoifi_status,
                hilo.c.h52,
                hilo.c.l52,
                vol20.c.v20,
                vol20.c.adr,
                vol20.c.tv20,
                vol20.c.dlv20,
                dlv90.c.d90,
            )
            .join(DailyMetricsModel, DailyMetricsModel.symbol_id == SymbolModel.id)
            .outerjoin(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .outerjoin(
                DailyPriceModel,
                (DailyPriceModel.symbol_id == SymbolModel.id)
                & (DailyPriceModel.trading_date == asof),
            )
            .outerjoin(ShariahScreenModel, ShariahScreenModel.symbol_id == SymbolModel.id)
            .outerjoin(hilo, hilo.c.sid == SymbolModel.id)
            .outerjoin(vol20, vol20.c.sid == SymbolModel.id)
            .outerjoin(dlv90, dlv90.c.sid == SymbolModel.id)
            .where(DailyMetricsModel.asof_date == asof)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolModel.series == "EQ")
        )
        if conv is not None:
            stmt = stmt.add_columns(conv.c.c5, conv.c.c22).outerjoin(
                conv, conv.c.sid == SymbolModel.id
            )
        group_hot = await self._group_hot(asof)
        orders = await self._recent_orders(asof)
        books = await self._order_books()
        events = await self._events(asof)
        out: list[tuple[UUID, dict]] = []
        for r in (await self._session.execute(stmt)).all():
            close = _d(r.close)
            h52 = _d(r.h52)
            l52 = _d(r.l52)
            sma50 = _d(r.sma_50)
            sma150 = _d(r.sma_150)
            sma200 = _d(r.sma_200)
            ema20 = _d(r.ema_20)
            ema50 = _d(r.ema_50)
            vol = int(r.volume) if r.volume is not None else None
            v20 = _d(r.v20)
            rvol = None
            if vol is not None and v20 not in (None, Decimal(0)):
                rvol = Decimal(vol) / v20
            tv = (close * Decimal(vol) / Decimal("10000000")) if close is not None and vol is not None else None
            opx, prev = _d(r.open), _d(r.prev_close)
            gap = _ret(opx, prev)
            flt, so = r.float_shares, r.shares_outstanding
            float_pct = None
            if flt is not None and so not in (None, 0):
                float_pct = Decimal(flt) / Decimal(so) * Decimal("100")
            pct52 = (close / h52 - Decimal(1)) * Decimal("100") if close and h52 else None
            pct52l = (close / l52 - Decimal(1)) * Decimal("100") if close and l52 else None
            vs50 = ((close / sma50) - Decimal(1)) * Decimal("100") if close and sma50 else None
            vs200 = ((close / sma200) - Decimal(1)) * Decimal("100") if close and sma200 else None
            above150 = (close > sma150) if close is not None and sma150 is not None else None
            stack_50_150_200 = (
                (sma50 > sma150 > sma200) if sma50 is not None and sma150 is not None and sma200 is not None else None
            )
            vs150 = ((close / sma150) - Decimal(1)) * Decimal("100") if close and sma150 else None
            conv5 = _d(getattr(r, "c5", None))
            conv22 = _d(getattr(r, "c22", None))
            conv_accel = (
                conv5 is not None
                and conv22 is not None
                and (conv5 / Decimal(5)) > (conv22 / Decimal(22))
            )
            dlv20 = _d(getattr(r, "dlv20", None))
            dlv90 = _d(getattr(r, "d90", None))
            dlv_ratio = (
                (dlv20 / dlv90) if dlv20 is not None and dlv90 not in (None, Decimal(0)) else None
            )
            out.append(
                (
                    r.id,
                    {
                        "asof": asof,
                        "symbol": r.symbol,
                        "name": r.name,
                        "sector": r.sector,
                        "industry": r.industry,
                        "mcap": _d(r.market_cap_cr),
                        "pe": _d(r.trailing_pe),
                        "pb": _d(r.price_to_book),
                        "yield": _d(r.dividend_yield),
                        "beta": _d(r.beta),
                        "peer": r.peer_rank,
                        "close": close,
                        "rs": r.rs_rating,
                        "chg": _d(r.change_pct),
                        "chg_w": _ret(close, close_w.get(r.id)),
                        "chg_m": _ret(close, close_m.get(r.id)),
                        "chg_3": _ret(close, close_3.get(r.id)),
                        "chg_6": _ret(close, close_6.get(r.id)),
                        "chg_y": _ret(close, close_y.get(r.id)),
                        "pct52": pct52,
                        "pct52l": pct52l,
                        "vs50": vs50,
                        "vs200": vs200,
                        "vs150": vs150,
                        "vs20": ((close / ema20) - Decimal(1)) * Decimal("100") if close and ema20 else None,
                        "vs_ema50": ((close / ema50) - Decimal(1)) * Decimal("100") if close and ema50 else None,
                        "sma150": sma150,
                        "sma150_rising": bool(r.sma150_rising) if r.sma150_rising is not None else False,
                        "vcp_contractions": r.vcp_contractions or 0,
                        "vcp_ready": bool(r.vcp_ready) if r.vcp_ready is not None else False,
                        "stage2_breakout_recent": (
                            bool(r.stage2_breakout_recent) if r.stage2_breakout_recent is not None else False
                        ),
                        "stage2_days_since": r.stage2_days_since,
                        "rs_1m": r.rs_1m,
                        "rs_chg_1m": r.rs_chg_1m,
                        "rs_line_high": bool(r.rs_line_high),
                        "rs_line_leads": bool(r.rs_line_leads),
                        "ext_atr": _d(r.ext_atr),
                        "bursts_3m": r.bursts_3m,
                        "days_since_burst": r.days_since_burst,
                        "run_pct": _d(r.run_pct),
                        "down_capture": _d(r.down_capture),
                        "fuel_state": _fuel_state(r),
                        "group_hot_pct": group_hot.get(r.industry),
                        "order_pct": orders.get(r.id),
                        "order_book_years": books.get(r.id),
                        "ev": events.get(r.id, {}),
                        "shariah_tasis": r.tasis_status,
                        "shariah_aaoifi": r.aaoifi_status,
                        "updown_vol_ratio": _d(r.updown_vol_ratio_50),
                        "atr14": _d(r.atr14),
                        "atr_pct": (
                            (_d(r.atr14) / close * 100) if r.atr14 is not None and close else None
                        ),
                        "no_demand": bool(r.no_demand) if r.no_demand is not None else False,
                        "no_supply": bool(r.no_supply) if r.no_supply is not None else False,
                        "pocket_pivot": bool(r.pocket_pivot) if r.pocket_pivot is not None else False,
                        "buyable_gap_up": bool(r.buyable_gap_up) if r.buyable_gap_up is not None else False,
                        "bb_width_pct": _d(r.bb_width_pct),
                        "bb_squeeze": bool(r.bb_squeeze) if r.bb_squeeze is not None else False,
                        "vol": vol,
                        "avg_vol20": int(v20) if v20 is not None else None,
                        "rvol": rvol,
                        "tv": tv,
                        "tv20": _d(r.tv20),
                        "adr": _d(r.adr),
                        "gap": gap,
                        "float_pct": float_pct,
                        "above20": close is not None and ema20 is not None and close > ema20,
                        "above_ema50": close is not None and ema50 is not None and close > ema50,
                        "above50": close is not None and sma50 is not None and close > sma50,
                        "above150": above150,
                        "above200": close is not None and sma200 is not None and close > sma200,
                        "trend_stack": stack_50_150_200,
                        "new52": close is not None and h52 is not None and close >= h52,
                        "stack": (
                            ema20 is not None
                            and ema50 is not None
                            and sma200 is not None
                            and ema20 >= ema50 >= sma200
                        ),
                        "deliv": _d(r.delivery_pct),
                        "deliv_avg": dlv20,
                        "deliv_ratio": dlv_ratio,
                        "mcap_div": _d(r.mcap_divergence_pct),
                        "acc_dis": r.acc_dis,
                        "is_fno": bool(r.is_fno) if r.is_fno is not None else False,
                        "conviction_5d": conv5,
                        "conviction_22d": conv22,
                        "conviction_accel": conv_accel,
                    },
                )
            )
        return out, windows

    async def _order_books(self) -> dict[UUID, Decimal]:
        """symbol -> order book stated on the latest concall (last 200 days),
        as years of current yearly sales."""
        rows = (
            await self._session.execute(
                text(
                    """
                    SELECT DISTINCT ON (d.symbol_id) d.symbol_id,
                           round(d.order_book_cr / ys.sales_cr, 1) AS years
                    FROM corp_documents d
                    JOIN LATERAL (
                        SELECT sales_cr FROM fundamentals_period f
                        WHERE f.symbol_id = d.symbol_id AND f.period_type = 'Y' AND f.sales_cr > 0
                        ORDER BY f.period_end DESC LIMIT 1
                    ) ys ON TRUE
                    WHERE d.kind = 'transcript' AND d.order_book_cr IS NOT NULL
                      AND d.broadcast_at >= now() - interval '200 days'
                    ORDER BY d.symbol_id, d.broadcast_at DESC
                    """
                )
            )
        ).all()
        return {r.symbol_id: Decimal(str(r.years)) for r in rows}

    async def _recent_orders(self, asof: date) -> dict[UUID, Decimal]:
        """symbol -> order wins of the last 30 days as % of yearly sales.
        Only orders whose value is stated (filing text, letter or headline)."""
        rows = (
            await self._session.execute(
                text(
                    """
                    SELECT c.symbol_id, round(sum(c.value_cr) * 100.0 / ys.sales_cr, 1) AS pct
                    FROM catalysts c
                    JOIN LATERAL (
                        SELECT sales_cr FROM fundamentals_period f
                        WHERE f.symbol_id = c.symbol_id AND f.period_type = 'Y' AND f.sales_cr > 0
                        ORDER BY f.period_end DESC LIMIT 1
                    ) ys ON TRUE
                    WHERE c.tag = 'order' AND c.value_cr IS NOT NULL
                      AND c.event_date BETWEEN CAST(:asof AS date) - 30 AND CAST(:asof AS date)
                    GROUP BY c.symbol_id, ys.sales_cr
                    """
                ),
                {"asof": asof},
            )
        ).all()
        return {r.symbol_id: Decimal(str(r.pct)) for r in rows}

    async def _events(self, asof: date) -> dict[UUID, dict]:
        """News engine features per stock, as of the end of `asof` (IST): what had been
        published by then, so past-date scans and backtests stay honest."""
        try:
            rows = (
                await self._session.execute(
                    text(
                        """
                        WITH e AS (
                            SELECT symbol_id, type, direction, size_tier, priority, published_at, line,
                                   (CAST(:asof AS date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata' - published_at AS age
                            FROM ne_event
                            WHERE novelty AND symbol_id IS NOT NULL
                              AND published_at < (CAST(:asof AS date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
                              AND published_at >= (CAST(:asof AS date) - 120)::timestamp AT TIME ZONE 'Asia/Kolkata'
                        ), last_res AS (
                            SELECT DISTINCT ON (symbol_id) symbol_id, direction AS res_dir FROM e
                            WHERE type = 'results' AND age <= interval '100 days' ORDER BY symbol_id, published_at DESC
                        )
                        SELECT e.symbol_id,
                            bool_or(type = 'order_win' AND size_tier = 'large' AND age <= interval '30 days') AS order_large,
                            bool_or(type = 'promoter_buy' AND age <= interval '30 days') AS promoter_buy,
                            bool_or(type = 'insider_buy' AND age <= interval '30 days') AS insider_buy,
                            bool_or(type = 'rating_up' AND age <= interval '90 days') AS rating_up,
                            bool_or(type = 'index_change' AND direction > 0 AND age <= interval '60 days') AS index_add,
                            bool_or(type = 'fund_raise' AND age <= interval '30 days') AS fund_raise,
                            bool_or(type = 'capacity' AND age <= interval '90 days') AS capacity,
                            bool_or(type = 'approval' AND age <= interval '90 days') AS approval,
                            bool_or(direction < 0 AND priority >= 55 AND age <= interval '30 days') AS bad_news,
                            max(priority) FILTER (WHERE age <= interval '7 days') AS pri7,
                            max(lr.res_dir) AS results_dir,
                            (array_agg(line ORDER BY priority DESC, published_at DESC) FILTER (WHERE age <= interval '30 days' AND type <> 'routine'))[1] AS top_line
                        FROM e LEFT JOIN last_res lr ON lr.symbol_id = e.symbol_id
                        GROUP BY e.symbol_id
                        """
                    ),
                    {"asof": asof},
                )
            ).all()
            soon = (
                await self._session.execute(
                    text("SELECT DISTINCT symbol_id FROM board_meetings WHERE meeting_date BETWEEN :a AND CAST(:a AS date) + 7 AND purpose ILIKE '%result%'"),
                    {"a": asof},
                )
            ).scalars().all()
            lock = (
                await self._session.execute(
                    text("SELECT DISTINCT symbol_id FROM ne_calendar WHERE kind = 'lockin_expiry' AND day BETWEEN :a AND CAST(:a AS date) + 30"),
                    {"a": asof},
                )
            ).scalars().all()
        except Exception:  # noqa: BLE001 -- the scanner works without the news engine
            import logging

            logging.getLogger("uvicorn.error").exception("scanner: news-engine events failed")
            await self._session.rollback()
            return {}
        out: dict[UUID, dict] = {r.symbol_id: {
            "order_large": r.order_large, "promoter_buy": r.promoter_buy, "insider_buy": r.insider_buy, "rating_up": r.rating_up,
            "index_add": r.index_add, "fund_raise": r.fund_raise, "capacity": r.capacity, "approval": r.approval,
            "bad_news": r.bad_news, "pri7": r.pri7, "results_good": (r.results_dir or 0) > 0,
            "top_line": r.top_line.split(" · ", 1)[-1] if r.top_line else None,
        } for r in rows}
        for sid in soon:
            out.setdefault(sid, {})["results_soon"] = True
        for sid in lock:
            out.setdefault(sid, {})["lockin_soon"] = True
        return out

    async def _group_hot(self, asof: date) -> dict[str, Decimal]:
        """industry -> % of members (mcap >= Rs 500 Cr) with an up-burst in the
        last 10 sessions. Only industries with 6+ such members get a value."""
        rows = (
            await self._session.execute(
                text(
                    """
                    WITH d AS (
                        SELECT DISTINCT trading_date FROM daily_prices
                        WHERE trading_date <= :asof ORDER BY trading_date DESC LIMIT 10
                    ), mem AS (
                        SELECT m.industry, m.symbol_id
                        FROM symbol_meta m JOIN symbols s ON s.id = m.symbol_id
                        WHERE s.is_active AND m.industry IS NOT NULL AND m.industry <> ''
                          AND m.market_cap_cr >= 500
                    ), hot AS (
                        SELECT DISTINCT e.symbol_id FROM stock_events e
                        WHERE e.kind = 'burst_up' AND e.event_date IN (SELECT trading_date FROM d)
                    )
                    SELECT mem.industry, round(count(hot.symbol_id) * 100.0 / count(*), 1) AS pct
                    FROM mem LEFT JOIN hot ON hot.symbol_id = mem.symbol_id
                    GROUP BY mem.industry HAVING count(*) >= 6
                    """
                ),
                {"asof": asof},
            )
        ).all()
        return {r.industry: Decimal(str(r.pct)) for r in rows}

    async def _prints(self, ids: set[UUID]) -> dict[UUID, dict]:
        if not ids:
            return {}
        rows = (
            await self._session.execute(
                select(FundamentalsPeriodModel).where(FundamentalsPeriodModel.symbol_id.in_(ids))
            )
        ).scalars().all()
        by: dict[UUID, list[FundamentalsPeriodModel]] = {}
        for row in rows:
            by.setdefault(row.symbol_id, []).append(row)
        return {sid: _print_feat(plist) for sid, plist in by.items()}

    async def _shp(self, ids: set[UUID]) -> dict[UUID, dict]:
        """Latest + prior NSE Shareholding Pattern rows per symbol (pledge_pct,
        QoQ institutional sponsorship change)."""
        if not ids:
            return {}
        rows = (
            await self._session.execute(
                select(ShareholdingPeriodModel).where(ShareholdingPeriodModel.symbol_id.in_(ids))
            )
        ).scalars().all()
        by_sym: dict[UUID, list[ShareholdingPeriodModel]] = {}
        for row in rows:
            by_sym.setdefault(row.symbol_id, []).append(row)
        out: dict[UUID, dict] = {}
        for sid, plist in by_sym.items():
            plist.sort(key=lambda r: r.period_end, reverse=True)
            cur = plist[0]
            prior = plist[1] if len(plist) > 1 else None
            inst_qoq = None
            if prior is not None:
                cur_inst = (_d(cur.fii_pct) or Decimal(0)) + (_d(cur.dii_pct) or Decimal(0))
                prior_inst = (_d(prior.fii_pct) or Decimal(0)) + (_d(prior.dii_pct) or Decimal(0))
                inst_qoq = cur_inst - prior_inst
            out[sid] = {
                "pledge_pct": _d(cur.promoter_pledge_pct),
                "shp_promoter_pct": _d(cur.promoter_pct),
                "public_pct": _d(cur.public_pct),
                "inst_qoq_pp": inst_qoq,
                "fii_holder_count": cur.fii_holder_count,
                "dii_holder_count": cur.dii_holder_count,
            }
        return out

    async def _insider(self, ids: set[UUID]) -> dict[UUID, dict]:
        """Net insider/promoter buy value (PIT Reg. 7 disclosures), trailing 90 days, in Cr,
        plus a cluster-buying count: distinct insiders who bought in the trailing 15 days.

        Cluster buying is real, sourced research (Lakonishok & Lee 2001 and replications):
        3+ unrelated insiders buying the same stock within ~15 days predicts roughly 2x the
        abnormal return of a single insider buying alone -- the individual private reasons
        cancel out and what's left is shared conviction. Not our own invented heuristic.

        Cluster count is restricted to `acq_mode == "Market Purchase"` -- caught live
        before shipping: without this filter, mass same-day corporate events (88 employees
        exercising ESOP grants same-day; 18 promoter-group members doing an internal
        Inter-se-Transfer) inflated the count to meaningless numbers. Neither is
        independent conviction buying -- one is a scheduled HR event, the other is
        family/related-party reshuffling with no new capital committed. "Market Purchase"
        is the closest NSE analogue to the open-market Form-4 purchases the Lakonishok &
        Lee research actually studied. Verified against real data: this correctly surfaces
        genuine multi-buyer clusters (e.g. 9 distinct open-market buyers on one stock in a
        15-day window) instead of corporate-action noise.
        """
        if not ids:
            return {}
        window_start = date.today() - timedelta(days=90)
        cluster_start = date.today() - timedelta(days=15)
        rows = (
            await self._session.execute(
                select(
                    InsiderTradeModel.symbol_id,
                    InsiderTradeModel.transaction_type,
                    InsiderTradeModel.security_value,
                    InsiderTradeModel.acquirer_name,
                    InsiderTradeModel.intimation_date,
                    InsiderTradeModel.acq_mode,
                )
                .where(InsiderTradeModel.symbol_id.in_(ids))
                .where(InsiderTradeModel.intimation_date >= window_start)
                .where(InsiderTradeModel.transaction_type.in_(("Buy", "Sell")))
            )
        ).all()
        net: dict[UUID, Decimal] = {}
        cluster_buyers: dict[UUID, set[str]] = {}
        for sid, ttype, value, acquirer, intim, acq_mode in rows:
            v = _d(value) or Decimal(0)
            signed = v if ttype == "Buy" else -v
            net[sid] = net.get(sid, Decimal(0)) + signed
            if ttype == "Buy" and intim >= cluster_start and (acq_mode or "").strip() == "Market Purchase":
                cluster_buyers.setdefault(sid, set()).add(acquirer)
        sids = set(net) | set(cluster_buyers)
        return {
            sid: {
                "insider_net_90d_cr": (net.get(sid, Decimal(0)) / Decimal(1_00_00_000)) if sid in net else None,
                "insider_cluster_count": len(cluster_buyers.get(sid, ())),
            }
            for sid in sids
        }

    async def _fno(self, ids: set[UUID]) -> dict[UUID, dict]:
        """Latest F&O OI row per symbol (PCR etc)."""
        if not ids:
            return {}
        rows = (
            await self._session.execute(
                select(FnoDailyModel).where(FnoDailyModel.symbol_id.in_(ids))
            )
        ).scalars().all()
        latest: dict[UUID, FnoDailyModel] = {}
        for row in rows:
            cur = latest.get(row.symbol_id)
            if cur is None or row.trade_date > cur.trade_date:
                latest[row.symbol_id] = row
        out: dict[UUID, dict] = {}
        for sid, r in latest.items():
            pcr = (_d(r.put_oi) / _d(r.call_oi)) if r.call_oi else None
            out[sid] = {
                "pcr": pcr,
                "fno_ban": bool(r.in_ban),
                "rollover_pct": _d(r.rollover_pct),
                "max_pain_strike": _d(r.max_pain_strike),
            }
        return out


def _fuel_state(r) -> str | None:
    from app.application.services.fuel import fuel_read

    def f(v) -> float | None:
        return float(v) if v is not None else None

    read = fuel_read(
        close=f(r.close),
        sma_50=f(r.sma_50),
        sma_200=f(r.sma_200),
        ext_atr=f(r.ext_atr),
        run_pct=f(r.run_pct),
        bursts_3m=r.bursts_3m,
        days_since_burst=r.days_since_burst,
        vcp_ready=r.vcp_ready,
        bb_squeeze=r.bb_squeeze,
    )
    return read.state if read else None


def _best(rows: list[FundamentalsPeriodModel], ptype: str) -> list[FundamentalsPeriodModel]:
    picked: dict[date, FundamentalsPeriodModel] = {}
    for r in rows:
        if r.period_type != ptype:
            continue
        cur = picked.get(r.period_end)
        usable = r.sales_cr is not None or r.pat_cr is not None
        if cur is None:
            picked[r.period_end] = r
        elif r.source == "nse" and usable:
            picked[r.period_end] = r
        elif cur.sales_cr is None and cur.pat_cr is None and usable:
            picked[r.period_end] = r
    return sorted(picked.values(), key=lambda x: x.period_end)


def _prior_year(qs: list[FundamentalsPeriodModel], end: date) -> FundamentalsPeriodModel | None:
    target = date(end.year - 1, end.month, end.day)
    lo, hi = target - timedelta(days=20), target + timedelta(days=20)
    near = [q for q in qs if lo <= q.period_end <= hi]
    return near[-1] if near else None


def _print_feat(rows: list[FundamentalsPeriodModel]) -> dict:
    qs = _best(rows, "Q")
    ys = _best(rows, "Y")
    last_q = qs[-1] if qs else None
    prev_q = qs[-2] if len(qs) >= 2 else None
    prior = _prior_year(qs, last_q.period_end) if last_q else None
    last_y = ys[-1] if ys else None
    prev_y = ys[-2] if len(ys) >= 2 else None
    sales = _d(last_q.sales_cr) if last_q else None
    op = _d(last_q.operating_profit_cr) if last_q else None
    pat = _d(last_q.pat_cr) if last_q else None
    eps = _d(last_q.eps_basic) if last_q else None
    prev_sales = _d(prev_q.sales_cr) if prev_q else None
    prev_op = _d(prev_q.operating_profit_cr) if prev_q else None
    prev_pat = _d(prev_q.pat_cr) if prev_q else None
    prev_eps = _d(prev_q.eps_basic) if prev_q else None
    prior_sales = _d(prior.sales_cr) if prior else None
    prior_op = _d(prior.operating_profit_cr) if prior else None
    prior_pat = _d(prior.pat_cr) if prior else None
    prior_eps = _d(prior.eps_basic) if prior else None
    opm = _opm(sales, op)
    prev_opm = _opm(prev_sales, prev_op)
    prior_opm = _opm(prior_sales, prior_op)
    cfo = _d(last_y.cfo_cr) if last_y else None
    capex = _d(last_y.capex_cr) if last_y else None
    fcf = None
    if cfo is not None:
        fcf = cfo - abs(capex) if capex is not None else cfo
    sales_yoy = _yoy(sales, prior_sales)
    prev_prior = _prior_year(qs, prev_q.period_end) if prev_q else None
    prev_sales_yoy = _yoy(prev_sales, _d(prev_prior.sales_cr) if prev_prior else None)
    eps_yoy = _yoy(eps, prior_eps)
    prev_eps_yoy = _yoy(prev_eps, _d(prev_prior.eps_basic) if prev_prior else None)
    opm_yoy = _yoy(opm, prior_opm) if opm is not None and prior_opm not in (None, Decimal(0)) else None
    prev_opm_yoy = None
    if prev_opm is not None and prev_prior is not None:
        prev_opm_yoy = _yoy(prev_opm, _opm(_d(prev_prior.sales_cr), _d(prev_prior.operating_profit_cr)))
    last4 = qs[-4:] if len(qs) >= 4 else []
    ttm_s = sum((_d(q.sales_cr) or Decimal(0)) for q in last4)
    ttm_op = sum((_d(q.operating_profit_cr) or Decimal(0)) for q in last4)
    opm_ttm = (ttm_op / ttm_s * Decimal("100")) if last4 and ttm_s else None
    y_sales = [s for y in ys if (s := _d(y.sales_cr)) is not None]
    cagr = None
    # Same undefined-CAGR case as stock_dossier_service._cagr: a negative
    # end value makes float ** fractional return a complex number, and
    # Decimal(str(complex)) then raises InvalidOperation. Guard both ends.
    if len(y_sales) >= 3 and y_sales[0] > 0 and y_sales[-1] > 0:
        years = len(y_sales) - 1
        cagr = Decimal(str((float(y_sales[-1] / y_sales[0]) ** (1 / years) - 1) * 100))
    return {
        "sales_yoy": sales_yoy,
        "sales_qoq": _yoy(sales, prev_sales),
        "pat_yoy": _yoy(pat, prior_pat),
        "pat_qoq": _yoy(pat, prev_pat),
        "eps_yoy": eps_yoy,
        "eps_qoq": _yoy(eps, prev_eps),
        "opm": opm,
        "opm_yoy": opm_yoy,
        "opm_qoq": _yoy(opm, prev_opm) if opm is not None else None,
        "opm_ttm": opm_ttm,
        "roe": _roe(_d(last_y.pat_cr) if last_y else None, _d(last_y.equity_cr) if last_y else None),
        "roce": _roce(
            _d(last_y.ebit_cr or last_y.operating_profit_cr) if last_y else None,
            _d(last_y.equity_cr) if last_y else None,
            _d(last_y.total_debt_cr) if last_y else None,
            _d(last_y.cash_cr) if last_y else None,
        ),
        "de": _de(_d(last_y.total_debt_cr) if last_y else None, _d(last_y.equity_cr) if last_y else None),
        "fcf": fcf,
        "pats": [_d(q.pat_cr) for q in qs],
        "sales_s": [_d(q.sales_cr) for q in qs],
        "eps_s": [_d(q.eps_basic) for q in qs],
        "opm_s": [_opm(_d(q.sales_cr), _d(q.operating_profit_cr)) for q in qs],
        "last_q_end": last_q.period_end if last_q else None,
        "turnaround": prev_pat is not None and pat is not None and prev_pat < 0 < pat,
        "accel_sales": sales_yoy is not None and prev_sales_yoy is not None and sales_yoy > prev_sales_yoy,
        "accel_eps": eps_yoy is not None and prev_eps_yoy is not None and eps_yoy > prev_eps_yoy,
        "accel_opm": opm_yoy is not None and prev_opm_yoy is not None and opm_yoy > prev_opm_yoy,
        "year_eps_up": (
            last_y is not None
            and prev_y is not None
            and _d(last_y.eps_basic) is not None
            and _d(prev_y.eps_basic) is not None
            and _d(last_y.eps_basic) > _d(prev_y.eps_basic)
        ),
        "sales_cagr": cagr,
    }


def groups_match(groups: list[ScanGroup], row: dict, feat: dict) -> bool:
    """AND across groups. Empty / blank-value groups are skipped (pass)."""
    live: list[ScanGroup] = []
    for g in groups:
        cls = [c for c in g.clauses if not (isinstance(c.value, str) and not str(c.value).strip())]
        if cls:
            live.append(ScanGroup(mode=g.mode, clauses=cls))
    if not live:
        return True
    return all(_group_ok(g, row, feat) for g in live)


def _group_ok(group: ScanGroup, row: dict, feat: dict) -> bool:
    if not group.clauses:
        return True
    checks = [_one(c, row, feat) for c in group.clauses]
    return any(checks) if group.mode == "any" else all(checks)


def _pct_clause(got: Decimal | None, v, *, as_frac: bool = False, op: str = "ge") -> bool:
    if got is None or v is None or isinstance(v, bool) or isinstance(v, str):
        return False
    need = Decimal(str(v))
    if as_frac:
        need = need / Decimal("100")
    return got <= need if op == "le" else got >= need


def _has(hay: str | None, needle) -> bool:
    q = str(needle or "").strip().lower()
    if not hay or not q:
        return False
    return q in hay.lower()


def _eq(hay: str | None, needle) -> bool:
    q = str(needle or "").strip().lower()
    if not hay or not q:
        return False
    return hay.strip().lower() == q


def _one(c: ScanClause, row: dict, feat: dict) -> bool:
    v = c.value
    match c.id:
        case "rs_min":
            return row["rs"] is not None and row["rs"] >= int(v or 0)
        case "rs_max":
            return row["rs"] is not None and row["rs"] <= int(v or 99)
        case "above_sma50":
            return bool(row["above50"])
        case "above_sma200":
            return bool(row["above200"])
        case "above_sma150":
            return bool(row.get("above150"))
        case "ma_stack":
            return bool(row["stack"])
        case "trend_stack":
            return bool(row.get("trend_stack"))
        case "updown_vol_ratio_min":
            return row.get("updown_vol_ratio") is not None and row["updown_vol_ratio"] >= Decimal(str(v or 0))
        case "no_demand":
            return bool(row.get("no_demand"))
        case "no_supply":
            return bool(row.get("no_supply"))
        case "pocket_pivot":
            return bool(row.get("pocket_pivot"))
        case "buyable_gap_up":
            return bool(row.get("buyable_gap_up"))
        case "bb_squeeze":
            return bool(row.get("bb_squeeze"))
        case "vs_sma50_min":
            return _pct_clause(row.get("vs50"), v)
        case "vs_sma200_min":
            return _pct_clause(row.get("vs200"), v)
        case "vs_sma150_max":
            return _pct_clause(row.get("vs150"), v, op="le")
        case "sma150_rising":
            return bool(row.get("sma150_rising"))
        case "vcp_ready":
            return bool(row.get("vcp_ready"))
        case "vcp_contractions_min":
            return (row.get("vcp_contractions") or 0) >= int(v or 0)
        case "stage2_breakout_recent":
            return bool(row.get("stage2_breakout_recent"))
        case "shariah":
            # value: "<standard>|<strict|doubtful>", e.g. "tasis|strict".
            p = _parts(v)
            status = row.get("shariah_aaoifi" if p and p[0] == "aaoifi" else "shariah_tasis")
            if status == "compliant":
                return True
            return status == "doubtful" and len(p) > 1 and p[1] == "doubtful"
        case "group_hot_min":
            return row.get("group_hot_pct") is not None and row["group_hot_pct"] >= Decimal(str(v or 0))
        case "ev_order_large_30d":
            return bool(row.get("ev", {}).get("order_large"))
        case "ev_promoter_buy_30d":
            return bool(row.get("ev", {}).get("promoter_buy"))
        case "ev_insider_buy_30d":
            return bool(row.get("ev", {}).get("insider_buy"))
        case "ev_rating_up_90d":
            return bool(row.get("ev", {}).get("rating_up"))
        case "ev_results_good":
            return bool(row.get("ev", {}).get("results_good"))
        case "ev_results_soon":
            return bool(row.get("ev", {}).get("results_soon"))
        case "ev_index_add_60d":
            return bool(row.get("ev", {}).get("index_add"))
        case "ev_fund_raise_30d":
            return bool(row.get("ev", {}).get("fund_raise"))
        case "ev_capacity_90d":
            return bool(row.get("ev", {}).get("capacity"))
        case "ev_approval_90d":
            return bool(row.get("ev", {}).get("approval"))
        case "ev_no_bad_news_30d":
            return not row.get("ev", {}).get("bad_news")
        case "ev_story_priority_7d_min":
            p = row.get("ev", {}).get("pri7")
            return p is not None and p >= int(v or 0)
        case "ev_lockin_soon":
            return bool(row.get("ev", {}).get("lockin_soon"))
        case "order_pct_min":
            return row.get("order_pct") is not None and row["order_pct"] >= Decimal(str(v or 0))
        case "order_book_years_min":
            return row.get("order_book_years") is not None and row["order_book_years"] >= Decimal(str(v or 0))
        case "rs_1m_min":
            return row.get("rs_1m") is not None and row["rs_1m"] >= int(v or 0)
        case "rs_chg_1m_min":
            return row.get("rs_chg_1m") is not None and row["rs_chg_1m"] >= int(v or 0)
        case "rs_line_high":
            return bool(row.get("rs_line_high"))
        case "rs_line_leads":
            return bool(row.get("rs_line_leads"))
        case "ext_atr_max":
            return row.get("ext_atr") is not None and row["ext_atr"] <= Decimal(str(v or 0))
        case "bursts_3m_min":
            return (row.get("bursts_3m") or 0) >= int(v or 0)
        case "down_capture_max":
            return row.get("down_capture") is not None and row["down_capture"] <= Decimal(str(v or 0))
        case "near_52w":
            return row["pct52"] is not None and row["pct52"] >= Decimal(str(-(v or 0)))
        case "near_52w_low":
            return row.get("pct52l") is not None and row["pct52l"] <= Decimal(str(v or 0))
        case "mcap_min":
            return row["mcap"] is not None and row["mcap"] >= Decimal(str(v or 0))
        case "mcap_max":
            return row["mcap"] is not None and row["mcap"] <= Decimal(str(v or 0))
        case "pe_max":
            return row["pe"] is not None and row["pe"] > 0 and row["pe"] <= Decimal(str(v or 0))
        case "pb_max":
            return row.get("pb") is not None and row["pb"] > 0 and row["pb"] <= Decimal(str(v or 0))
        case "yield_min":
            y = row.get("yield")
            if y is None:
                return False
            need = Decimal(str(v or 0))
            # stored as 0.02 or 2 — treat >1 as already %
            got = y * Decimal("100") if y <= 1 else y
            return got >= need
        case "price_min":
            return row["close"] is not None and row["close"] >= Decimal(str(v or 0))
        case "price_max":
            return row["close"] is not None and row["close"] <= Decimal(str(v or 0))
        case "chg_1d_min":
            return _pct_clause(row.get("chg"), v)
        case "chg_1d_max":
            return _pct_clause(row.get("chg"), v, op="le")
        case "chg_1w_min":
            return _pct_clause(row.get("chg_w"), v)
        case "chg_1w_max":
            return _pct_clause(row.get("chg_w"), v, op="le")
        case "chg_1m_min":
            return _pct_clause(row.get("chg_m"), v)
        case "chg_1m_max":
            return _pct_clause(row.get("chg_m"), v, op="le")
        case "chg_3m_min":
            return _pct_clause(row.get("chg_3"), v)
        case "chg_6m_min":
            return _pct_clause(row.get("chg_6"), v)
        case "vol_min":
            return row.get("vol") is not None and row["vol"] >= int(v or 0)
        case "rvol_min":
            return row.get("rvol") is not None and row["rvol"] >= Decimal(str(v or 0))
        case "tv_min":
            return row.get("tv") is not None and row["tv"] >= Decimal(str(v or 0))
        case "adr_min":
            return row.get("adr") is not None and row["adr"] >= Decimal(str(v or 0))
        case "adr_max":
            return row.get("adr") is not None and row["adr"] <= Decimal(str(v or 0))
        case "above_ema20":
            return bool(row.get("above20"))
        case "new_52w":
            return bool(row.get("new52"))
        case "beta_max":
            return row.get("beta") is not None and row["beta"] <= Decimal(str(v or 0))
        case "peer_rank_max":
            return row.get("peer") is not None and row["peer"] <= int(v or 0)
        case "sector_has":
            return _has(row.get("sector"), v)
        case "industry_has":
            return _has(row.get("industry"), v)
        case "sector_eq":
            return _eq(row.get("sector"), v)
        case "industry_eq":
            return _eq(row.get("industry"), v)
        case "sales_yoy_min":
            return _pct_clause(feat.get("sales_yoy"), v, as_frac=True)
        case "sales_qoq_min":
            return _pct_clause(feat.get("sales_qoq"), v, as_frac=True)
        case "pat_yoy_min":
            return _pct_clause(feat.get("pat_yoy"), v, as_frac=True)
        case "pat_qoq_min":
            return _pct_clause(feat.get("pat_qoq"), v, as_frac=True)
        case "eps_yoy_min":
            return _pct_clause(feat.get("eps_yoy"), v, as_frac=True)
        case "opm_min":
            return feat.get("opm") is not None and feat["opm"] >= Decimal(str(v or 0))
        case "roe_min":
            return feat.get("roe") is not None and feat["roe"] >= Decimal(str(v or 0))
        case "roce_min":
            return feat.get("roce") is not None and feat["roce"] >= Decimal(str(v or 0))
        case "de_max":
            return feat.get("de") is not None and feat["de"] <= Decimal(str(v or 0))
        case "pat_pos_n":
            n = int(v or 4)
            tail = [p for p in (feat.get("pats") or []) if p is not None][-n:]
            return len(tail) >= n and all(p > 0 for p in tail)
        case "sales_up_n":
            n = int(v or 3)
            tail = [s for s in (feat.get("sales_s") or []) if s is not None][-n:]
            return len(tail) >= n and all(tail[i] > tail[i - 1] for i in range(1, n))
        case "fcf_pos":
            f = feat.get("fcf")
            return f is not None and f > 0
        case "ret":
            return _ret_ok(row, v)
        case "band":
            return _band_ok(row, v)
        case "ma":
            return _ma_ok(row, v)
        case "growth":
            return _growth_ok(feat, v)
        case "streak":
            return _streak_ok(feat, v)
        case "gap_min":
            return _pct_clause(row.get("gap"), v)
        case "tv20_min":
            return row.get("tv20") is not None and row["tv20"] >= Decimal(str(v or 0))
        case "above_ema50":
            return bool(row.get("above_ema50"))
        case "no_circuit":
            chg = row.get("chg")
            if chg is None:
                return False
            lim = Decimal(str(v or 5))
            return abs(chg) < lim - Decimal("0.15")
        case "peg_max":
            pe, gy = row.get("pe"), feat.get("eps_yoy")
            if pe is None or gy is None or gy <= 0 or pe <= 0:
                return False
            peg = pe / (gy * Decimal("100"))
            return peg <= Decimal(str(v or 1))
        case "latest_q":
            end = feat.get("last_q_end")
            asof = row.get("asof")
            return end is not None and asof is not None and (asof - end).days <= 140
        case "turnaround":
            return bool(feat.get("turnaround"))
        case "accel_sales":
            return bool(feat.get("accel_sales"))
        case "accel_eps":
            return bool(feat.get("accel_eps"))
        case "accel_opm":
            return bool(feat.get("accel_opm"))
        case "year_eps_up":
            return bool(feat.get("year_eps_up"))
        case "sales_cagr_min":
            return feat.get("sales_cagr") is not None and feat["sales_cagr"] >= Decimal(str(v or 0))
        case "opm_ttm_min":
            return feat.get("opm_ttm") is not None and feat["opm_ttm"] >= Decimal(str(v or 0))
        case "delivery_pct_min":
            return row.get("deliv") is not None and row["deliv"] >= Decimal(str(v or 0))
        case "deliv_avg_min":
            return row.get("deliv_avg") is not None and row["deliv_avg"] >= Decimal(str(v or 0))
        case "deliv_ratio_min":
            return row.get("deliv_ratio") is not None and row["deliv_ratio"] >= Decimal(str(v or 0))
        case "mcap_div_max":
            d = row.get("mcap_div")
            return d is not None and d <= Decimal(str(v or 0))
        case "acc_dis_min":
            letter = (row.get("acc_dis") or "").upper()
            need = str(v or "C").strip().upper()[:1]
            order = "ABCDE"
            if letter not in order or need not in order:
                return False
            return order.index(letter) <= order.index(need)
        case "is_fno":
            return bool(row.get("is_fno"))
        case "pledge_pct_max":
            p = feat.get("pledge_pct")
            return p is not None and p <= Decimal(str(v or 0))
        case "public_pct_max":
            p = feat.get("public_pct")
            return p is not None and p <= Decimal(str(v or 0))
        case "pcr_min":
            p = feat.get("pcr")
            return p is not None and p >= Decimal(str(v or 0))
        case "pcr_max":
            p = feat.get("pcr")
            return p is not None and p <= Decimal(str(v or 0))
        case "fno_ban":
            return bool(feat.get("fno_ban"))
        case "inst_qoq_min":
            q = feat.get("inst_qoq_pp")
            return q is not None and q >= Decimal(str(v or 0))
        case "insider_net_90d_min":
            n = feat.get("insider_net_90d_cr")
            return n is not None and n >= Decimal(str(v or 0))
        case "insider_cluster_min":
            c = feat.get("insider_cluster_count")
            return c is not None and c >= int(v or 0)
        case "rollover_pct_min":
            rp = feat.get("rollover_pct")
            return rp is not None and rp >= Decimal(str(v or 0))
        case "max_pain_dist_pct_max":
            mp = feat.get("max_pain_strike")
            close = row.get("close")
            if mp is None or not close:
                return False
            dist = abs(close - mp) / close * 100
            return dist <= Decimal(str(v or 0))
        case "fii_holder_min":
            n = feat.get("fii_holder_count")
            return n is not None and n >= int(v or 0)
        case "dii_holder_min":
            n = feat.get("dii_holder_count")
            return n is not None and n >= int(v or 0)
        case _:
            return False


RET_KEYS = {"1d": "chg", "1w": "chg_w", "1m": "chg_m", "3m": "chg_3", "6m": "chg_6", "1y": "chg_y"}
BAND_KEYS = {
    "rs": "rs",
    "price": "close",
    "mcap": "mcap",
    "pe": "pe",
    "rvol": "rvol",
    "from_high": "pct52",
    "from_low": "pct52l",
    "float_pct": "float_pct",
    "adr": "adr",
    "atr_pct": "atr_pct",
}
GROWTH_KEYS = {
    ("sales", "yoy"): ("sales_yoy", True),
    ("sales", "qoq"): ("sales_qoq", True),
    ("pat", "yoy"): ("pat_yoy", True),
    ("pat", "qoq"): ("pat_qoq", True),
    ("eps", "yoy"): ("eps_yoy", True),
    ("eps", "qoq"): ("eps_qoq", True),
    ("opm", "yoy"): ("opm_yoy", True),
    ("opm", "qoq"): ("opm_qoq", True),
}
STREAK_KEYS = {"sales": "sales_s", "pat": "pats", "eps": "eps_s", "opm": "opm_s"}


def _parts(v) -> list[str]:
    return [p.strip() for p in str(v or "").split("|")]


def _num(s: str) -> Decimal | None:
    try:
        return Decimal(s)
    except Exception:
        return None


def _cmp(got: Decimal | None, op: str, a: Decimal | None, b: Decimal | None = None) -> bool:
    if got is None or a is None:
        return False
    if op == "ge":
        return got >= a
    if op == "le":
        return got <= a
    if op == "between" and b is not None:
        lo, hi = (a, b) if a <= b else (b, a)
        return lo <= got <= hi
    return False


def _ret_ok(row: dict, v) -> bool:
    p = _parts(v)
    if len(p) < 3:
        return False
    got = row.get(RET_KEYS.get(p[0], ""))
    a = _num(p[2])
    b = _num(p[3]) if len(p) > 3 else None
    return _cmp(got if isinstance(got, Decimal) or got is None else _d(got), p[1], a, b)


# close vs MA as % (close/ma − 1)×100. TV "SMA below price" = close > MA = vs > 0.
_MA_VS = {
    ("sma", "50"): "vs50",
    ("sma", "150"): "vs150",
    ("sma", "200"): "vs200",
    ("ema", "20"): "vs20",
    ("ema", "50"): "vs_ema50",
}


def _ma_ok(row: dict, v) -> bool:
    p = _parts(v)
    if len(p) < 3:
        return False
    kind, period, op = p[0], p[1], p[2]
    got = row.get(_MA_VS.get((kind, period), ""))
    if got is None:
        return False
    if not isinstance(got, Decimal):
        got = _d(got)
    if got is None:
        return False
    if op == "below":
        return got > 0
    if op == "above":
        return got < 0
    a = _num(p[3]) if len(p) > 3 else None
    b = _num(p[4]) if len(p) > 4 else None
    if op == "below_pct" and a is not None and b is not None:
        lo, hi = (a, b) if a <= b else (b, a)
        return lo <= got <= hi
    if op == "below_min" and a is not None:
        return got >= a
    if op == "above_pct" and a is not None and b is not None:
        lo, hi = (a, b) if a <= b else (b, a)
        return lo <= -got <= hi
    if op == "above_min" and a is not None:
        return -got >= a
    return False


def _band_ok(row: dict, v) -> bool:
    p = _parts(v)
    if len(p) < 3:
        return False
    field = p[0]
    lo, hi = _num(p[1]), _num(p[2])
    if field == "from_high":
        got = row.get("pct52")
        if got is None or lo is None or hi is None:
            return False
        # 0–8 from high → within 8% (includes prints at/through the high)
        if lo == 0:
            return got >= -hi
        return -hi <= got <= -lo
    got = row.get(BAND_KEYS.get(field, ""))
    if isinstance(got, int):
        got = Decimal(got)
    return _cmp(got if isinstance(got, Decimal) or got is None else _d(got), "between", lo, hi)


def _growth_ok(feat: dict, v) -> bool:
    p = _parts(v)
    if len(p) < 4:
        return False
    spec = GROWTH_KEYS.get((p[0], p[1]))
    if not spec:
        return False
    key, as_frac = spec
    a = _num(p[3])
    b = _num(p[4]) if len(p) > 4 else None
    got = feat.get(key)
    if as_frac and got is not None:
        got = got * Decimal("100")
    return _cmp(got, p[2], a, b)


def _streak_ok(feat: dict, v) -> bool:
    p = _parts(v)
    if len(p) < 2:
        return False
    kind, n_s = p[0], p[1]
    try:
        n = int(n_s)
    except ValueError:
        return False
    if kind == "pat_pos":
        tail = [x for x in (feat.get("pats") or []) if x is not None][-n:]
        return len(tail) >= n and all(x > 0 for x in tail)
    series = feat.get(STREAK_KEYS.get(kind, ""), []) or []
    tail = [x for x in series if x is not None][-n:]
    return len(tail) >= n and all(tail[i] > tail[i - 1] for i in range(1, n))


def _hit(row: dict, feat: dict) -> ScanHit:
    return ScanHit(
        symbol=row["symbol"],
        name=row["name"],
        sector=row["sector"],
        industry=row["industry"],
        close=row["close"],
        change_pct=row["chg"],
        chg_1w=row.get("chg_w"),
        chg_1m=row.get("chg_m"),
        chg_3m=row.get("chg_3"),
        chg_6m=row.get("chg_6"),
        rs_rating=row["rs"],
        pct_from_52w=row["pct52"],
        market_cap_cr=row["mcap"],
        trailing_pe=row["pe"],
        volume=row.get("vol"),
        rvol=row.get("rvol"),
        tv_cr=row.get("tv"),
        adr=row.get("adr"),
        atr_pct=row.get("atr_pct"),
        beta=row.get("beta"),
        peer_rank=row.get("peer"),
        above_sma50=row["above50"],
        above_sma150=row.get("above150"),
        above_sma200=row["above200"],
        trend_stack=row.get("trend_stack"),
        updown_vol_ratio=row.get("updown_vol_ratio"),
        atr14=row.get("atr14"),
        no_demand=bool(row.get("no_demand")),
        no_supply=bool(row.get("no_supply")),
        pocket_pivot=bool(row.get("pocket_pivot")),
        buyable_gap_up=bool(row.get("buyable_gap_up")),
        bb_width_pct=row.get("bb_width_pct"),
        bb_squeeze=bool(row.get("bb_squeeze")),
        sma150_rising=bool(row.get("sma150_rising")),
        vcp_contractions=row.get("vcp_contractions") or 0,
        vcp_ready=bool(row.get("vcp_ready")),
        stage2_breakout_recent=bool(row.get("stage2_breakout_recent")),
        stage2_days_since=row.get("stage2_days_since"),
        rs_1m=row.get("rs_1m"),
        rs_chg_1m=row.get("rs_chg_1m"),
        rs_line_high=bool(row.get("rs_line_high")),
        rs_line_leads=bool(row.get("rs_line_leads")),
        ext_atr=row.get("ext_atr"),
        bursts_3m=row.get("bursts_3m"),
        days_since_burst=row.get("days_since_burst"),
        run_pct=row.get("run_pct"),
        down_capture=row.get("down_capture"),
        fuel_state=row.get("fuel_state"),
        shariah_tasis=row.get("shariah_tasis"),
        shariah_aaoifi=row.get("shariah_aaoifi"),
        group_hot_pct=row.get("group_hot_pct"),
        order_pct=row.get("order_pct"),
        order_book_years=row.get("order_book_years"),
        story=(row.get("ev") or {}).get("top_line"),
        story_priority=(row.get("ev") or {}).get("pri7"),
        above_ema20=row.get("above20"),
        sales_yoy=feat.get("sales_yoy"),
        pat_yoy=feat.get("pat_yoy"),
        opm_pct=feat.get("opm"),
        roe=feat.get("roe"),
        roce=feat.get("roce"),
        de=feat.get("de"),
        delivery_pct=row.get("deliv"),
        deliv_avg_pct=row.get("deliv_avg"),
        deliv_ratio=row.get("deliv_ratio"),
        mcap_divergence_pct=row.get("mcap_div"),
        acc_dis=row.get("acc_dis"),
        is_fno=row.get("is_fno"),
        promoter_pledge_pct=feat.get("pledge_pct"),
        public_pct=feat.get("public_pct"),
        pcr=feat.get("pcr"),
        fno_ban=feat.get("fno_ban"),
        inst_qoq_pp=feat.get("inst_qoq_pp"),
        insider_net_90d_cr=feat.get("insider_net_90d_cr"),
        insider_cluster_count=feat.get("insider_cluster_count") or 0,
        rollover_pct=feat.get("rollover_pct"),
        max_pain_strike=feat.get("max_pain_strike"),
        fii_holder_count=feat.get("fii_holder_count"),
        dii_holder_count=feat.get("dii_holder_count"),
        conviction_5d=row.get("conviction_5d"),
        conviction_22d=row.get("conviction_22d"),
        conviction_accel=bool(row.get("conviction_accel")),
    )
