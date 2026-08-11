"""NSE cash FII/DII daily tape. NSDL sector Excel is WAF-blocked — not stored."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository
from app.infrastructure.nse.reports import NseReportsClient
from app.infrastructure.persistence.models import FiiDailyModel


@dataclass(slots=True)
class FiiIngestResult:
    asof: date | None
    upserted: int


@dataclass(slots=True)
class FiiDay:
    trade_date: date
    fii_buy_cr: Decimal | None
    fii_sell_cr: Decimal | None
    fii_net_cr: Decimal | None
    dii_buy_cr: Decimal | None
    dii_sell_cr: Decimal | None
    dii_net_cr: Decimal | None
    provisional: bool


@dataclass(slots=True)
class FiiTape:
    asof: date | None
    formula: str
    today: FiiDay | None
    series: list[FiiDay]


class FiiFlowService:
    def __init__(
        self,
        session: AsyncSession,
        sync_runs: SyncRunRepository,
        client: NseReportsClient | None = None,
    ) -> None:
        self._session = session
        self._sync_runs = sync_runs
        self._client = client or NseReportsClient()

    async def ingest(self) -> FiiIngestResult:
        import asyncio

        run = await self._sync_runs.create(SyncJobType.NSE_FII.value)
        await self._session.commit()
        try:
            day = await asyncio.to_thread(self._client.latest_fii)
            if day is None:
                await self._sync_runs.complete_success(run.id, 0)
                await self._session.commit()
                return FiiIngestResult(asof=None, upserted=0)
            stmt = insert(FiiDailyModel).values(
                trade_date=day.trade_date,
                fii_buy_cr=day.fii_buy_cr,
                fii_sell_cr=day.fii_sell_cr,
                fii_net_cr=day.fii_net_cr,
                dii_buy_cr=day.dii_buy_cr,
                dii_sell_cr=day.dii_sell_cr,
                dii_net_cr=day.dii_net_cr,
                provisional=True,
                source="nse",
            )
            stmt = stmt.on_conflict_do_update(
                index_elements=["trade_date"],
                set_={
                    "fii_buy_cr": stmt.excluded.fii_buy_cr,
                    "fii_sell_cr": stmt.excluded.fii_sell_cr,
                    "fii_net_cr": stmt.excluded.fii_net_cr,
                    "dii_buy_cr": stmt.excluded.dii_buy_cr,
                    "dii_sell_cr": stmt.excluded.dii_sell_cr,
                    "dii_net_cr": stmt.excluded.dii_net_cr,
                    "source": "nse",
                },
            )
            await self._session.execute(stmt)
            await self._sync_runs.complete_success(run.id, 1)
            await self._session.commit()
            return FiiIngestResult(asof=day.trade_date, upserted=1)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise

    async def tape(self, *, sessions: int = 63) -> FiiTape:
        sessions = max(10, min(sessions, 252))
        rows = (
            await self._session.execute(
                select(FiiDailyModel).order_by(FiiDailyModel.trade_date.desc()).limit(sessions)
            )
        ).scalars().all()
        series = [_to_day(r) for r in reversed(rows)]
        today = series[-1] if series else None
        return FiiTape(
            asof=today.trade_date if today else None,
            formula="NSE cash FII/DII (₹ Cr). Provisional on the print day. NSDL sector Excel is WAF-blocked — not stored.",
            today=today,
            series=series,
        )


def _to_day(r: FiiDailyModel) -> FiiDay:
    def d(v) -> Decimal | None:
        return Decimal(str(v)) if v is not None else None

    return FiiDay(
        trade_date=r.trade_date,
        fii_buy_cr=d(r.fii_buy_cr),
        fii_sell_cr=d(r.fii_sell_cr),
        fii_net_cr=d(r.fii_net_cr),
        dii_buy_cr=d(r.dii_buy_cr),
        dii_sell_cr=d(r.dii_sell_cr),
        dii_net_cr=d(r.dii_net_cr),
        provisional=bool(r.provisional),
    )
