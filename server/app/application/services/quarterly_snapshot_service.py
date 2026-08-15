"""Per-symbol quarterly EPS/Sales/OPM/ROE snapshot with QoQ/YoY %.

Same primitives (fundamentals_period) and the same yoy/opm math already used
by earnings_calendar_service (one quarter across many symbols) and
stock_dossier_service (annual-only ROE) -- this is the missing shape: the
last N quarters for ONE symbol, each with QoQ/YoY comparisons.

Free float is approximated as 100 - promoter_pct from shareholding_period
(NSE's own official Shareholding Pattern XBRL, already ingested for other
features) -- the standard simplified definition most platforms use. It's an
approximation (the precise SEBI/index definition also excludes certain
locked-in/strategic non-promoter holdings), not a literal "free float"
filing field, since NSE doesn't publish that as its own number per symbol.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    FundamentalsPeriodModel,
    ShareholdingPeriodModel,
    SymbolMetaModel,
)

_MIN_SALES_CR = Decimal("1")
_QOQ_MAX_GAP_DAYS = 110
_YOY_WINDOW_DAYS = 20
_SOURCE_RANK = {"bse": 0, "nse": 1, "yahoo": 2}


def _dec(v) -> Decimal | None:
    return None if v is None else Decimal(str(v))


def _opm(sales: Decimal | None, op: Decimal | None) -> Decimal | None:
    if sales is None or op is None or abs(sales) < _MIN_SALES_CR:
        return None
    return (op / sales) * Decimal("100")


def _roe(pat: Decimal | None, equity: Decimal | None) -> Decimal | None:
    if pat is None or equity is None or equity == 0:
        return None
    return (pat / equity) * Decimal("100")


def _pct_change(now: Decimal | None, then: Decimal | None) -> Decimal | None:
    if now is None or then is None or then == 0:
        return None
    return (now / then - Decimal(1)) * Decimal("100")


@dataclass(frozen=True, slots=True)
class QuarterlySnapshotRow:
    period_end: date
    fiscal_quarter: str | None
    eps_basic: Decimal | None
    eps_qoq: Decimal | None
    eps_yoy: Decimal | None
    sales_cr: Decimal | None
    sales_qoq: Decimal | None
    sales_yoy: Decimal | None
    opm_pct: Decimal | None
    roe_pct: Decimal | None


@dataclass(frozen=True, slots=True)
class QuarterlySnapshot:
    symbol: str
    sector: str | None = None
    industry: str | None = None
    market_cap_cr: Decimal | None = None
    rs_rating: int | None = None
    free_float_pct: Decimal | None = None
    rows: list[QuarterlySnapshotRow] = field(default_factory=list)


class QuarterlySnapshotService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, symbol_id: UUID, symbol: str, *, quarters: int = 5) -> QuarterlySnapshot:
        # Fetch extra trailing quarters purely as QoQ/YoY lookback fodder for
        # the oldest displayed quarter -- not shown, just compared against.
        fetched = list(
            (
                await self._session.execute(
                    select(FundamentalsPeriodModel)
                    .where(FundamentalsPeriodModel.symbol_id == symbol_id)
                    .where(FundamentalsPeriodModel.period_type == "Q")
                    .order_by(FundamentalsPeriodModel.period_end.desc())
                    .limit((quarters + 8) * 3)
                )
            )
            .scalars()
            .all()
        )
        # Multiple sources can now cover the same period_end (e.g. "bse" and
        # "yahoo" both have this quarter) -- one row per period, preferring
        # "bse" (BSE's own already-parsed snapshot, no XBRL/PDF parsing on
        # our end) over "nse" (rarely succeeds) over "yahoo" (a rolling-
        # window aggregator with its own update lag). Without this, the same
        # quarter could appear twice in the displayed list.
        best_by_period: dict[date, FundamentalsPeriodModel] = {}
        for r in fetched:
            cur = best_by_period.get(r.period_end)
            if cur is None or _SOURCE_RANK.get(r.source, 3) < _SOURCE_RANK.get(cur.source, 3):
                best_by_period[r.period_end] = r
        rows = sorted(best_by_period.values(), key=lambda r: r.period_end, reverse=True)[: quarters + 8]

        def prior_quarter(cur: FundamentalsPeriodModel) -> FundamentalsPeriodModel | None:
            for r in rows:
                if r.period_end < cur.period_end and (cur.period_end - r.period_end).days <= _QOQ_MAX_GAP_DAYS:
                    return r
            return None

        def prior_year(cur: FundamentalsPeriodModel) -> FundamentalsPeriodModel | None:
            target = date(cur.period_end.year - 1, cur.period_end.month, cur.period_end.day)
            lo, hi = target - timedelta(days=_YOY_WINDOW_DAYS), target + timedelta(days=_YOY_WINDOW_DAYS)
            for r in rows:
                if lo <= r.period_end <= hi:
                    return r
            return None

        out: list[QuarterlySnapshotRow] = []
        for cur in rows[:quarters]:
            prev_q = prior_quarter(cur)
            prev_y = prior_year(cur)

            eps = _dec(cur.eps_basic)
            sales = _dec(cur.sales_cr)
            op = _dec(cur.operating_profit_cr)
            pat = _dec(cur.pat_cr)
            equity = _dec(cur.equity_cr)

            out.append(
                QuarterlySnapshotRow(
                    period_end=cur.period_end,
                    fiscal_quarter=cur.fiscal_quarter,
                    eps_basic=eps,
                    eps_qoq=_pct_change(eps, _dec(prev_q.eps_basic) if prev_q else None),
                    eps_yoy=_pct_change(eps, _dec(prev_y.eps_basic) if prev_y else None),
                    sales_cr=sales,
                    sales_qoq=_pct_change(sales, _dec(prev_q.sales_cr) if prev_q else None),
                    sales_yoy=_pct_change(sales, _dec(prev_y.sales_cr) if prev_y else None),
                    opm_pct=_opm(sales, op),
                    roe_pct=_roe(pat, equity),
                )
            )

        meta = (
            await self._session.execute(
                select(SymbolMetaModel.market_cap_cr, SymbolMetaModel.sector, SymbolMetaModel.industry).where(
                    SymbolMetaModel.symbol_id == symbol_id
                )
            )
        ).first()
        mcap = meta.market_cap_cr if meta else None
        sector = meta.sector if meta else None
        industry = meta.industry if meta else None

        rs = (
            await self._session.execute(
                select(DailyMetricsModel.rs_rating)
                .where(DailyMetricsModel.symbol_id == symbol_id)
                .order_by(DailyMetricsModel.asof_date.desc())
                .limit(1)
            )
        ).scalar_one_or_none()

        promoter_pct = (
            await self._session.execute(
                select(ShareholdingPeriodModel.promoter_pct)
                .where(ShareholdingPeriodModel.symbol_id == symbol_id)
                .order_by(ShareholdingPeriodModel.period_end.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        free_float = (Decimal("100") - _dec(promoter_pct)) if promoter_pct is not None else None

        return QuarterlySnapshot(
            symbol=symbol,
            sector=sector,
            industry=industry,
            market_cap_cr=_dec(mcap),
            rs_rating=rs,
            free_float_pct=free_float,
            rows=out,
        )
