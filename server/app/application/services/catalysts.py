"""Catalyst tagging + ingest from NSE corporate announcements.

Source: the same `corporate-announcements` feed the documents job reads
(NseFilingsClient.list_equity_announcements). NSE gives every announcement a
category (`desc`); that category decides the tag. Only generic categories
(press releases, "updates") fall back to keywords in the announcement text.
No LLM. Routine compliance filings are dropped.

Tags: order, capex, acquisition, results, fund_raise, rating, approval,
payout, stake, management, auditor, legal, press.
"""

from __future__ import annotations

import asyncio
import hashlib
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository
from app.infrastructure.nse.filings import NseFilingsClient

IST = timezone(timedelta(hours=5, minutes=30))

# NSE category (lower-cased) -> tag.
DESC_TAGS: dict[str, str] = {
    "bagging/receiving of orders/contracts": "order",
    "capacity addition": "capex",
    "acquisition": "acquisition",
    "open offer": "acquisition",
    "scheme of arrangement": "acquisition",
    "amalgamation/merger": "acquisition",
    "integrated filing- financial": "results",
    "financial result updates": "results",
    "credit rating": "rating",
    "credit rating- revision": "rating",
    "raising of funds": "fund_raise",
    "qualified institutional placement": "fund_raise",
    "preferential issue": "fund_raise",
    "rights issue": "fund_raise",
    "buyback": "payout",
    "bonus": "payout",
    "stock split": "payout",
    "sub-division/stock split": "payout",
    "dividend": "payout",
    "disclosure under sebi takeover regulations": "stake",
    "change in management": "management",
    "resignation of director/kmp/smp": "management",
    "resignation of statutory auditor": "auditor",
    "change in auditors": "auditor",
    "pendency of litigation(s)/dispute(s) or the outcome impacting the company": "legal",
    "action(s) taken or orders passed": "legal",
    "corporate insolvency resolution process": "legal",
}

# Categories whose text decides the tag. Order matters: first match wins.
GENERIC_DESCS = {
    "press release",
    "general updates",
    "updates",
    "disclosure of material issue",
    "agreements",
    "outcome of board meeting",
}
KEYWORD_TAGS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("results", re.compile(r"financial result|quarter(?:ly)? (?:and|ended|results|performance)|un-?audited|audited financial|\bQ[1-4]\s?FY|\bearnings\b", re.I)),
    ("order", re.compile(r"\border(?:s)?\b.*\b(?:receiv|secur|bag|win|won|award)|letter of (?:award|intent|acceptance)|\bLOA\b|work order|purchase order|\bL1 bidder|contract (?:award|win|worth|value)", re.I)),
    ("capex", re.compile(r"capacity (?:expansion|addition|enhancement)|\bexpansion\b|commission(?:ed|ing)|commercial production|new (?:plant|facility|unit)|greenfield|brownfield|\bcapex\b", re.I)),
    ("acquisition", re.compile(r"acqui|merger|amalgamation|takeover|joint venture|\bstake\b", re.I)),
    ("fund_raise", re.compile(r"\bQIP\b|preferential (?:issue|allotment)|rights issue|fund[- ]?rais|\bwarrants?\b|\bNCDs?\b", re.I)),
    ("approval", re.compile(r"\bUSFDA\b|\bFDA\b|\bANDA\b|regulatory approval|\bpatent\b|product launch|launch(?:es|ed)", re.I)),
    ("payout", re.compile(r"buy-?back|\bbonus\b|stock split|sub-division|\bdividend\b", re.I)),
)
# A board-meeting outcome only counts when it names one of these.
BOARD_ONLY = {"results", "fund_raise", "payout", "acquisition"}

TAG_LABELS = {
    "order": "Order win",
    "capex": "Capacity / expansion",
    "acquisition": "Acquisition / deal",
    "results": "Results",
    "fund_raise": "Fund raise",
    "rating": "Credit rating",
    "approval": "Approval / launch",
    "payout": "Dividend / bonus / buyback",
    "stake": "Stake change",
    "management": "Management change",
    "auditor": "Auditor change",
    "legal": "Legal / regulatory",
    "press": "Press release",
}


