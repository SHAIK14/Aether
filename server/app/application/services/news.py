"""News headlines from publisher RSS feeds, matched to stocks by company name.

Feeds were checked live (2026-11-15): Economic Times, Livemint, CNBC-TV18 and
Business Standard publish current items. Only the headline and link are kept;
article text is never copied. Each feed is fetched on its own, so one publisher
being down does not lose the others.

Matching is by name, not by an LLM: a headline is linked to a stock when it
contains the company's name (two or more words, or one distinctive word) or
its exact NSE ticker in capitals. Headlines that match no stock are still
stored as market news.
"""

from __future__ import annotations

import asyncio
import hashlib
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.news_sectors import sectors_for
from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository

FEEDS: dict[str, str] = {
    "et_stocks": "https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms",
    "et_markets": "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms",
    "mint_markets": "https://www.livemint.com/rss/markets",
    "mint_companies": "https://www.livemint.com/rss/companies",
    "cnbc_market": "https://www.cnbctv18.com/commonfeeds/v1/cne/rss/market.xml",
    "bs_markets": "https://www.business-standard.com/rss/markets-106.rss",
}
SOURCE_LABEL = {
    "et_stocks": "Economic Times",
    "et_markets": "Economic Times",
    "mint_markets": "Mint",
    "mint_companies": "Mint",
    "cnbc_market": "CNBC-TV18",
    "bs_markets": "Business Standard",
}
_UA = {"User-Agent": "Mozilla/5.0 (compatible; rss-reader)", "Accept": "application/rss+xml,application/xml,text/xml,*/*"}

_SUFFIX = re.compile(
    r"[\s,.\-]*(?:\(india\)|\b(?:limited|ltd|india|corporation|corp|company|co)\b\.?)$", re.I
)
# Tickers that are also everyday market words; never match these as tickers.
_TICKER_STOP = {"BSE", "NSE", "IPO", "ACE", "LINC", "GLOBAL", "INDIA", "BANK", "POWER", "GOLD", "IDEA", "HOME", "CAN"}
MIN_SINGLE_WORD = 6
MAX_MATCHES = 3


@dataclass(frozen=True, slots=True)
class NewsItem:
    source: str
    published_at: datetime
    title: str
    link: str

    @property
    def id(self) -> str:
        return hashlib.md5(self.link.encode()).hexdigest()


def parse_feed(source: str, xml_text: str) -> list[NewsItem]:
    try:
        root = ET.fromstring(xml_text.encode("utf-8", "ignore"))
    except ET.ParseError:
        return []
    out: list[NewsItem] = []
    for item in root.iter("item"):
        title = re.sub(r"\s+", " ", (item.findtext("title") or "")).strip().strip("]>")
        link = (item.findtext("link") or "").strip()
        raw = (item.findtext("pubDate") or "").strip()
        if not title or not link.startswith("http"):
            continue
        try:
            when = parsedate_to_datetime(raw)
        except (TypeError, ValueError):
            continue
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        out.append(NewsItem(source=source, published_at=when, title=title[:400], link=link))
    return out


def core_name(name: str) -> str:
    """'Century Plyboards (India) Limited' -> 'Century Plyboards'."""
    prev, cur = None, name.strip()
    while prev != cur:
        prev, cur = cur, _SUFFIX.sub("", cur).strip()
    return cur


class Matcher:
    """Company-name and ticker lookup built once per run from `symbols`."""

    def __init__(self, symbols: list[tuple[object, str, str]]) -> None:
        # symbols: (id, ticker, company name)
        first_words: dict[str, int] = {}
        cores = []
        for sid, ticker, name in symbols:
            core = core_name(name)
            cores.append((sid, ticker, core))
            first = core.split(" ")[0].lower() if core else ""
            first_words[first] = first_words.get(first, 0) + 1
        self._names: list[tuple[re.Pattern[str], object, int]] = []
        self._tickers: dict[str, object] = {}
        for sid, ticker, core in cores:
            words = core.split()
            distinctive = (
                len(words) == 1 and len(core) >= MIN_SINGLE_WORD and first_words.get(core.lower(), 0) == 1
            )
            if len(words) >= 2 or distinctive:
                self._names.append((re.compile(rf"\b{re.escape(core)}\b", re.I), sid, len(core)))
            if len(ticker) >= 3 and ticker.isalpha() and ticker not in _TICKER_STOP:
                self._tickers[ticker] = sid
        self._names.sort(key=lambda t: -t[2])  # longest name first

    def match(self, title: str) -> list[object]:
        found: list[object] = []
        for pattern, sid, _ in self._names:
            if sid not in found and pattern.search(title):
                found.append(sid)
                if len(found) >= MAX_MATCHES:
                    return found
        for token in re.findall(r"\b[A-Z]{3,}\b", title):
            sid = self._tickers.get(token)
            if sid is not None and sid not in found:
                found.append(sid)
                if len(found) >= MAX_MATCHES:
                    break
        return found


