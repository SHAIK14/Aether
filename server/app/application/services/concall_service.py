"""Reads concall transcripts already listed in corp_documents and stores what
management said (concall_read.py). Each document is read once."""

from __future__ import annotations

import asyncio
import io
from datetime import date

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.concall_read import TOPIC_LABELS, read_transcript
from app.infrastructure.nse.filings import NseFilingsClient

MAX_PAGES = 60
MAX_BYTES = 30_000_000


def transcript_text(blob: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(blob))
    return "\n".join((p.extract_text() or "") for p in reader.pages[:MAX_PAGES])


async def read_transcripts(
    session: AsyncSession,
    since: date,
    *,
    limit: int = 5,
    client: NseFilingsClient | None = None,
    delay: float = 0.4,
) -> tuple[int, int]:
    """Read unread transcripts broadcast since `since`, newest first.
    Returns (read, with_highlights). One bad file is marked and skipped."""
    client = client or NseFilingsClient()
    rows = (
        await session.execute(
            text(
                # The same filing is often listed twice (.com and .in links); read it once.
                "SELECT d.id, d.nse_url FROM corp_documents d WHERE d.kind = 'transcript' "
                "AND d.text_status IS NULL AND d.nse_url ILIKE '%.pdf' AND d.broadcast_at >= :since "
                "AND NOT EXISTS (SELECT 1 FROM corp_documents o WHERE o.symbol_id = d.symbol_id "
                "AND o.kind = 'transcript' AND o.broadcast_at = d.broadcast_at AND o.text_status IS NOT NULL) "
                "ORDER BY d.broadcast_at DESC LIMIT :limit"
            ),
            {"since": since, "limit": limit},
        )
    ).all()
    good = 0
    for r in rows:
        status, result = "fail", None
        try:
            blob = await asyncio.to_thread(client.download_bytes, r.nse_url, max_bytes=MAX_BYTES)
            result = read_transcript(await asyncio.to_thread(transcript_text, blob))
            status = result["status"]
        except Exception:  # noqa: BLE001 -- unreadable, missing or oversized file
            pass
        await session.execute(text("DELETE FROM doc_highlights WHERE doc_id = :id"), {"id": r.id})
        if result and result["highlights"]:
            good += 1
            await session.execute(
                text("INSERT INTO doc_highlights (doc_id, pos, topic, text) VALUES (:doc_id, :pos, :topic, :text)"),
                [
                    {"doc_id": r.id, "pos": i, "topic": h["topic"], "text": h["text"][:400]}
                    for i, h in enumerate(result["highlights"])
                ],
            )
        await session.execute(
            text("UPDATE corp_documents SET text_status = :st, order_book_cr = :ob WHERE id = :id"),
            {"id": r.id, "st": status, "ob": result["order_book_cr"] if result else None},
        )
        await session.commit()
        await asyncio.sleep(delay)
    return len(rows), good


_LATEST = text(
    """
    SELECT d.id, d.broadcast_at, d.nse_url, d.order_book_cr
    FROM corp_documents d
    WHERE d.symbol_id = :sid AND d.kind = 'transcript' AND d.text_status = 'ok'
    ORDER BY d.broadcast_at DESC LIMIT 1
    """
)


async def latest_concall(session: AsyncSession, symbol_id) -> dict | None:
    """The newest transcript that could be read, for the stock page."""
    doc = (await session.execute(_LATEST, {"sid": symbol_id})).first()
    if doc is None:
        return None
    lines = (
        await session.execute(
            text("SELECT topic, text FROM doc_highlights WHERE doc_id = :id ORDER BY pos"), {"id": doc.id}
        )
    ).all()
    sales = (
        await session.execute(
            text(
                "SELECT sales_cr FROM fundamentals_period WHERE symbol_id = :sid AND period_type = 'Y' "
                "AND sales_cr > 0 ORDER BY period_end DESC LIMIT 1"
            ),
            {"sid": symbol_id},
        )
    ).scalar()
    book = float(doc.order_book_cr) if doc.order_book_cr is not None else None
    return {
        "date": doc.broadcast_at.date(),
        "url": doc.nse_url,
        "order_book_cr": book,
        # Order book as years of current sales: how much work is already in hand.
        "order_book_years": round(book / float(sales), 1) if book and sales else None,
        "highlights": [
            {"topic": l.topic, "label": TOPIC_LABELS.get(l.topic, l.topic), "text": l.text} for l in lines
        ],
    }
