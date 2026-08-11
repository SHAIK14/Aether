"""NSE bulk / block deals → smart_deals."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.reports import NseReportsClient, is_hft, load_hft_needles
from app.infrastructure.persistence.models import SmartDealModel


@dataclass(slots=True)
class DealsIngestResult:
    upserted: int
    asof: date | None


@dataclass(slots=True)
class DealRow:
    trade_date: date
    kind: str
    symbol: str
    client_name: str
    side: str
    qty: int
    price: Decimal
    value_cr: Decimal
    hft: bool
    in_universe: bool


@dataclass(slots=True)
class DealsTape:
    asof: date | None
    formula: str
    buy_cr: Decimal
    sell_cr: Decimal
    net_cr: Decimal
    rows: list[DealRow]


class NseDealsService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseReportsClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseReportsClient()

    async def ingest(self) -> DealsIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_DEALS.value)
        await self._session.commit()
        try:
            import asyncio

            rows = await asyncio.to_thread(self._client.latest_deals)
            id_map = await self._symbols.get_active_symbol_id_map()
            needles = load_hft_needles()
            payload = []
            asof: date | None = None
            for r in rows:
                asof = r.trade_date if asof is None or r.trade_date > asof else asof
                value = (Decimal(r.qty) * r.price / Decimal("10000000")).quantize(Decimal("0.0001"))
                payload.append(
                    {
                        "id": uuid4(),
                        "trade_date": r.trade_date,
                        "kind": r.kind,
                        "symbol": r.symbol,
                        "symbol_id": id_map.get(r.symbol),
                        "client_name": r.client_name,
                        "side": r.side,
                        "qty": r.qty,
                        "price": r.price,
                        "value_cr": value,
                        "hft": is_hft(r.client_name, needles),
                    }
                )
            n = 0
            if payload:
                stmt = insert(SmartDealModel).values(payload)
                stmt = stmt.on_conflict_do_nothing(constraint="uq_smart_deals_row")
                result = await self._session.execute(stmt)
                n = result.rowcount or 0
            await self._sync_runs.complete_success(run.id, len(payload))
            await self._session.commit()
            return DealsIngestResult(upserted=n, asof=asof)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise

    async def tape(
        self,
        *,
        trade_date: date | None = None,
        kind: str = "all",
        symbol: str | None = None,
        hide_hft: bool = False,
        limit: int = 400,
    ) -> DealsTape:
        asof = trade_date or (
            await self._session.execute(select(func.max(SmartDealModel.trade_date)))
        ).scalar_one_or_none()
        empty = DealsTape(
            asof=asof,
            formula="NSE bulk (≥0.5% equity) + block (≥₹10 Cr). HFT = published name list, not a score.",
            buy_cr=Decimal("0"),
            sell_cr=Decimal("0"),
            net_cr=Decimal("0"),
            rows=[],
        )
        if asof is None:
            return empty
        stmt = select(SmartDealModel).where(SmartDealModel.trade_date == asof)
        if kind in {"bulk", "block"}:
            stmt = stmt.where(SmartDealModel.kind == kind)
        if symbol:
            stmt = stmt.where(SmartDealModel.symbol == symbol.upper())
        if hide_hft:
            stmt = stmt.where(SmartDealModel.hft.is_(False))
        stmt = stmt.order_by(SmartDealModel.value_cr.desc()).limit(min(limit, 1000))
        found = (await self._session.execute(stmt)).scalars().all()
        rows = [
            DealRow(
                trade_date=r.trade_date,
                kind=r.kind,
                symbol=r.symbol,
                client_name=r.client_name,
                side=r.side,
                qty=int(r.qty),
                price=Decimal(str(r.price)),
                value_cr=Decimal(str(r.value_cr)),
                hft=bool(r.hft),
                in_universe=r.symbol_id is not None,
            )
            for r in found
        ]
        buy = sum((r.value_cr for r in rows if r.side == "buy"), Decimal("0"))
        sell = sum((r.value_cr for r in rows if r.side == "sell"), Decimal("0"))
        return DealsTape(
            asof=asof,
            formula=empty.formula,
            buy_cr=buy,
            sell_cr=sell,
            net_cr=buy - sell,
            rows=rows,
        )