def fetch_all() -> tuple[list[NewsItem], list[str]]:
    """(items, names of feeds that failed). Sync; call from a worker thread."""
    items: list[NewsItem] = []
    failed: list[str] = []
    with httpx.Client(headers=_UA, follow_redirects=True, timeout=20) as client:
        for source, url in FEEDS.items():
            try:
                resp = client.get(url)
                resp.raise_for_status()
                got = parse_feed(source, resp.text)
                if not got:
                    failed.append(source)
                items.extend(got)
            except httpx.HTTPError:
                failed.append(source)
    return items, failed


@dataclass(frozen=True, slots=True)
class NewsIngestResult:
    fetched: int
    new: int
    matched: int
    failed_feeds: tuple[str, ...]


class NewsIngestService:
    def __init__(self, session: AsyncSession, sync_runs: SyncRunRepository | None = None) -> None:
        self._session = session
        self._sync_runs = sync_runs

    async def ingest(self) -> NewsIngestResult:
        run = await self._sync_runs.create(SyncJobType.NEWS.value) if self._sync_runs else None
        if run:
            await self._session.commit()
        try:
            items, failed = await asyncio.to_thread(fetch_all)
            if not items:
                raise RuntimeError(f"no feed returned items (failed: {', '.join(failed)})")
            symbols = (
                await self._session.execute(text("SELECT id, symbol, name FROM symbols WHERE is_active"))
            ).all()
            matcher = Matcher([(r.id, r.symbol, r.name) for r in symbols])
            unique = {i.id: i for i in items}
            known = {
                r[0]
                for r in (
                    await self._session.execute(
                        text("SELECT id FROM news WHERE id = ANY(:ids)"), {"ids": list(unique)}
                    )
                ).all()
            }
            fresh = [i for k, i in unique.items() if k not in known]
            links = [
                {"news_id": i.id, "symbol_id": sid} for i in fresh for sid in matcher.match(i.title)
            ]
            if fresh:
                await self._session.execute(
                    text(
                        "INSERT INTO news (id, source, published_at, title, link) "
                        "VALUES (:id, :source, :published_at, :title, :link) ON CONFLICT (id) DO NOTHING"
                    ),
                    [
                        {"id": i.id, "source": i.source, "published_at": i.published_at, "title": i.title, "link": i.link}
                        for i in fresh
                    ],
                )
            if links:
                await self._session.execute(
                    text(
                        "INSERT INTO news_symbols (news_id, symbol_id) VALUES (:news_id, :symbol_id) "
                        "ON CONFLICT DO NOTHING"
                    ),
                    links,
                )
            # Headlines that name no company may still be about a sector.
            named = {l["news_id"] for l in links}
            sector_rows = [
                {"news_id": i.id, "sector": sec}
                for i in fresh
                if i.id not in named
                for sec in sectors_for(i.title)
            ]
            if sector_rows:
                await self._session.execute(
                    text(
                        "INSERT INTO news_sectors (news_id, sector) VALUES (:news_id, :sector) "
                        "ON CONFLICT DO NOTHING"
                    ),
                    sector_rows,
                )
            if run:
                await self._sync_runs.complete_success(run.id, len(fresh))
            await self._session.commit()
            return NewsIngestResult(len(items), len(fresh), len({l["news_id"] for l in links}), tuple(failed))
        except Exception as exc:
            await self._session.rollback()
            if run:
                try:
                    await self._sync_runs.complete_failed(run.id, str(exc)[:2000])
                    await self._session.commit()
                except Exception:
                    await self._session.rollback()
            raise
