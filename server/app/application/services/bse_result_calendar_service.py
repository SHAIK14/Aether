"""BSE scheduled-results calendar -> board_meetings (upcoming results dates).

A second, independent source for "who's reporting soon" alongside the
existing NSE board-meeting-intimation feed -- same table, same upsert key
(symbol_id, meeting_date), so either source can populate or refresh a row.
Purely informational (a date), no adjustment-factor risk like corp actions.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date
from uuid import uuid4

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.repositories import SymbolRepository
from app.infrastructure.bse.results import BseResultsClient
from app.infrastructure.persistence.models import BoardMeetingModel


@dataclass(frozen=True, slots=True)
class BseResultCalendarIngestResult:
    fetched: int
    matched: int
    upserted: int


class BseResultCalendarService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        *,
        client: BseResultsClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._client = client or BseResultsClient()

    async def ingest(self, from_date: date, to_date: date) -> BseResultCalendarIngestResult:
        rows = await asyncio.to_thread(self._client.fetch_result_calendar, from_date, to_date)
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
                purpose="Results",
                announced_at=None,
                attachment_url=r.url,
            )
            # Only fill gaps -- don't overwrite a real NSE intimation (which
            # can carry a specific purpose/announced_at/attachment) with this
            # source's thinner "Results"-only row.
            stmt = stmt.on_conflict_do_nothing(constraint="uq_board_meeting_symbol_date")
            await self._session.execute(stmt)
            upserted += 1

        await self._session.commit()
        return BseResultCalendarIngestResult(fetched=len(rows), matched=matched, upserted=upserted)
