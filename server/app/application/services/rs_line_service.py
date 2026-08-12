"""RS Line = adj stock close / chosen index close (+ dual rebased overlay series)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.persistence.models import DailyPriceModel, IndexPriceModel, MarketIndexModel

# Desk defaults for the stock-page dropdown (must exist in market_indices).
MAJOR_INDEX_CODES = (
    "NIFTY50",
    "NIFTY500",
    "NIFTYBANK",
    "NIFTYIT",
    "NIFTYMIDCAP150",
    "NIFTYSMALLCAP250",
    "NIFTYNEXT50",
    "NIFTYFINANCIALSERVICES",
    "NIFTYPHARMA",
    "NIFTYAUTO",
    "NIFTYMETAL",
    "NIFTYREALTY",
    "NIFTYFMCG",
)


@dataclass(frozen=True, slots=True)
class RsLinePoint:
    date: date
    ratio: Decimal
    stock_close: Decimal
    index_close: Decimal
    stock_rebased: Decimal
    index_rebased: Decimal


@dataclass(frozen=True, slots=True)
class RsLineSeries:
    symbol: str
    index_code: str
    index_name: str
    formula: str
    rising: bool | None
    points: list[RsLinePoint]
    indices: list[tuple[str, str]]  # (code, name) for UI dropdown


class RsLineService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def series(
        self,
        symbol_id: UUID,
        symbol: str,
        *,
        sessions: int = 126,
        index_code: str = "NIFTY50",
    ) -> RsLineSeries:
        code = (index_code or "NIFTY50").strip().upper().replace(" ", "")
        aliases = {
            "NIFTY50": ["NIFTY50", "NIFTY 50"],
            "NIFTYBANK": ["NIFTYBANK", "BANKNIFTY"],
        }
        codes = aliases.get(code, [code])

        start = date.today() - timedelta(days=max(sessions * 2, 400))
        idx_rows = (
            await self._session.execute(
                select(IndexPriceModel.trading_date, IndexPriceModel.close, IndexPriceModel.code)
                .where(IndexPriceModel.code.in_(codes))
                .where(IndexPriceModel.trading_date >= start)
                .order_by(IndexPriceModel.trading_date)
            )
        ).all()
        idx: dict[date, Decimal] = {}
        used_code = code
        for d, c, cd in idx_rows:
            if d not in idx and c is not None:
                idx[d] = Decimal(str(c))
                used_code = cd

        name_row = (
            await self._session.execute(
                select(MarketIndexModel.name).where(MarketIndexModel.code == used_code)
            )
        ).scalar_one_or_none()
        index_name = name_row or used_code

        stock_rows = (
            await self._session.execute(
                select(
                    DailyPriceModel.trading_date,
                    DailyPriceModel.close * DailyPriceModel.adj_factor,
                )
                .where(DailyPriceModel.symbol_id == symbol_id)
                .where(DailyPriceModel.trading_date >= start)
                .order_by(DailyPriceModel.trading_date)
            )
        ).all()

        raw: list[tuple[date, Decimal, Decimal]] = []
        for d, sc in stock_rows:
            ic = idx.get(d)
            if ic is None or sc is None or Decimal(str(sc)) <= 0 or ic <= 0:
                continue
            raw.append((d, Decimal(str(sc)), ic))

        if len(raw) > sessions:
            raw = raw[-sessions:]

        points: list[RsLinePoint] = []
        if raw:
            s0, i0 = raw[0][1], raw[0][2]
            for d, stock, index in raw:
                ratio = (stock / index).quantize(Decimal("0.00000001"))
                points.append(
                    RsLinePoint(
                        date=d,
                        ratio=ratio,
                        stock_close=stock,
                        index_close=index,
                        stock_rebased=(stock / s0 * Decimal(100)).quantize(Decimal("0.0001")),
                        index_rebased=(index / i0 * Decimal(100)).quantize(Decimal("0.0001")),
                    )
                )

        rising = None
        if len(points) >= 21:
            rising = points[-1].ratio >= points[-21].ratio

        indices = await self._major_indices()
        return RsLineSeries(
            symbol=symbol,
            index_code=used_code,
            index_name=index_name,
            formula=f"RS line = adj_close / {used_code}; overlay = both rebased to 100 at left of window",
            rising=rising,
            points=points,
            indices=indices,
        )

    async def _major_indices(self) -> list[tuple[str, str]]:
        rows = (
            await self._session.execute(
                select(MarketIndexModel.code, MarketIndexModel.name)
                .where(MarketIndexModel.code.in_(MAJOR_INDEX_CODES))
                .order_by(MarketIndexModel.code)
            )
        ).all()
        by = {c: n for c, n in rows}
        return [(c, by[c]) for c in MAJOR_INDEX_CODES if c in by]
