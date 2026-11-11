"""NSE announcement PDFs → corp_documents (concall / ppt / transcript / audio)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.filings import NseFilingsClient, _parse_broadcast
from app.infrastructure.persistence.models import CorpDocumentModel

KEEP_DESC = {
    "investor presentation",
    "analysts/institutional investor meet/con. call updates",
}

JOIN_RE = re.compile(
    r"https?://[^\s\"'<>]+(?:choruscall|evc\.choruscall|zoom\.us|teams\.microsoft|webex)[^\s\"'<>]*",
    re.I,
)
URL_BYTES = re.compile(rb"https?://[^\s<>()\\\"']{12,220}")


@dataclass(slots=True)
class DocsIngestResult:
    listed: int
    upserted: int
    joins: int


@dataclass(slots=True)
class CorpDoc:
    symbol: str
    broadcast_at: datetime | None
    kind: str
    title: str
    nse_url: str
    join_url: str | None
    in_universe: bool


class NseDocumentsService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseFilingsClient | None = None,
        *,
        pdf_limit: int = 15,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseFilingsClient()
        self._pdf_limit = pdf_limit

    async def ingest(self, *, since: date | None = None) -> DocsIngestResult:
        import asyncio

        run = await self._sync_runs.create(SyncJobType.NSE_DOCS.value)
        await self._session.commit()
        since = since or (date.today() - timedelta(days=7))
        try:
            raw = await asyncio.to_thread(self._client.list_equity_announcements, since)
            kept = []
            for row in raw:
                desc = (row.get("desc") or "").strip().lower()
                if desc not in KEEP_DESC:
                    continue
                symbol = (row.get("symbol") or "").strip().upper()
                url = (row.get("attchmntFile") or "").strip()
                if not symbol or not url:
                    continue
                text = (row.get("attchmntText") or "").strip()
                kind = _classify(desc, text, url)
                title = text or (row.get("desc") or kind)
                join = _join_from_text(text)
                kept.append(
                    {
                        "symbol": symbol,
                        "broadcast_at": _parse_broadcast(row.get("an_dt") or row.get("exchdisstime")),
                        "kind": kind,
                        "title": title[:2000],
                        "nse_url": url,
                        "join_url": join,
                        "seq_id": str(row["seq_id"]) if row.get("seq_id") is not None else None,
                    }
                )

            id_map = await self._symbols.get_active_symbol_id_map()
            known_join = await self._known_urls()
            joins = 0
            scanned = 0
            for rec in kept:
                if rec["join_url"] or rec["kind"] != "concall" or rec["nse_url"] in known_join:
                    continue
                if scanned >= self._pdf_limit:
                    break
                scanned += 1
                try:
                    blob = await asyncio.to_thread(self._client.download_bytes, rec["nse_url"])
                    found = _join_from_pdf(blob)
                    if found:
                        rec["join_url"] = found
                        joins += 1
                except Exception:  # noqa: BLE001
                    continue
                await asyncio.sleep(0.35)

            payload = [
                {
                    "id": uuid4(),
                    "symbol": r["symbol"],
                    "symbol_id": id_map.get(r["symbol"]),
                    "broadcast_at": r["broadcast_at"],
                    "kind": r["kind"],
                    "title": r["title"],
                    "nse_url": r["nse_url"],
                    "join_url": r["join_url"],
                    "seq_id": r["seq_id"],
                }
                for r in kept
            ]
            # NSE can repeat the same attachment in multiple announcement
            # records. PostgreSQL cannot update one conflict target twice in
            # a single INSERT, so collapse duplicates before chunking.
            by_url: dict[str, dict] = {}
            for item in payload:
                existing = by_url.get(item["nse_url"])
                if existing is None:
                    by_url[item["nse_url"]] = item
                elif not existing["join_url"] and item["join_url"]:
                    existing["join_url"] = item["join_url"]
            payload = list(by_url.values())
            n = 0
            if payload:
                # asyncpg caps a statement at 32,767 bind parameters. A long
                # catch-up window can contain thousands of announcements, so
                # keep each multi-row upsert comfortably below that limit.
                for offset in range(0, len(payload), 1_000):
                    chunk = payload[offset : offset + 1_000]
                    stmt = insert(CorpDocumentModel).values(chunk)
                    stmt = stmt.on_conflict_do_update(
                        constraint="uq_corp_documents_nse_url",
                        set_={
                            "kind": stmt.excluded.kind,
                            "title": stmt.excluded.title,
                            "join_url": func.coalesce(
                                stmt.excluded.join_url,
                                CorpDocumentModel.join_url,
                            ),
                            "broadcast_at": stmt.excluded.broadcast_at,
                        },
                    )
                    await self._session.execute(stmt)
                    n += len(chunk)
            await self._sync_runs.complete_success(run.id, n)
            await self._session.commit()
            return DocsIngestResult(listed=len(raw), upserted=n, joins=joins)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise

    async def list(
        self,
        *,
        date_from: date | None = None,
        date_to: date | None = None,
        kind: str | None = None,
        symbol: str | None = None,
        limit: int = 300,
    ) -> list[CorpDoc]:
        stmt = select(CorpDocumentModel)
        if date_from:
            start = datetime.combine(date_from, datetime.min.time(), tzinfo=timezone(timedelta(hours=5, minutes=30)))
            stmt = stmt.where(CorpDocumentModel.broadcast_at >= start)
        if date_to:
            end = datetime.combine(date_to, datetime.max.time(), tzinfo=timezone(timedelta(hours=5, minutes=30)))
            stmt = stmt.where(CorpDocumentModel.broadcast_at <= end)
        if kind and kind != "all":
            stmt = stmt.where(CorpDocumentModel.kind == kind)
        if symbol:
            stmt = stmt.where(CorpDocumentModel.symbol == symbol.upper())
        stmt = stmt.order_by(CorpDocumentModel.broadcast_at.desc().nullslast()).limit(min(limit, 800))
        rows = (await self._session.execute(stmt)).scalars().all()
        return [
            CorpDoc(
                symbol=r.symbol,
                broadcast_at=r.broadcast_at,
                kind=r.kind,
                title=r.title,
                nse_url=r.nse_url,
                join_url=r.join_url,
                in_universe=r.symbol_id is not None,
            )
            for r in rows
        ]

    async def _known_urls(self) -> set[str]:
        rows = (
            await self._session.execute(
                select(CorpDocumentModel.nse_url).where(CorpDocumentModel.join_url.is_not(None))
            )
        ).all()
        return {r[0] for r in rows}


def _classify(desc: str, text: str, url: str) -> str:
    blob = f"{desc} {text} {url}".lower()
    if "transcript" in blob:
        return "transcript"
    if any(k in blob for k in ("audio", "video recording", "webcast", "recording of")):
        return "audio"
    if "investor presentation" in blob or desc == "investor presentation":
        return "ppt"
    return "concall"


def _join_from_text(text: str) -> str | None:
    m = JOIN_RE.search(text or "")
    return m.group(0).rstrip(").,;") if m else None


def _join_from_pdf(blob: bytes) -> str | None:
    for raw in URL_BYTES.findall(blob):
        try:
            url = raw.decode("ascii", errors="ignore")
        except Exception:  # noqa: BLE001
            continue
        if JOIN_RE.search(url):
            return url.rstrip(").,;")
    return None
