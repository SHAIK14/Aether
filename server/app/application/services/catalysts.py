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

from app.application.services.catalyst_quality import clean_text, is_official_order, order_value_cr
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
    t = body or ""
    if d in DESC_TAGS:
        tag = DESC_TAGS[d]
        # "Order-in-Appeal from the Commissioner of CGST" is not an order win.
        return "legal" if tag == "order" and is_official_order(t) else tag
    if d not in GENERIC_DESCS:
        return None
    for tag, pattern in KEYWORD_TAGS:
        if pattern.search(t):
            if d == "outcome of board meeting" and tag not in BOARD_ONLY:
                continue
            return "legal" if tag == "order" and is_official_order(t) else tag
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
        body = clean_text(r.get("attchmntText"))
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
            "value_cr": (value := order_value_cr(body) if tag == "order" else None),
            "value_src": "text" if value is not None else None,
            "url": (r.get("attchmntFile") or "").strip() or None,
        }
    return list(out.values())


_INSERT = text(
    """
    INSERT INTO catalysts (id, symbol_id, event_date, event_at, tag, nse_desc, title, url, value_cr, value_src)
    VALUES (:id, :symbol_id, :event_date, :event_at, :tag, :nse_desc, :title, :url, :value_cr, :value_src)
    ON CONFLICT (id) DO UPDATE SET tag = EXCLUDED.tag, title = EXCLUDED.title,
        value_cr = COALESCE(EXCLUDED.value_cr, catalysts.value_cr),
        value_src = COALESCE(EXCLUDED.value_src, catalysts.value_src)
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


_WIN_WORDS = re.compile(r"\b(?:bags?|wins?|won|secur\w+|receiv\w+|award\w*|lands?|clinch\w*|gets?)\b", re.I)

_NEWS_CANDIDATES = text(
    """
    SELECT c.id, n.title
    FROM catalysts c
    JOIN news_symbols x ON x.symbol_id = c.symbol_id
    JOIN news n ON n.id = x.news_id
    WHERE c.tag = 'order' AND c.value_cr IS NULL AND c.event_date >= :since
      AND (n.published_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN c.event_date - 1 AND c.event_date + 3
      AND n.title ~* '\\m(order|contract)'
      -- A headline naming several companies does not say whose order it is.
      AND (SELECT count(*) FROM news_symbols y WHERE y.news_id = n.id) = 1
    ORDER BY c.id, n.published_at
    """
)


async def fill_order_values_from_news(session: AsyncSession, since: date) -> int:
    """Most order filings leave the amount inside the PDF; the headline about
    the same order usually states it. Fills only empty values, never overwrites."""
    from app.application.services.catalyst_quality import is_cancelled

    found: dict[str, float] = {}
    for cid, title in (await session.execute(_NEWS_CANDIDATES, {"since": since})).all():
        if cid in found or not _WIN_WORDS.search(title) or is_cancelled(title):
            continue
        value = order_value_cr(title)
        if value is not None:
            found[cid] = value
    if found:
        await session.execute(
            text("UPDATE catalysts SET value_cr = :v, value_src = 'news' WHERE id = :id AND value_cr IS NULL"),
            [{"id": k, "v": v} for k, v in found.items()],
        )
        await session.commit()
    return len(found)


def pdf_text(blob: bytes, pages: int = 4) -> str:
    """Text of the first pages of a filing. A scanned letter gives ''."""
    import io

    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(blob))
    return " ".join((p.extract_text() or "") for p in reader.pages[:pages])


async def fill_order_values_from_pdfs(
    session: AsyncSession,
    since: date,
    *,
    limit: int = 10,
    client: NseFilingsClient | None = None,
    delay: float = 0.4,
) -> tuple[int, int]:
    """Read the attached letter of order filings that state no amount in their
    summary. Each filing is read once: value_src records 'pdf' or 'none'.
    Returns (read, valued). One bad PDF is skipped, not fatal."""
    client = client or NseFilingsClient()
    rows = (
        await session.execute(
            text(
                "SELECT id, url FROM catalysts WHERE tag = 'order' AND value_cr IS NULL "
                "AND value_src IS NULL AND url ILIKE '%.pdf' AND event_date >= :since "
                "ORDER BY event_date DESC LIMIT :limit"
            ),
            {"since": since, "limit": limit},
        )
    ).all()
    valued = 0
    for r in rows:
        value = None
        try:
            blob = await asyncio.to_thread(client.download_bytes, r.url)
            value = order_value_cr(await asyncio.to_thread(pdf_text, blob))
        except Exception:  # noqa: BLE001 -- unreadable or missing file
            pass
        valued += value is not None
        await session.execute(
            text("UPDATE catalysts SET value_cr = :v, value_src = :src WHERE id = :id"),
            {"id": r.id, "v": value, "src": "pdf" if value is not None else "none"},
        )
        await session.commit()
        await asyncio.sleep(delay)
    return len(rows), valued


# One row per quarter; when several sources hold it, same preference as the
# dossier: exchange figures (bse, nse) before yahoo.
_QUARTERS = text(
    "SELECT DISTINCT ON (period_end) period_end, sales_cr, pat_cr FROM fundamentals_period "
    "WHERE symbol_id = :sid AND period_type = 'Q' AND sales_cr IS NOT NULL "
    "ORDER BY period_end, CASE source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END"
)
_YEARLY_SALES = text(
    "SELECT sales_cr FROM fundamentals_period WHERE symbol_id = :sid AND period_type = 'Y' "
    "AND sales_cr > 0 ORDER BY period_end DESC LIMIT 1"
)


def quarter_growth(quarters: list, event_date: date) -> dict | None:
    """Growth of the quarter a results filing reports: the latest quarter that
    ended in the 100 days before the filing, against the one a year earlier."""
    from app.application.services.catalyst_quality import results_growth

    now = next(
        (q for q in reversed(quarters) if 0 < (event_date - q.period_end).days <= 100), None
    )
    if now is None:
        return None
    then = next((q for q in quarters if 355 <= (now.period_end - q.period_end).days <= 375), None)
    if then is None:
        return None
    f = lambda v: float(v) if v is not None else None  # noqa: E731
    return results_growth(f(now.sales_cr), f(then.sales_cr), f(now.pat_cr), f(then.pat_cr))


async def catalyst_notes(session: AsyncSession, symbol_id, events: list[dict]) -> None:
    """Adds 'note' to a stock's order and results events, in place:
    the order's size against yearly sales, the quarter's growth."""
    from app.application.services.catalyst_quality import order_note, results_note

    wanted = [e for e in events if e["kind"] in ("cat_order", "cat_results")]
    if not wanted:
        return
    sales = (await session.execute(_YEARLY_SALES, {"sid": symbol_id})).scalar()
    quarters = (await session.execute(_QUARTERS, {"sid": symbol_id})).all()
    for e in wanted:
        if e["kind"] == "cat_order":
            value = float(e["value"]) if e.get("value") is not None else None
            e["note"] = order_note(value, float(sales) if sales else None)
        else:
            e["note"] = results_note(quarter_growth(quarters, e["date"]))