def tag_announcement(desc: str | None, body: str | None) -> str | None:
    """NSE category + text -> tag, or None for routine filings."""
    d = (desc or "").strip().lower()
    if d in DESC_TAGS:
        return DESC_TAGS[d]
    if d not in GENERIC_DESCS:
        return None
    t = body or ""
    for tag, pattern in KEYWORD_TAGS:
        if pattern.search(t):
            if d == "outcome of board meeting" and tag not in BOARD_ONLY:
                continue
            return tag
    return "press" if d == "press release" else None


def _parse_time(raw: str | None) -> datetime | None:
    for fmt in ("%d-%b-%Y %H:%M:%S", "%d-%b-%Y %H:%M", "%d-%m-%Y %H:%M:%S"):
        try:
            return datetime.strptime((raw or "").strip(), fmt).replace(tzinfo=IST)
        except ValueError:
            continue
    return None


_BOILER = re.compile(
    r"^.{0,120}? has (?:informed|submitted to) the Exchange,?\s*(?:about|regarding|that)?\s*", re.I
)


def clean_title(body: str | None, desc: str) -> str:
    """Drop NSE's "<Company> has informed the Exchange about" lead-in."""
    t = _BOILER.sub("", (body or "").strip()).strip()
    return (t[:1].upper() + t[1:])[:500] if t else desc


def to_rows(raw: list[dict], id_map: dict) -> list[dict]:
    out: dict[str, dict] = {}
    for r in raw:
        desc = (r.get("desc") or "").strip()
        body = (r.get("attchmntText") or "").strip()
        tag = tag_announcement(desc, body)
        symbol = (r.get("symbol") or "").strip().upper()
        sid = id_map.get(symbol)
        when = _parse_time(r.get("an_dt") or r.get("exchdisstime") or r.get("sort_date"))
        if tag is None or sid is None or when is None:
            continue
        key = str(r["seq_id"]) if r.get("seq_id") else hashlib.md5(
            f"{symbol}|{when.isoformat()}|{desc}".encode()
        ).hexdigest()
        out[key] = {
            "id": key,
            "symbol_id": sid,
            "event_date": when.date(),
            "event_at": when,
            "tag": tag,
            "nse_desc": desc[:160],
            "title": clean_title(body, desc),
            "url": (r.get("attchmntFile") or "").strip() or None,
        }
    return list(out.values())


_INSERT = text(
    """
    INSERT INTO catalysts (id, symbol_id, event_date, event_at, tag, nse_desc, title, url)
    VALUES (:id, :symbol_id, :event_date, :event_at, :tag, :nse_desc, :title, :url)
    ON CONFLICT (id) DO UPDATE SET tag = EXCLUDED.tag, title = EXCLUDED.title
    """
)


@dataclass(frozen=True, slots=True)
class CatalystIngestResult:
    listed: int
    kept: int


class CatalystIngestService:
    def __init__(
        self,
        session: AsyncSession,
        sync_runs: SyncRunRepository | None = None,
        client: NseFilingsClient | None = None,
    ) -> None:
        self._session = session
        self._sync_runs = sync_runs
        self._client = client or NseFilingsClient()

    async def _id_map(self) -> dict:
        rows = (await self._session.execute(text("SELECT symbol, id FROM symbols"))).all()
        return {r.symbol.upper(): r.id for r in rows}

    async def ingest(self, since: date, until: date | None = None) -> CatalystIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_CATALYSTS.value) if self._sync_runs else None
        if run:
            await self._session.commit()
        try:
            raw = await asyncio.to_thread(self._client.list_equity_announcements, since, until)
            rows = to_rows(raw, await self._id_map())
            for i in range(0, len(rows), 500):
                await self._session.execute(_INSERT, rows[i : i + 500])
            if run:
                await self._sync_runs.complete_success(run.id, len(rows))
            await self._session.commit()
            return CatalystIngestResult(listed=len(raw), kept=len(rows))
        except Exception as exc:
            await self._session.rollback()
            if run:
                try:
                    await self._sync_runs.complete_failed(run.id, str(exc)[:2000])
                    await self._session.commit()
                except Exception:
                    await self._session.rollback()
            raise
