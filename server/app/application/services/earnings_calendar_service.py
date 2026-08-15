"""Earnings calendar from NSE broadcast dates + statement levels.

PDF filings often store the *broadcast day* as period_end (no quarter in the
announcement text). Levels then come from Yahoo / NSE XBRL for the latest
quarter on or before that day — not an exact date match.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.print_quality import FORMULA, print_quality
from app.infrastructure.persistence.models import (
    BoardMeetingModel,
    DailyMetricsModel,
    DailyPriceModel,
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
    opm_pct: Decimal | None
    sales_yoy: Decimal | None
    pat_yoy: Decimal | None
    eps_yoy: Decimal | None
    sales_qoq: Decimal | None
    pat_qoq: Decimal | None
    opm_yoy_pp: Decimal | None
    quality: str | None
    source: str
    status: str
    rs_rating: int | None = None
    pct_from_52w_high: Decimal | None = None
    delivery_pct: Decimal | None = None


@dataclass(frozen=True, slots=True)
class EarningsCalendar:
    date_from: date
    date_to: date
    formula: str
    events: list[EarningsEvent]
    counts: dict[str, int]


_MIN_SALES_CR = Decimal("1")


def _opm(sales: Decimal | None, op: Decimal | None) -> Decimal | None:
    # Below ~₹1 Cr quarterly sales, op/sales is numerically unstable (a company
    # with ₹0.02 Cr sales can show OPM in the tens of thousands of percent) —
    # undefined, not just "small", so return None rather than a real-looking
    # but meaningless number. Same principle as the CAGR undefined-endpoint fix.
    if sales is None or op is None or abs(sales) < _MIN_SALES_CR:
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


_SOURCE_RANK = {"bse": 0, "nse": 1, "yahoo": 2}


def _rank(row: FundamentalsPeriodModel) -> tuple:
    # "bse" is BSE's own already-parsed results snapshot (no XBRL/PDF
    # parsing on our end) -- more reliable than "nse" (rarely succeeds) and
    # fresher than "yahoo" (a rolling-window aggregator with its own lag).
    src = _SOURCE_RANK.get(row.source, 3)
    has = 0 if _usable(row) else 1
    return (has, src, -row.period_end.toordinal())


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


def pick_prev_quarter(
    rows: list[FundamentalsPeriodModel],
    period_end: date,
) -> FundamentalsPeriodModel | None:
    """Immediate prior quarter (QoQ), preferring NSE + usable levels."""
    earlier = [r for r in rows if r.period_end < period_end]
    if not earlier:
        return None
    by_end: dict[date, list[FundamentalsPeriodModel]] = defaultdict(list)
    for r in earlier:
        by_end[r.period_end].append(r)
    for end in sorted(by_end.keys(), reverse=True):
        best = sorted(by_end[end], key=_rank)[0]
        if _usable(best):
            return best
    return None


def _empty_print_fields() -> dict:
    return {
        "sales_cr": None,
        "operating_profit_cr": None,
        "pat_cr": None,
        "eps_basic": None,
        "opm_pct": None,
        "sales_yoy": None,
        "pat_yoy": None,
        "eps_yoy": None,
        "sales_qoq": None,
        "pat_qoq": None,
        "opm_yoy_pp": None,
        "quality": None,
    }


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
            prev_q = pick_prev_quarter(quarters, cur.period_end) if cur else None

            sales = _dec(cur.sales_cr) if cur else None
            op = _dec(cur.operating_profit_cr) if cur else None
            pat = _dec(cur.pat_cr) if cur else None
            eps = _dec(cur.eps_basic) if cur else None
            prior_sales = _dec(prior.sales_cr) if prior else None
            prior_op = _dec(prior.operating_profit_cr) if prior else None
            prior_pat = _dec(prior.pat_cr) if prior else None
            prior_eps = _dec(prior.eps_basic) if prior else None
            prev_sales = _dec(prev_q.sales_cr) if prev_q else None
            prev_pat = _dec(prev_q.pat_cr) if prev_q else None

            sales_yoy = _yoy(sales, prior_sales)
            pat_yoy = _yoy(pat, prior_pat)
            eps_yoy = _yoy(eps, prior_eps)
            sales_qoq = _yoy(sales, prev_sales)
            pat_qoq = _yoy(pat, prev_pat)
            now_m = _opm(sales, op)
            then_m = _opm(prior_sales, prior_op)
            opm_yoy = (now_m - then_m) if now_m is not None and then_m is not None else None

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
                    sales_cr=sales,
                    operating_profit_cr=op,
                    pat_cr=pat,
                    eps_basic=eps,
                    opm_pct=now_m,
                    sales_yoy=sales_yoy,
                    pat_yoy=pat_yoy,
                    eps_yoy=eps_yoy,
                    sales_qoq=sales_qoq,
                    pat_qoq=pat_qoq,
                    opm_yoy_pp=opm_yoy,
                    quality=print_quality(sales_yoy, opm_yoy),
                    source=cur.source if cur else "nse",
                    status=filing.status,
                )
            )

        events = _prefer_numbered(events)

        # Upcoming: real NSE "Board Meeting Intimation" dates (company-announced,
        # not predicted). Skip anyone who already reported in this window —
        # their board meeting for THIS quarter is done; a leftover intimation
        # row for a future quarter would be a rare false "still upcoming".
        today = datetime.now(IST).date()
        bm_stmt = (
            select(
                BoardMeetingModel,
                SymbolModel,
                SymbolMetaModel.sector,
                SymbolMetaModel.industry,
                SymbolMetaModel.market_cap_cr,
            )
            .join(SymbolModel, SymbolModel.id == BoardMeetingModel.symbol_id)
            .outerjoin(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(BoardMeetingModel.meeting_date >= max(today, date_from))
            .where(BoardMeetingModel.meeting_date <= date_to)
            .order_by(BoardMeetingModel.meeting_date.asc())
        )
        upcoming_ids: set[UUID] = set()
        for bm, sym, sector, industry, mcap in (await self._session.execute(bm_stmt)).all():
            if sym.id in symbol_ids:
                continue
            upcoming_ids.add(sym.id)
            events.append(
                EarningsEvent(
                    symbol=sym.symbol,
                    name=sym.name,
                    broadcast_date=bm.meeting_date,
                    broadcast_at=bm.announced_at,
                    period_end=bm.meeting_date,
                    fiscal_quarter=None,
                    sector=sector,
                    industry=industry,
                    market_cap_cr=_dec(mcap),
                    source="nse",
                    status="scheduled",
                    **_empty_print_fields(),
                )
            )

        tape = await self._tape_context(symbol_ids | upcoming_ids)
        if tape:
            patched: list[EarningsEvent] = []
            for e in events:
                ctx = tape.get(e.symbol)
                if not ctx:
                    patched.append(e)
                    continue
                patched.append(
                    replace(
                        e,
                        rs_rating=ctx.get("rs_rating"),  # type: ignore[arg-type]
                        pct_from_52w_high=ctx.get("pct_from_52w_high"),  # type: ignore[arg-type]
                        delivery_pct=ctx.get("delivery_pct"),  # type: ignore[arg-type]
                    )
                )
            events = patched

        counts: dict[str, int] = {
            "excellent": 0,
            "great": 0,
            "good": 0,
            "ok": 0,
            "weak": 0,
            "unrated": 0,
            "upcoming": 0,
            "filed": 0,
            "total": len(events),
        }
        for e in events:
            if e.status == "scheduled":
                counts["upcoming"] += 1
            else:
                counts["filed"] += 1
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

    async def _tape_context(
        self, symbol_ids: set[UUID]
    ) -> dict[str, dict[str, Decimal | int | None]]:
        """Latest RS · % vs 52W high · delivery for symbols on the blotter."""
        if not symbol_ids:
            return {}

        asof = (
            await self._session.execute(select(func.max(DailyMetricsModel.asof_date)))
        ).scalar_one_or_none()
        rs_by_id: dict[UUID, int | None] = {}
        if asof is not None:
            rs_rows = (
                await self._session.execute(
                    select(DailyMetricsModel.symbol_id, DailyMetricsModel.rs_rating).where(
                        DailyMetricsModel.asof_date == asof,
                        DailyMetricsModel.symbol_id.in_(symbol_ids),
                    )
                )
            ).all()
            rs_by_id = {sid: rs for sid, rs in rs_rows}

        # Latest price row per symbol (delivery + close)
        latest_sq = (
            select(
                DailyPriceModel.symbol_id,
                func.max(DailyPriceModel.trading_date).label("td"),
            )
            .where(DailyPriceModel.symbol_id.in_(symbol_ids))
            .group_by(DailyPriceModel.symbol_id)
            .subquery()
        )
        price_rows = (
            await self._session.execute(
                select(
                    DailyPriceModel.symbol_id,
                    SymbolModel.symbol,
                    DailyPriceModel.close,
                    DailyPriceModel.delivery_pct,
                    DailyPriceModel.trading_date,
                )
                .join(SymbolModel, SymbolModel.id == DailyPriceModel.symbol_id)
                .join(
                    latest_sq,
                    (latest_sq.c.symbol_id == DailyPriceModel.symbol_id)
                    & (latest_sq.c.td == DailyPriceModel.trading_date),
                )
            )
        ).all()

        # 52W high through latest trade date per symbol
        high_sq = (
            select(
                DailyPriceModel.symbol_id,
                func.max(DailyPriceModel.high * DailyPriceModel.adj_factor).label("high_52w"),
            )
            .where(DailyPriceModel.symbol_id.in_(symbol_ids))
            .where(DailyPriceModel.trading_date >= func.current_date() - 400)
            .group_by(DailyPriceModel.symbol_id)
            .subquery()
        )
        high_rows = (
            await self._session.execute(
                select(high_sq.c.symbol_id, high_sq.c.high_52w)
            )
        ).all()
        high_by_id = {sid: _dec(h) for sid, h in high_rows}

        out: dict[str, dict[str, Decimal | int | None]] = {}
        for sid, symbol, close, deliv, _td in price_rows:
            close_d = _dec(close)
            high = high_by_id.get(sid)
            pct_52 = None
            if close_d is not None and high is not None and high != 0:
                pct_52 = (close_d / high - Decimal(1)) * Decimal(100)
            out[symbol] = {
                "rs_rating": rs_by_id.get(sid),
                "pct_from_52w_high": pct_52,
                "delivery_pct": _dec(deliv),
            }
        # Symbols with RS but no price row yet
        id_to_sym = {
            sid: sym
            for sid, sym, *_ in (
                await self._session.execute(
                    select(SymbolModel.id, SymbolModel.symbol).where(SymbolModel.id.in_(symbol_ids))
                )
            ).all()
        }
        for sid, rs in rs_by_id.items():
            sym = id_to_sym.get(sid)
            if not sym:
                continue
            if sym not in out:
                out[sym] = {
                    "rs_rating": rs,
                    "pct_from_52w_high": None,
                    "delivery_pct": None,
                }
            elif out[sym]["rs_rating"] is None:
                out[sym]["rs_rating"] = rs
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
