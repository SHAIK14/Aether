"""One stock's dated story: price events merged with filings, insider trades,
bulk/block deals and corporate actions. Read-only; nothing is copied -- each
source table stays the owner of its own rows."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.catalysts import catalyst_notes

_SQL = text(
    """
    SELECT event_date AS d, kind, value, NULL::text AS detail, NULL::text AS url
    FROM stock_events
    WHERE symbol_id = :sid AND event_date >= :start
    UNION ALL
    SELECT ex_date, 'corp_' || kind, cash_amount, left(raw_subject, 160), NULL
    FROM corp_actions
    WHERE symbol_id = :sid AND ex_date >= :start AND ex_date <= :today
    UNION ALL
    SELECT intimation_date,
           CASE WHEN transaction_type = 'Buy' THEN 'insider_buy' ELSE 'insider_sell' END,
           round(sum(security_value) / 1e7, 2),
           count(DISTINCT acquirer_name) || ' insider(s), open market',
           NULL
    FROM insider_trades
    WHERE symbol_id = :sid AND intimation_date >= :start AND intimation_date <= :today
      AND acq_mode IN ('Market Purchase', 'Market Sale')
    GROUP BY 1, 2
    UNION ALL
    SELECT trade_date, 'deal_' || lower(side), round(sum(value_cr), 2),
           left(string_agg(DISTINCT client_name, ', '), 160), NULL
    FROM smart_deals
    WHERE symbol_id = :sid AND trade_date >= :start AND NOT hft
    GROUP BY 1, 2
    UNION ALL
    -- Tagged NSE announcements: the reason behind a move (catalysts.py).
    SELECT event_date, 'cat_' || tag, sum(value_cr),
           left(min(title), 160) || CASE WHEN count(*) > 1 THEN ' (+' || count(*) - 1 || ' more)' ELSE '' END,
           min(url)
    FROM catalysts
    WHERE symbol_id = :sid AND event_date >= :start
    GROUP BY 1, 2
    UNION ALL
    -- Publisher headlines that name this company (news.py); two a day at most.
    SELECT d, 'news', NULL, title, link FROM (
        SELECT (n.published_at AT TIME ZONE 'Asia/Kolkata')::date AS d, n.title, n.link,
               row_number() OVER (
                   PARTITION BY (n.published_at AT TIME ZONE 'Asia/Kolkata')::date
                   ORDER BY n.published_at DESC
               ) AS rn
        FROM news n JOIN news_symbols x ON x.news_id = n.id
        WHERE x.symbol_id = :sid AND n.published_at >= :start
    ) t WHERE rn <= 2
    UNION ALL
    -- Headlines about this stock's sector that name no company; one a day, last 30 days.
    SELECT d, 'news_sector', NULL, title, link FROM (
        SELECT (n.published_at AT TIME ZONE 'Asia/Kolkata')::date AS d, n.title, n.link,
               row_number() OVER (
                   PARTITION BY (n.published_at AT TIME ZONE 'Asia/Kolkata')::date
                   ORDER BY n.published_at DESC
               ) AS rn
        FROM news n JOIN news_sectors x ON x.news_id = n.id
        WHERE x.sector = (SELECT sector FROM symbol_meta WHERE symbol_id = :sid)
          AND n.published_at >= GREATEST(:start, :today - 30)
    ) t WHERE rn <= 1
    UNION ALL
    SELECT (broadcast_at AT TIME ZONE 'Asia/Kolkata')::date, 'doc_' || kind, NULL,
           left(min(title), 160), min(nse_url)
    FROM corp_documents
    WHERE symbol_id = :sid AND broadcast_at >= :start
      -- 'concall' rows are mostly investor-meeting notices, not events.
      AND kind IN ('transcript', 'ppt', 'audio')
    GROUP BY 1, 2
    ORDER BY d DESC, kind
    LIMIT :limit
    """
)


class StockTimelineService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, symbol_id: UUID, symbol: str, *, days: int = 365, limit: int = 300) -> list[dict]:
        today = date.today()
        result = await self._session.execute(
            _SQL,
            {
                "sid": symbol_id,
                "symbol": symbol,
                "start": today - timedelta(days=days),
                "today": today,
                "limit": limit,
            },
        )
        events = [
            {
                "date": r.d,
                "kind": r.kind,
                "value": Decimal(str(r.value)) if r.value is not None else None,
                "detail": r.detail,
                "url": r.url,
                "note": None,
            }
            for r in result.all()
        ]
        # How big the catalyst is: order size against sales, the quarter's growth.
        await catalyst_notes(self._session, symbol_id, events)
        return events
