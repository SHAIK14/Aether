"""Audit Yahoo mcap vs shares_outstanding × our EOD close. No NSE quote hammer."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository
from app.infrastructure.persistence.models import DailyPriceModel, SymbolMetaModel


@dataclass(slots=True)
class McapAuditResult:
    checked: int
    flagged: int


class McapAuditService:
    """nse_mcap_cr here means 'our close × Yahoo shares' — exchange-price audit of Yahoo mcap."""

    def __init__(self, session: AsyncSession, sync_runs: SyncRunRepository) -> None:
        self._session = session
        self._sync_runs = sync_runs

    async def run(self, *, diverge_pct: float = 5.0) -> McapAuditResult:
        run = await self._sync_runs.create(SyncJobType.NSE_ISSUED.value)
        await self._session.commit()
        try:
            asof = (
                await self._session.execute(select(func.max(DailyPriceModel.trading_date)))
            ).scalar_one_or_none()
            if asof is None:
                await self._sync_runs.complete_success(run.id, 0)
                await self._session.commit()
                return McapAuditResult(0, 0)

            rows = (
                await self._session.execute(
                    select(
                        SymbolMetaModel.symbol_id,
                        SymbolMetaModel.market_cap_cr,
                        SymbolMetaModel.shares_outstanding,
                        DailyPriceModel.close,
                    )
                    .join(DailyPriceModel, DailyPriceModel.symbol_id == SymbolMetaModel.symbol_id)
                    .where(DailyPriceModel.trading_date == asof)
                    .where(SymbolMetaModel.shares_outstanding.is_not(None))
                    .where(SymbolMetaModel.shares_outstanding > 0)
                )
            ).all()

            checked = 0
            flagged = 0
            for sid, yahoo_mcap, shares, close in rows:
                checked += 1
                derived = (Decimal(shares) * Decimal(str(close)) / Decimal("10000000")).quantize(
                    Decimal("0.01")
                )
                div = None
                if yahoo_mcap is not None and Decimal(str(yahoo_mcap)) > 0:
                    y = Decimal(str(yahoo_mcap))
                    div = ((derived - y).copy_abs() / y * Decimal("100")).quantize(Decimal("0.0001"))
                    if div >= Decimal(str(diverge_pct)):
                        flagged += 1
                await self._session.execute(
                    update(SymbolMetaModel)
                    .where(SymbolMetaModel.symbol_id == sid)
                    .values(
                        issued_shares=int(shares),
                        nse_mcap_cr=derived,
                        mcap_divergence_pct=div,
                    )
                )
            await self._session.commit()
            await self._sync_runs.complete_success(run.id, checked)
            await self._session.commit()
            return McapAuditResult(checked=checked, flagged=flagged)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise
