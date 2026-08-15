"""Same-industry peer comparison for the stock dossier -- derived entirely
from data already ingested (symbol_meta, daily_prices, daily_metrics), no
new fetching. Peers are ranked by market cap (largest first, matching how
sector/industry peer lists are conventionally ordered) within the target
symbol's own `industry` (the finer-grained NSE taxonomy field, not sector --
"Pharmaceuticals" not "Healthcare"), the same field the RS peer_rank/
peer_count already group by.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    DailyPriceModel,
    SymbolMetaModel,
    SymbolModel,
)


def _dec(v) -> Decimal | None:
    return None if v is None else Decimal(str(v))


@dataclass(frozen=True, slots=True)
class PeerRow:
    symbol: str
    name: str
    close: Decimal | None
    change_pct: Decimal | None
    market_cap_cr: Decimal | None
    trailing_pe: Decimal | None
    rs_rating: int | None


@dataclass(frozen=True, slots=True)
class PeersResult:
    industry: str | None
    peers: list[PeerRow]


class PeersService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, symbol_id: UUID, *, limit: int = 8) -> PeersResult:
        industry = (
            await self._session.execute(
                select(SymbolMetaModel.industry).where(SymbolMetaModel.symbol_id == symbol_id)
            )
        ).scalar_one_or_none()
        if not industry:
            return PeersResult(industry=None, peers=[])

        latest_price = (
            select(
                DailyPriceModel.symbol_id,
                func.max(DailyPriceModel.trading_date).label("td"),
            )
            .group_by(DailyPriceModel.symbol_id)
            .subquery()
        )
        latest_metrics = (
            select(
                DailyMetricsModel.symbol_id,
                func.max(DailyMetricsModel.asof_date).label("ad"),
            )
            .group_by(DailyMetricsModel.symbol_id)
            .subquery()
        )

        stmt = (
            select(
                SymbolModel.symbol,
                SymbolModel.name,
                DailyPriceModel.close,
                DailyPriceModel.change_pct,
                SymbolMetaModel.market_cap_cr,
                SymbolMetaModel.trailing_pe,
                DailyMetricsModel.rs_rating,
            )
            .select_from(SymbolMetaModel)
            .join(SymbolModel, SymbolModel.id == SymbolMetaModel.symbol_id)
            .outerjoin(
                latest_price,
                latest_price.c.symbol_id == SymbolMetaModel.symbol_id,
            )
            .outerjoin(
                DailyPriceModel,
                (DailyPriceModel.symbol_id == latest_price.c.symbol_id)
                & (DailyPriceModel.trading_date == latest_price.c.td),
            )
            .outerjoin(
                latest_metrics,
                latest_metrics.c.symbol_id == SymbolMetaModel.symbol_id,
            )
            .outerjoin(
                DailyMetricsModel,
                (DailyMetricsModel.symbol_id == latest_metrics.c.symbol_id)
                & (DailyMetricsModel.asof_date == latest_metrics.c.ad),
            )
            .where(SymbolMetaModel.industry == industry)
            .where(SymbolMetaModel.symbol_id != symbol_id)
            .order_by(SymbolMetaModel.market_cap_cr.desc().nulls_last())
            .limit(limit)
        )
        rows = (await self._session.execute(stmt)).all()
        peers = [
            PeerRow(
                symbol=r.symbol,
                name=r.name,
                close=_dec(r.close),
                change_pct=_dec(r.change_pct),
                market_cap_cr=_dec(r.market_cap_cr),
                trailing_pe=_dec(r.trailing_pe),
                rs_rating=r.rs_rating,
            )
            for r in rows
        ]
        return PeersResult(industry=industry, peers=peers)
