"""One stock's concalls for the chart's Concall tab: the last two readable calls (quotes by
topic, order book) and management's guidance with whether it was kept (news engine
promise tracker: raised, cut, on track, behind, open, unverifiable).
GET /api/v1/stocks/{symbol}/concalls"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.concall_read import TOPIC_LABELS
from app.core.database import get_db_session

router = APIRouter(prefix="/api/v1/stocks", tags=["concalls"])

_SID = text("SELECT id FROM symbols WHERE symbol = :s")
_DOCS = text(
    """
    SELECT id, broadcast_at, nse_url, order_book_cr::float8 FROM corp_documents
    WHERE symbol_id = :sid AND kind = 'transcript' AND text_status = 'ok'
    ORDER BY broadcast_at DESC LIMIT 2
    """
)
_LINES = text("SELECT topic, text FROM doc_highlights WHERE doc_id = :id ORDER BY pos")
_SALES = text("SELECT sales_cr::float8 FROM fundamentals_period WHERE symbol_id = :sid AND period_type = 'Y' AND sales_cr > 0 ORDER BY period_end DESC LIMIT 1")
_PROMISES = text(
    """
    SELECT metric, unit, low, high, period, said_on, sentence, source, status, actual, note
    FROM ne_promise WHERE symbol_id = :sid ORDER BY said_on DESC, metric LIMIT 30
    """
)


@router.get("/{symbol}/concalls")
async def concalls(symbol: str, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    sid = (await session.execute(_SID, {"s": symbol.upper()})).scalar()
    if sid is None:
        raise HTTPException(status_code=404, detail="Unknown symbol")
    sales = (await session.execute(_SALES, {"sid": sid})).scalar()
    calls = []
    for d in (await session.execute(_DOCS, {"sid": sid})).all():
        lines = (await session.execute(_LINES, {"id": d.id})).all()
        book = d.order_book_cr
        calls.append({
            "date": d.broadcast_at.date().isoformat(),
            "url": d.nse_url,
            "order_book_cr": book,
            "order_book_years": round(book / sales, 1) if book and sales else None,
            "highlights": [{"topic": t, "label": TOPIC_LABELS.get(t, t), "text": x} for t, x in lines],
        })
    promises = [
        {
            "metric": r.metric, "unit": r.unit, "low": r.low, "high": r.high, "period": r.period, "said_on": r.said_on.isoformat(),
            "sentence": r.sentence, "source": r.source, "status": r.status, "actual": r.actual, "note": r.note,
        }
        for r in (await session.execute(_PROMISES, {"sid": sid})).all()
    ]
    return {"symbol": symbol.upper(), "calls": calls, "promises": promises}
