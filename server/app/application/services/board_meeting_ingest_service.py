"""Ingest NSE Board Meeting Intimations -> board_meetings (upcoming results dates)."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date
from uuid import uuid4

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.board_meetings import NseBoardMeetingsClient
from app.infrastructure.persistence.models import BoardMeetingModel


@dataclass(slots=True)
class BoardMeetingIngestResult:
    fetched: int
    matched: int
    upserted: int


class BoardMeetingIngestService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseBoardMeetingsClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseBoardMeetingsClient()

    async def ingest(self, from_date: date, to_date: date) -> BoardMeetingIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_BOARD_MEETINGS.value)
        await self._session.commit()
        try:
            rows = await asyncio.to_thread(self._client.fetch, from_date, to_date)
            id_map = await self._symbols.get_active_symbol_id_map()

            matched = 0
            upserted = 0
            for r in rows:
                sid = id_map.get(r.symbol)
                if sid is None:
                    continue
                matched += 1
                stmt = insert(BoardMeetingModel).values(
                    id=uuid4(),
                    symbol_id=sid,
                    meeting_date=r.meeting_date,
                    purpose=r.purpose,
                    announced_at=r.announced_at,
                    attachment_url=r.attachment_url,
                )
                stmt = stmt.on_conflict_do_update(
                    constraint="uq_board_meeting_symbol_date",
                    set_={
                        "purpose": stmt.excluded.purpose,
                        "announced_at": stmt.excluded.announced_at,
                        "attachment_url": stmt.excluded.attachment_url,
                    },
                )
                await self._session.execute(stmt)
                upserted += 1

            await self._session.commit()
            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()
            return BoardMeetingIngestResult(fetched=len(rows), matched=matched, upserted=upserted)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise
