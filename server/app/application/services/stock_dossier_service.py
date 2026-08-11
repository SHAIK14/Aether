"""One-stock dossier: snapshot + statement grids from what we store.

Not a Screener clone. No about-text, shareholding, concalls, or BSE-only names.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import Symbol
from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    DailyPriceModel,
    FundamentalsPeriodModel,
    SymbolMetaModel,
)


def _dec(v) -> Decimal | None:
    if v is None:
        return None
    return Decimal(str(v))


def _usable(row: FundamentalsPeriodModel) -> bool:
    return row.sales_cr is not None or row.pat_cr is not None


def _cagr(start: Decimal | None, end: Decimal | None, years: int) -> Decimal | None:
    if start is None or end is None or years <= 0 or start <= 0:
        return None
    return (end / start) ** (Decimal(1) / Decimal(years)) - Decimal(1)


def _opm(sales: Decimal | None, op: Decimal | None) -> Decimal | None:
    if sales is None or op is None or sales == 0:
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
    high_52w: Decimal | None
    low_52w: Decimal | None
    pct_from_52w_high: Decimal | None
    market_cap_cr: Decimal | None
    trailing_pe: Decimal | None
    price_to_book: Decimal | None
    dividend_yield: Decimal | None
    beta: Decimal | None
    book_value: Decimal | None
    rs_rating: int | None
    sma_50: Decimal | None
    sma_200: Decimal | None
    above_sma50: bool | None
    above_sma200: bool | None
    peer_rank: int | None
    peer_count: int | None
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
        pct_52w = None
        if close is not None and high_52w not in (None, Decimal(0)):
            pct_52w = (close / high_52w - Decimal(1)) * Decimal("100")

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
            high_52w=high_52w,
            low_52w=low_52w,
            pct_from_52w_high=pct_52w,
            market_cap_cr=_dec(meta.market_cap_cr) if meta else None,
            trailing_pe=_dec(meta.trailing_pe) if meta else None,
            price_to_book=_dec(meta.price_to_book) if meta else None,
            dividend_yield=_dec(meta.dividend_yield) if meta else None,
            beta=_dec(meta.beta) if meta else None,
            book_value=book,
            rs_rating=metrics.rs_rating if metrics else None,
            sma_50=sma50,
            sma_200=sma200,
            above_sma50=(close > sma50) if close is not None and sma50 is not None else None,
            above_sma200=(close > sma200) if close is not None and sma200 is not None else None,
            peer_rank=metrics.peer_rank if metrics else None,
            peer_count=metrics.peer_count if metrics else None,
            quarters=quarters,
            annuals=annuals,
            ttm=ttm,
            sales_growth=_level_growth(annuals, "sales_cr", ttm.sales_cr if ttm else None),
            profit_growth=_level_growth(annuals, "pat_cr", ttm.pat_cr if ttm else None),
            price_cagr=await self._price_cagr(symbol.id, asof, close),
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
                "Not Screener’s 10y Capitaline tape. No shareholding / concalls / about-text. "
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
        best: dict[tuple[str, date], FundamentalsPeriodModel] = {}
        for row in rows:
            key = (row.period_type, row.period_end)
            cur = best.get(key)
            if cur is None:
                best[key] = row
                continue
            if row.source == "nse" and _usable(row):
                best[key] = row
            elif not _usable(cur) and _usable(row):
                best[key] = row
        out = [_to_period(r) for r in best.values()]
        out.sort(key=lambda p: (p.period_type, p.period_end))
        return out

    async def _range_52w(self, symbol_id: UUID, asof: date) -> tuple[Decimal | None, Decimal | None]:
        start = asof - timedelta(days=365)
        rows = (
            await self._session.execute(
                select(DailyPriceModel.high, DailyPriceModel.low)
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
                select(DailyPriceModel.close)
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
