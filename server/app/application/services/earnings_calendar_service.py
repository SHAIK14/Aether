"""Earnings calendar from NSE broadcast dates + statement levels.

PDF filings often store the *broadcast day* as period_end (no quarter in the
announcement text). Levels then come from Yahoo / NSE XBRL for the latest
quarter on or before that day — not an exact date match.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.print_quality import FORMULA, print_quality
from app.infrastructure.persistence.models import (
    FundamentalsPeriodModel,
    NseFilingModel,
    SymbolMetaModel,
    SymbolModel,
)

IST = timezone(timedelta(hours=5, minutes=30))
Q_MONTHS = {3, 6, 9, 12}
LOOKBACK_DAYS = 140


@dataclass(frozen=True, slots=True)
class EarningsEvent:
    symbol: str
    name: str
    broadcast_date: date
    broadcast_at: datetime | None
    period_end: date
    fiscal_quarter: str | None
    sector: str | None
    industry: str | None
    market_cap_cr: Decimal | None
    sales_cr: Decimal | None
    operating_profit_cr: Decimal | None
    pat_cr: Decimal | None
    eps_basic: Decimal | None
    sales_yoy: Decimal | None
    opm_yoy_pp: Decimal | None
    quality: str | None
    source: str
    status: str


@dataclass(frozen=True, slots=True)
class EarningsCalendar:
    date_from: date
    date_to: date
    formula: str
    events: list[EarningsEvent]
    counts: dict[str, int]


def _opm(sales: Decimal | None, op: Decimal | None) -> Decimal | None:
    if sales is None or op is None or sales == 0:
        return None
    return (op / sales) * Decimal("100")


def _yoy(now: Decimal | None, then: Decimal | None) -> Decimal | None:
    if now is None or then is None or then == 0:
        return None
    return (now / then) - Decimal("1")


def _dec(v) -> Decimal | None:
    if v is None:
        return None
    return Decimal(str(v))


def _usable(row: FundamentalsPeriodModel | None) -> bool:
    if row is None:
        return False
    return row.sales_cr is not None or row.pat_cr is not None


def looks_like_quarter_end(d: date | None) -> bool:
    return d is not None and d.month in Q_MONTHS and d.day >= 28


def _rank(row: FundamentalsPeriodModel) -> tuple:
    nse = 0 if row.source == "nse" else 1
    has = 0 if _usable(row) else 1
    return (has, nse, -row.period_end.toordinal())


def pick_period(
    rows: list[FundamentalsPeriodModel],
    *,
    period_end: date | None,
    asof: date,
) -> FundamentalsPeriodModel | None:
    if not rows:
        return None
    if period_end and looks_like_quarter_end(period_end):
        exact = [r for r in rows if r.period_end == period_end]
        if exact:
            exact.sort(key=_rank)
            if _usable(exact[0]):
                return exact[0]
        lo, hi = period_end - timedelta(days=20), period_end + timedelta(days=20)
        near = [r for r in rows if lo <= r.period_end <= hi]
        if near:
            near.sort(key=_rank)
            if _usable(near[0]):
                return near[0]
    floor = asof
    ceiling = asof - timedelta(days=LOOKBACK_DAYS)
    window = [r for r in rows if ceiling <= r.period_end <= floor]
    if not window:
        window = [r for r in rows if r.period_end <= floor]
    if not window:
        return None
    window.sort(key=_rank)
    return window[0]


def pick_prior_year(
    rows: list[FundamentalsPeriodModel],
    period_end: date,
) -> FundamentalsPeriodModel | None:
    target = date(period_end.year - 1, period_end.month, period_end.day)
    lo, hi = target - timedelta(days=20), target + timedelta(days=20)
    near = [r for r in rows if lo <= r.period_end <= hi]
    if not near:
        return None
    near.sort(key=_rank)
    return near[0]


class EarningsCalendarService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def calendar(self, date_from: date, date_to: date) -> EarningsCalendar:
        start = datetime.combine(date_from, datetime.min.time(), tzinfo=IST)
        end = datetime.combine(
            date_to + timedelta(days=1),
            datetime.min.time(),
            tzinfo=IST,
        )
        stmt = (
            select(
                NseFilingModel,
                SymbolModel,
                SymbolMetaModel.sector,
                SymbolMetaModel.industry,
                SymbolMetaModel.market_cap_cr,
            )
            .join(SymbolModel, SymbolModel.symbol == NseFilingModel.symbol)
            .outerjoin(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(NseFilingModel.broadcast_at.is_not(None))
            .where(NseFilingModel.broadcast_at >= start)
            .where(NseFilingModel.broadcast_at < end)
            .order_by(NseFilingModel.broadcast_at.desc())
        )
        filing_rows = (await self._session.execute(stmt)).all()
        symbol_ids = {sym.id for _, sym, *_ in filing_rows}
        by_sym = await self._quarters(symbol_ids)

        events: list[EarningsEvent] = []
        for filing, sym, sector, industry, mcap in filing_rows:
            b_at = filing.broadcast_at
            b_date = b_at.astimezone(IST).date() if b_at else date_from
            asof = filing.period_end if looks_like_quarter_end(filing.period_end) else b_date
            quarters = by_sym.get(sym.id, [])
            cur = pick_period(quarters, period_end=filing.period_end, asof=asof)
            prior = pick_prior_year(quarters, cur.period_end) if cur else None
            sales = cur.sales_cr if cur else None
            op = cur.operating_profit_cr if cur else None
            prior_sales = prior.sales_cr if prior else None
            prior_op = prior.operating_profit_cr if prior else None
            sales_yoy = _yoy(_dec(sales), _dec(prior_sales))
            opm_yoy = None
            now_m = _opm(_dec(sales), _dec(op))
            then_m = _opm(_dec(prior_sales), _dec(prior_op))
            if now_m is not None and then_m is not None:
                opm_yoy = now_m - then_m
            events.append(
                EarningsEvent(
                    symbol=sym.symbol,
                    name=sym.name,
                    broadcast_date=b_date,
                    broadcast_at=b_at,
                    period_end=(cur.period_end if cur else filing.period_end) or asof,
                    fiscal_quarter=cur.fiscal_quarter if cur else None,
                    sector=sector,
                    industry=industry,
                    market_cap_cr=_dec(mcap),
                    sales_cr=_dec(sales),
                    operating_profit_cr=_dec(op),
                    pat_cr=_dec(cur.pat_cr) if cur else None,
                    eps_basic=_dec(cur.eps_basic) if cur else None,
                    sales_yoy=sales_yoy,
                    opm_yoy_pp=opm_yoy,
                    quality=print_quality(sales_yoy, opm_yoy),
                    source=cur.source if cur else "nse",
                    status=filing.status,
                )
            )

        events = _prefer_numbered(events)
        counts: dict[str, int] = {
            "excellent": 0,
            "great": 0,
            "good": 0,
            "ok": 0,
            "weak": 0,
            "unrated": 0,
            "total": len(events),
        }
        for e in events:
            if e.quality:
                counts[e.quality] = counts.get(e.quality, 0) + 1
            else:
                counts["unrated"] += 1

        return EarningsCalendar(
            date_from=date_from,
            date_to=date_to,
            formula=FORMULA,
            events=events,
            counts=counts,
        )

    async def _quarters(self, symbol_ids: set[UUID]) -> dict[UUID, list[FundamentalsPeriodModel]]:
        out: dict[UUID, list[FundamentalsPeriodModel]] = defaultdict(list)
        if not symbol_ids:
            return out
        rows = (
            await self._session.execute(
                select(FundamentalsPeriodModel)
                .where(FundamentalsPeriodModel.symbol_id.in_(symbol_ids))
                .where(FundamentalsPeriodModel.period_type == "Q")
            )
        ).scalars().all()
        for row in rows:
            out[row.symbol_id].append(row)
        return out


def _prefer_numbered(events: list[EarningsEvent]) -> list[EarningsEvent]:
    """One row per symbol + broadcast day — keep the copy that has levels."""
    best: dict[tuple[str, date], EarningsEvent] = {}
    order: list[tuple[str, date]] = []
    for e in events:
        key = (e.symbol, e.broadcast_date)
        cur = best.get(key)
        if cur is None:
            best[key] = e
            order.append(key)
            continue
        if e.sales_cr is not None and cur.sales_cr is None:
            best[key] = e
        elif e.quality and not cur.quality:
            best[key] = e
    return [best[k] for k in order]
