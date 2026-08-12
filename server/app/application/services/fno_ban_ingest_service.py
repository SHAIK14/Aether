"""Flag today's fno_daily rows in_ban from NSE's daily MWPL ban list.

Runs after FnoIngestService in the same job — that's what creates today's
fno_daily rows in the first place; this just flags a subset of them.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.fno_ban import NseFnoBanClient
from app.infrastructure.persistence.models import FnoDailyModel


@dataclass(slots=True)
class FnoBanIngestResult:
    trade_date_matched: bool
    banned: int
    flagged: int


class FnoBanIngestService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseFnoBanClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseFnoBanClient()

    async def ingest(self) -> FnoBanIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_FNO_BAN.value)
        await self._session.commit()
        try:
            ban = await asyncio.to_thread(self._client.fetch)
            if ban.trade_date is None or not ban.symbols:
                await self._sync_runs.complete_success(run.id, 0)
                await self._session.commit()
                return FnoBanIngestResult(trade_date_matched=False, banned=len(ban.symbols), flagged=0)

            id_map = await self._symbols.get_active_symbol_id_map()
            ids = [id_map[s] for s in ban.symbols if s in id_map]

            flagged = 0
            if ids:
                # Clear yesterday's flags for names no longer banned, then set today's.
                await self._session.execute(
                    update(FnoDailyModel)
                    .where(FnoDailyModel.trade_date == ban.trade_date)
                    .where(FnoDailyModel.in_ban.is_(True))
                    .where(FnoDailyModel.symbol_id.notin_(ids))
                    .values(in_ban=False)
                )
                result = await self._session.execute(
                    update(FnoDailyModel)
                    .where(FnoDailyModel.trade_date == ban.trade_date)
                    .where(FnoDailyModel.symbol_id.in_(ids))
                    .values(in_ban=True)
                )
                flagged = result.rowcount or 0

            await self._session.commit()
            await self._sync_runs.complete_success(run.id, flagged)
            await self._session.commit()
            return FnoBanIngestResult(trade_date_matched=True, banned=len(ban.symbols), flagged=flagged)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise
