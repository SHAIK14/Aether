"""One-stock dossier: snapshot + statement grids from what we store.

Not a Screener clone. No about-text, concalls, or BSE-only names.
Shareholding (shp_*) is NSE's own official Shareholding Pattern XBRL.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import Symbol
from app.infrastructure.nse.taxonomy import get_nse_taxonomy
from app.infrastructure.persistence.models import (
    BoardMeetingModel,
    DailyMetricsModel,
    DailyPriceModel,
    FnoDailyModel,
    FundamentalsPeriodModel,
    InsiderTradeModel,
    ShareholdingPeriodModel,
    SymbolMetaModel,
)


def _dec(v) -> Decimal | None:
    if v is None:
        return None
    return Decimal(str(v))


def _usable(row: FundamentalsPeriodModel) -> bool:
    return row.sales_cr is not None or row.pat_cr is not None


def _cagr(start: Decimal | None, end: Decimal | None, years: int) -> Decimal | None:
    # CAGR is undefined (not just "negative") when either endpoint isn't
    # positive — e.g. a year with a net loss. Decimal.__pow__ raises
    # InvalidOperation on a negative base with a fractional exponent, so this
    # guard isn't optional: without it, any stock with a loss year crashes
    # the whole dossier with a 500 (profit_growth / sales_growth / price_cagr
    # all route through this helper).
    if start is None or end is None or years <= 0 or start <= 0 or end <= 0:
        return None
    return (end / start) ** (Decimal(1) / Decimal(years)) - Decimal(1)


_MIN_SALES_CR = Decimal("1")


def _opm(sales: Decimal | None, op: Decimal | None) -> Decimal | None:
    # Below ~₹1 Cr quarterly sales, op/sales is numerically unstable — undefined,
    # not just small. See earnings_calendar_service._opm for the same fix.
    if sales is None or op is None or abs(sales) < _MIN_SALES_CR:
        return None
    return (op / sales) * Decimal("100")


def _roe(pat: Decimal | None, equity: Decimal | None) -> Decimal | None:
    if pat is None or equity is None or equity == 0:
        return None
    return (pat / equity) * Decimal("100")


def _de(debt: Decimal | None, equity: Decimal | None) -> Decimal | None:
    if debt is None or equity is None or equity == 0:
        return None
    return debt / equity


def _roce(
    ebit: Decimal | None,
    equity: Decimal | None,
    debt: Decimal | None,
    cash: Decimal | None,
) -> Decimal | None:
    if ebit is None:
        return None
    cap = (equity or Decimal(0)) + (debt or Decimal(0)) - (cash or Decimal(0))
    if cap <= 0:
        return None
    return (ebit / cap) * Decimal("100")


@dataclass(frozen=True, slots=True)
class PeriodRow:
    period_end: date
    period_type: str
    fiscal_quarter: str | None
    source: str
    sales_cr: Decimal | None
    operating_profit_cr: Decimal | None
    opm_pct: Decimal | None
    ebit_cr: Decimal | None
    ebitda_cr: Decimal | None
    pat_cr: Decimal | None
    eps_basic: Decimal | None
    equity_cr: Decimal | None
    total_debt_cr: Decimal | None
    total_assets_cr: Decimal | None
    cash_cr: Decimal | None
    cfo_cr: Decimal | None
    capex_cr: Decimal | None
    fcf_cr: Decimal | None


@dataclass(frozen=True, slots=True)
class GrowthBox:
    label: str
    y1: Decimal | None
    y3: Decimal | None
    y5: Decimal | None


@dataclass(frozen=True, slots=True)
class InsiderTradeRow:
    intimation_date: date
    acquirer_name: str
    person_category: str | None
    transaction_type: str | None
    acq_mode: str | None
    security_quantity: Decimal | None
    security_value: Decimal | None


@dataclass
class StockDossier:
    symbol: str
    name: str
    isin: str | None
    sector: str | None
    industry: str | None
    trading_date: date | None
    close: Decimal | None
    change_pct: Decimal | None
    volume: int | None
    delivery_pct: Decimal | None
    high_52w: Decimal | None
    low_52w: Decimal | None
    pct_from_52w_high: Decimal | None
    market_cap_cr: Decimal | None
    mcap_divergence_pct: Decimal | None
    trailing_pe: Decimal | None
    price_to_book: Decimal | None
    dividend_yield: Decimal | None
    beta: Decimal | None
    book_value: Decimal | None
    rs_rating: int | None
    acc_dis: str | None
    acc_dis_ratio: Decimal | None
    sma_50: Decimal | None
    sma_200: Decimal | None
    above_sma50: bool | None
    above_sma200: bool | None
    peer_rank: int | None
    peer_count: int | None
    held_insiders_pct: Decimal | None = None
    held_institutions_pct: Decimal | None = None
    shp_period_end: date | None = None
    shp_promoter_pct: Decimal | None = None
    shp_promoter_pledge_pct: Decimal | None = None
    shp_fii_pct: Decimal | None = None
    shp_dii_pct: Decimal | None = None
    shp_public_pct: Decimal | None = None
    shp_prior_period_end: date | None = None
    shp_promoter_qoq_pp: Decimal | None = None
    shp_fii_qoq_pp: Decimal | None = None
    shp_dii_qoq_pp: Decimal | None = None
    shp_fii_holder_count: int | None = None
    shp_dii_holder_count: int | None = None
    is_fno: bool = False
    fno_futures_oi: int | None = None
    fno_options_oi: int | None = None
    fno_total_oi: int | None = None
    fno_futures_oi_chg: int | None = None
    fno_call_oi: int | None = None
    fno_put_oi: int | None = None
    fno_pcr: Decimal | None = None
    fno_in_ban: bool = False
    fno_rollover_pct: Decimal | None = None
    fno_max_pain_strike: Decimal | None = None
    fno_max_pain_expiry: date | None = None
    nse_sector: str | None = None
    cycle_phases: list[str] = field(default_factory=list)
    cycle_gics_analogue: str | None = None
    rotation_quadrant: str | None = None
    rotation_rs_ratio: Decimal | None = None
    rotation_rs_momentum: Decimal | None = None
    # Fuel + early-leader read (fuel.py): state/label/reasons plus the raw numbers.
    fuel: dict | None = None
    # Shariah screen (shariah.py): both standards, per-rule pass/fail.
    shariah: dict | None = None
    # Six plain-language checks (fundamentals_read.py) + reasons to act now.
    fundamentals_read: dict | None = None
    # What management said on the latest readable concall (concall_service.py).
    concall: dict | None = None
    # Tested setups this stock matches today, with their track record (setup_match.py).
    setups: list | None = None
    next_board_meeting_date: date | None = None
    next_board_meeting_purpose: str | None = None
    insider_buy_value_90d: Decimal | None = None
    insider_sell_value_90d: Decimal | None = None
    insider_net_value_90d: Decimal | None = None
    insider_buyer_count_90d: int = 0
    insider_seller_count_90d: int = 0
    insider_last_date: date | None = None
    insider_last_transaction_type: str | None = None
    insider_last_person_category: str | None = None
    insider_last_acquirer_name: str | None = None
    insider_cluster_count_15d: int = 0
    insider_recent: list[InsiderTradeRow] = field(default_factory=list)
    quarters: list[PeriodRow] = field(default_factory=list)
    annuals: list[PeriodRow] = field(default_factory=list)
    ttm: PeriodRow | None = None
    sales_growth: GrowthBox | None = None
    profit_growth: GrowthBox | None = None
    price_cagr: GrowthBox | None = None
    roce_last: Decimal | None = None
    roe_last: Decimal | None = None
    de_last: Decimal | None = None
    note: str = ""


class StockDossierService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, symbol: Symbol) -> StockDossier:
        meta = (
            await self._session.execute(
                select(SymbolMetaModel).where(SymbolMetaModel.symbol_id == symbol.id)
            )
        ).scalar_one_or_none()
        price = (
            await self._session.execute(
                select(DailyPriceModel)
                .where(DailyPriceModel.symbol_id == symbol.id)
                .order_by(DailyPriceModel.trading_date.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        metrics = (
            await self._session.execute(
                select(DailyMetricsModel)
                .where(DailyMetricsModel.symbol_id == symbol.id)
                .order_by(DailyMetricsModel.asof_date.desc())
                .limit(1)
            )
        ).scalar_one_or_none()

        asof = price.trading_date if price else date.today()
        high_52w, low_52w = await self._range_52w(symbol.id, asof)
        close = _dec(price.close) if price else None
        adj = (_dec(price.adj_factor) or Decimal(1)) if price else Decimal(1)
        adj_close = (close * adj) if close is not None else None
        pct_52w = None
        if adj_close is not None and high_52w not in (None, Decimal(0)):
            pct_52w = (adj_close / high_52w - Decimal(1)) * Decimal("100")

        shares = meta.shares_outstanding if meta else None
        periods = await self._periods(symbol.id)
        quarters = [p for p in periods if p.period_type == "Q"]
        annuals = [p for p in periods if p.period_type == "Y"]
        ttm = _ttm(quarters)
        last_y = annuals[-1] if annuals else None
        equity = last_y.equity_cr if last_y else None
        book = None
        if equity is not None and shares:
            book = (equity * Decimal("10000000")) / Decimal(shares)

        sma50 = _dec(metrics.sma_50) if metrics else None
        sma200 = _dec(metrics.sma_200) if metrics else None

        fno = (
            await self._session.execute(
                select(FnoDailyModel)
                .where(FnoDailyModel.symbol_id == symbol.id)
                .order_by(FnoDailyModel.trade_date.desc())
                .limit(1)
            )
        ).scalar_one_or_none()

        shp_rows = (
            await self._session.execute(
                select(ShareholdingPeriodModel)
                .where(ShareholdingPeriodModel.symbol_id == symbol.id)
                .order_by(ShareholdingPeriodModel.period_end.desc())
                .limit(2)
            )
        ).scalars().all()
        shp = shp_rows[0] if shp_rows else None
        shp_prior = shp_rows[1] if len(shp_rows) > 1 else None

        nse_sector = get_nse_taxonomy().sector_for_industry(meta.sector) if meta and meta.sector else None
        rotation = None
        cycle_row = None
        if nse_sector is not None:
            from app.application.services.sector_rotation_service import SectorRotationService
            from app.infrastructure.nse.business_cycle import get_business_cycle_map

            rot_result = await SectorRotationService(self._session).rotation()
            rotation = next((r for r in rot_result.sectors if r.sector == nse_sector), None)
            cycle_row = get_business_cycle_map().get(nse_sector)

        next_bm = (
            await self._session.execute(
                select(BoardMeetingModel)
                .where(BoardMeetingModel.symbol_id == symbol.id)
                .where(BoardMeetingModel.meeting_date >= date.today())
                .order_by(BoardMeetingModel.meeting_date.asc())
                .limit(1)
            )
        ).scalar_one_or_none()

        insider_rows = (
            await self._session.execute(
                select(InsiderTradeModel)
                .where(InsiderTradeModel.symbol_id == symbol.id)
                .order_by(InsiderTradeModel.intimation_date.desc())
                .limit(200)
            )
        ).scalars().all()
        insider_recent = insider_rows[:8]
        window_start = date.today() - timedelta(days=90)
        insider_90d = [r for r in insider_rows if r.intimation_date >= window_start]
        insider_buy_90d = [r for r in insider_90d if r.transaction_type == "Buy"]
        insider_sell_90d = [r for r in insider_90d if r.transaction_type == "Sell"]
        insider_buy_val = sum((_dec(r.security_value) or Decimal(0)) for r in insider_buy_90d) or None
        insider_sell_val = sum((_dec(r.security_value) or Decimal(0)) for r in insider_sell_90d) or None
        insider_last = insider_rows[0] if insider_rows else None
        cluster_start = date.today() - timedelta(days=15)
        insider_cluster_count = len(
            {
                r.acquirer_name
                for r in insider_rows
                if r.transaction_type == "Buy"
                and r.intimation_date >= cluster_start
                and (r.acq_mode or "").strip() == "Market Purchase"
            }
        )

        def _qoq_pp(cur, prior) -> Decimal | None:
            c, p = _dec(cur), _dec(prior)
            if c is None or p is None:
                return None
            return c - p

        return StockDossier(
            symbol=symbol.symbol,
            name=symbol.name,
            isin=symbol.isin,
            sector=meta.sector if meta else None,
            industry=meta.industry if meta else None,
            trading_date=asof if price else None,
            close=close,
            change_pct=_dec(price.change_pct) if price else None,
            volume=int(price.volume) if price else None,
            delivery_pct=_dec(price.delivery_pct) if price else None,
            high_52w=high_52w,
            low_52w=low_52w,
            pct_from_52w_high=pct_52w,
            market_cap_cr=_dec(meta.market_cap_cr) if meta else None,
            mcap_divergence_pct=_dec(meta.mcap_divergence_pct) if meta else None,
            trailing_pe=_dec(meta.trailing_pe) if meta else None,
            price_to_book=_dec(meta.price_to_book) if meta else None,
            dividend_yield=_dec(meta.dividend_yield) if meta else None,
            beta=_dec(meta.beta) if meta else None,
            book_value=book,
            rs_rating=metrics.rs_rating if metrics else None,
            acc_dis=metrics.acc_dis if metrics else None,
            acc_dis_ratio=_dec(metrics.acc_dis_ratio) if metrics else None,
            sma_50=sma50,
            sma_200=sma200,
            above_sma50=(adj_close > sma50) if adj_close is not None and sma50 is not None else None,
            above_sma200=(adj_close > sma200) if adj_close is not None and sma200 is not None else None,
            peer_rank=metrics.peer_rank if metrics else None,
            peer_count=metrics.peer_count if metrics else None,
            held_insiders_pct=_dec(meta.held_insiders_pct) if meta else None,
            held_institutions_pct=_dec(meta.held_institutions_pct) if meta else None,
            shp_period_end=shp.period_end if shp else None,
            shp_promoter_pct=_dec(shp.promoter_pct) if shp else None,
            shp_promoter_pledge_pct=_dec(shp.promoter_pledge_pct) if shp else None,
            shp_fii_pct=_dec(shp.fii_pct) if shp else None,
            shp_dii_pct=_dec(shp.dii_pct) if shp else None,
            shp_public_pct=_dec(shp.public_pct) if shp else None,
            shp_prior_period_end=shp_prior.period_end if shp_prior else None,
            shp_promoter_qoq_pp=_qoq_pp(shp.promoter_pct, shp_prior.promoter_pct) if shp and shp_prior else None,
            shp_fii_qoq_pp=_qoq_pp(shp.fii_pct, shp_prior.fii_pct) if shp and shp_prior else None,
            shp_dii_qoq_pp=_qoq_pp(shp.dii_pct, shp_prior.dii_pct) if shp and shp_prior else None,
            shp_fii_holder_count=shp.fii_holder_count if shp else None,
            shp_dii_holder_count=shp.dii_holder_count if shp else None,
            is_fno=bool(meta.is_fno) if meta else False,
            fno_futures_oi=int(fno.futures_oi) if fno else None,
            fno_options_oi=int(fno.options_oi) if fno else None,
            fno_total_oi=int(fno.total_oi) if fno else None,
            fno_futures_oi_chg=int(fno.futures_oi_chg) if fno else None,
            fno_call_oi=int(fno.call_oi) if fno else None,
            fno_put_oi=int(fno.put_oi) if fno else None,
            fno_pcr=(_dec(fno.put_oi) / _dec(fno.call_oi)) if fno and fno.call_oi else None,
            fno_in_ban=bool(fno.in_ban) if fno else False,
            fno_rollover_pct=_dec(fno.rollover_pct) if fno else None,
            fno_max_pain_strike=_dec(fno.max_pain_strike) if fno else None,
            fno_max_pain_expiry=fno.max_pain_expiry if fno else None,
            nse_sector=nse_sector,
            cycle_phases=cycle_row.phases if cycle_row else [],
            cycle_gics_analogue=cycle_row.gics_analogue if cycle_row else None,
            rotation_quadrant=rotation.quadrant if rotation else None,
            rotation_rs_ratio=_dec(rotation.rs_ratio) if rotation else None,
            rotation_rs_momentum=_dec(rotation.rs_momentum) if rotation else None,
            fuel=_fuel(metrics),
            shariah=await self._shariah(symbol.id),
            fundamentals_read=await self._fundamentals_read(
                symbol.id, quarters, annuals, meta, next_bm.meeting_date if next_bm else None
            ),
            concall=await self._concall(symbol.id),
            setups=await self._setups(symbol.id, metrics, meta, pct_52w, adj_close, sma50),
            next_board_meeting_date=next_bm.meeting_date if next_bm else None,
            next_board_meeting_purpose=next_bm.purpose if next_bm else None,
            insider_buy_value_90d=insider_buy_val,
            insider_sell_value_90d=insider_sell_val,
            insider_net_value_90d=(
                (insider_buy_val or Decimal(0)) - (insider_sell_val or Decimal(0))
                if insider_buy_val is not None or insider_sell_val is not None
                else None
            ),
            insider_buyer_count_90d=len({r.acquirer_name for r in insider_buy_90d}),
            insider_seller_count_90d=len({r.acquirer_name for r in insider_sell_90d}),
            insider_last_date=insider_last.intimation_date if insider_last else None,
            insider_last_transaction_type=insider_last.transaction_type if insider_last else None,
            insider_last_person_category=insider_last.person_category if insider_last else None,
            insider_last_acquirer_name=insider_last.acquirer_name if insider_last else None,
            insider_cluster_count_15d=insider_cluster_count,
            insider_recent=[
                InsiderTradeRow(
                    intimation_date=r.intimation_date,
                    acquirer_name=r.acquirer_name,
                    person_category=r.person_category,
                    transaction_type=r.transaction_type,
                    acq_mode=r.acq_mode,
                    security_quantity=_dec(r.security_quantity),
                    security_value=_dec(r.security_value),
                )
                for r in insider_recent
            ],
            quarters=quarters,
            annuals=annuals,
            ttm=ttm,
            sales_growth=_level_growth(annuals, "sales_cr", ttm.sales_cr if ttm else None),
            profit_growth=_level_growth(annuals, "pat_cr", ttm.pat_cr if ttm else None),
            price_cagr=await self._price_cagr(symbol.id, asof, adj_close),
            roce_last=_roce(
                last_y.ebit_cr or last_y.operating_profit_cr if last_y else None,
                last_y.equity_cr if last_y else None,
                last_y.total_debt_cr if last_y else None,
                last_y.cash_cr if last_y else None,
            ),
            roe_last=_roe(last_y.pat_cr if last_y else None, last_y.equity_cr if last_y else None),
            de_last=_de(last_y.total_debt_cr if last_y else None, last_y.equity_cr if last_y else None),
            note=(
                "Yahoo ~4–5Q / ~4Y plus any NSE XBRL we parsed. "
                "held_insiders/institutions_pct = Yahoo (rough). "
                "shp_* = NSE Shareholding Pattern XBRL (promoter/FII/DII/pledge), "
                "official, quarterly, historized — prefer shp_* when present. "
                "Acc/Dis = our 65d up-vol share (A–E), not IBD. "
                "RS Line = adj close / Nifty50. F&O OI from NSE UDiFF. "
                "₹ Cr. OPM = OP/sales. ROE = PAT/equity. ROCE = EBIT/(equity+debt−cash). "
                "FCF = CFO − |capex|."
            ),
        )

    async def _periods(self, symbol_id: UUID) -> list[PeriodRow]:
        rows = (
            await self._session.execute(
                select(FundamentalsPeriodModel)
                .where(FundamentalsPeriodModel.symbol_id == symbol_id)
                .order_by(FundamentalsPeriodModel.period_end.asc())
            )
        ).scalars().all()
        # "bse" (BSE's own already-parsed results snapshot, no XBRL/PDF
        # parsing on our end) beats "nse" (rarely succeeds) beats "yahoo" (a
        # rolling-window aggregator with its own update lag) -- but only
        # among usable rows; an unusable row of a preferred source never
        # displaces a usable row of a lesser one.
        source_rank = {"bse": 0, "nse": 1, "yahoo": 2}
        best: dict[tuple[str, date], FundamentalsPeriodModel] = {}
        for row in rows:
            key = (row.period_type, row.period_end)
            cur = best.get(key)
            if cur is None:
                best[key] = row
                continue
            cur_usable, row_usable = _usable(cur), _usable(row)
            if row_usable and not cur_usable:
                best[key] = row
            elif row_usable == cur_usable and source_rank.get(row.source, 3) < source_rank.get(cur.source, 3):
                best[key] = row
        out = [_to_period(r) for r in best.values()]
        out.sort(key=lambda p: (p.period_type, p.period_end))
        return out

    async def _setups(self, symbol_id, metrics, meta, pct_52w, close, sma50) -> list:
        from app.application.services.scanner_service import ScannerService
        from app.application.services.setup_match import setup_matches

        if metrics is None:
            return []
        hot = (await ScannerService(self._session)._group_hot(metrics.asof_date)).get(meta.industry) if meta else None
        return await setup_matches(
            self._session,
            symbol_id,
            metrics.asof_date,
            rs=metrics.rs_rating,
            pct_from_high=float(pct_52w) if pct_52w is not None else None,
            above_sma50=close is not None and sma50 is not None and close > sma50,
            group_hot_pct=float(hot) if hot is not None else None,
        )

    async def _concall(self, symbol_id) -> dict | None:
        from app.application.services.concall_service import latest_concall

        return await latest_concall(self._session, symbol_id)

    async def _fundamentals_read(self, symbol_id, quarters, annuals, meta, next_results) -> dict:
        from sqlalchemy import text as sql_text

        from app.application.services.catalysts import TAG_LABELS
        from app.application.services.fundamentals_read import read_fundamentals

        sector = f"{meta.sector or ''} {meta.industry or ''}".lower() if meta else ""
        is_lender = any(w in sector for w in ("bank", "financ", "nbfc", "insurance"))
        out = read_fundamentals(quarters, annuals, is_lender=is_lender)
        # Urgency: is there a dated reason for this to move soon, or did one just happen?
        urgency: list[str] = []
        if next_results:
            days = (next_results - date.today()).days
            if 0 <= days <= 45:
                urgency.append(f"Board meeting in {days} days ({next_results:%d %b}) — results may follow.")
        recent = (
            await self._session.execute(
                sql_text(
                    "SELECT tag, event_date, title FROM catalysts WHERE symbol_id = :sid "
                    "AND event_date >= :since AND tag IN ('order','capex','approval','acquisition','results','fund_raise','rating') "
                    "ORDER BY event_date DESC LIMIT 3"
                ),
                {"sid": symbol_id, "since": date.today() - timedelta(days=30)},
            )
        ).all()
        for r in recent:
            urgency.append(f"{TAG_LABELS.get(r.tag, r.tag)} on {r.event_date:%d %b}: {(r.title or '')[:110]}")
        out["urgency"] = urgency
        return out

    async def _shariah(self, symbol_id) -> dict | None:
        from app.application.services.shariah_screen_service import describe

        return describe(await _shariah_row(self._session, symbol_id))

    async def _range_52w(self, symbol_id: UUID, asof: date) -> tuple[Decimal | None, Decimal | None]:
        start = asof - timedelta(days=365)
        rows = (
            await self._session.execute(
                select(
                    DailyPriceModel.high * DailyPriceModel.adj_factor,
                    DailyPriceModel.low * DailyPriceModel.adj_factor,
                )
                .where(DailyPriceModel.symbol_id == symbol_id)
                .where(DailyPriceModel.trading_date >= start)
                .where(DailyPriceModel.trading_date <= asof)
            )
        ).all()
        if not rows:
            return None, None
        highs = [_dec(h) for h, _ in rows if h is not None]
        lows = [_dec(lo) for _, lo in rows if lo is not None]
        return (max(highs) if highs else None, min(lows) if lows else None)

    async def _close_on_or_before(self, symbol_id: UUID, target: date) -> Decimal | None:
        row = (
            await self._session.execute(
                select(DailyPriceModel.close * DailyPriceModel.adj_factor)
                .where(DailyPriceModel.symbol_id == symbol_id)
                .where(DailyPriceModel.trading_date <= target)
                .order_by(DailyPriceModel.trading_date.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        return _dec(row)

    async def _price_cagr(self, symbol_id: UUID, asof: date, close: Decimal | None) -> GrowthBox:
        y1 = await self._close_on_or_before(symbol_id, asof - timedelta(days=365))
        y3 = await self._close_on_or_before(symbol_id, asof - timedelta(days=365 * 3))
        y5 = await self._close_on_or_before(symbol_id, asof - timedelta(days=365 * 5))
        return GrowthBox(
            label="Price CAGR",
            y1=_cagr(y1, close, 1),
            y3=_cagr(y3, close, 3),
            y5=_cagr(y5, close, 5),
        )


def _to_period(row: FundamentalsPeriodModel) -> PeriodRow:
    sales = _dec(row.sales_cr)
    op = _dec(row.operating_profit_cr)
    cfo = _dec(row.cfo_cr)
    capex = _dec(row.capex_cr)
    fcf = None
    if cfo is not None and capex is not None:
        fcf = cfo - abs(capex)
    elif cfo is not None:
        fcf = cfo
    return PeriodRow(
        period_end=row.period_end,
        period_type=row.period_type,
        fiscal_quarter=row.fiscal_quarter,
        source=row.source,
        sales_cr=sales,
        operating_profit_cr=op,
        opm_pct=_opm(sales, op),
        ebit_cr=_dec(row.ebit_cr),
        ebitda_cr=_dec(row.ebitda_cr),
        pat_cr=_dec(row.pat_cr),
        eps_basic=_dec(row.eps_basic),
        equity_cr=_dec(row.equity_cr),
        total_debt_cr=_dec(row.total_debt_cr),
        total_assets_cr=_dec(row.total_assets_cr),
        cash_cr=_dec(row.cash_cr),
        cfo_cr=cfo,
        capex_cr=capex,
        fcf_cr=fcf,
    )


def _ttm(quarters: list[PeriodRow]) -> PeriodRow | None:
    last = quarters[-4:]
    if len(last) < 4:
        return None
    def add(attr: str) -> Decimal | None:
        vals = [getattr(p, attr) for p in last]
        if any(v is None for v in vals):
            return None
        return sum(vals, Decimal(0))

    sales = add("sales_cr")
    op = add("operating_profit_cr")
    return PeriodRow(
        period_end=last[-1].period_end,
        period_type="T",
        fiscal_quarter="TTM",
        source=last[-1].source,
        sales_cr=sales,
        operating_profit_cr=op,
        opm_pct=_opm(sales, op),
        ebit_cr=add("ebit_cr"),
        ebitda_cr=add("ebitda_cr"),
        pat_cr=add("pat_cr"),
        eps_basic=add("eps_basic"),
        equity_cr=last[-1].equity_cr,
        total_debt_cr=last[-1].total_debt_cr,
        total_assets_cr=last[-1].total_assets_cr,
        cash_cr=last[-1].cash_cr,
        cfo_cr=add("cfo_cr"),
        capex_cr=add("capex_cr"),
        fcf_cr=add("fcf_cr"),
    )


def _level_growth(annuals: list[PeriodRow], attr: str, ttm: Decimal | None) -> GrowthBox:
    def at(years: int) -> Decimal | None:
        if len(annuals) < years + 1:
            return None
        return _cagr(getattr(annuals[-(years + 1)], attr), getattr(annuals[-1], attr), years)

    y1 = None
    if ttm is not None and len(annuals) >= 2:
        # TTM vs same-length year-ago TTM is nicer; we only have annual last vs TTM
        prev = getattr(annuals[-1], attr)
        y1 = _cagr(prev, ttm, 1) if prev else None
    elif len(annuals) >= 2:
        y1 = _cagr(getattr(annuals[-2], attr), getattr(annuals[-1], attr), 1)
    return GrowthBox(label=attr, y1=y1, y3=at(3), y5=at(5))


async def _shariah_row(session, symbol_id):
    from app.infrastructure.persistence.models import ShariahScreenModel

    return (
        await session.execute(
            select(ShariahScreenModel).where(ShariahScreenModel.symbol_id == symbol_id)
        )
    ).scalar_one_or_none()


def _fuel(metrics: DailyMetricsModel | None) -> dict | None:
    from app.application.services.fuel import fuel_read

    if metrics is None:
        return None

    def f(v) -> float | None:
        return float(v) if v is not None else None

    read = fuel_read(
        close=f(metrics.close),
        sma_50=f(metrics.sma_50),
        sma_200=f(metrics.sma_200),
        ext_atr=f(metrics.ext_atr),
        run_pct=f(metrics.run_pct),
        bursts_3m=metrics.bursts_3m,
        days_since_burst=metrics.days_since_burst,
        vcp_ready=metrics.vcp_ready,
        bb_squeeze=metrics.bb_squeeze,
    )
    return {
        "state": read.state if read else None,
        "label": read.label if read else None,
        "reasons": list(read.reasons) if read else [],
        "rs_1m": metrics.rs_1m,
        "rs_chg_1m": metrics.rs_chg_1m,
        "rs_line_high": metrics.rs_line_high,
        "rs_line_leads": metrics.rs_line_leads,
        "ext_atr": _dec(metrics.ext_atr),
        "bursts_3m": metrics.bursts_3m,
        "days_since_burst": metrics.days_since_burst,
        "run_pct": _dec(metrics.run_pct),
        "down_capture": _dec(metrics.down_capture),
    }
