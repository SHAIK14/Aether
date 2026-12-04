"""Free news sources: publisher RSS feeds, Google News search feeds, government
releases (PIB, through its own feed and Google News) and SEBI orders.

Only the headline, link and time are kept; article text is never copied
(docs/NEWS_ENGINE.md §4). Each feed is fetched on its own, so one publisher being
down does not lose the others: the source fails only when every feed fails."""

from __future__ import annotations

import hashlib
import re
import time
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, quote_plus, urlparse

from news_engine.clock import IST
from news_engine.model import PRIMARY, SECONDARY, TERTIARY, RawItem
from news_engine.sources.base import client, parse_rss

PUBLISHERS: dict[str, tuple[str, str]] = {
    "et_stocks": ("Economic Times", "https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms"),
    "et_markets": ("Economic Times", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms"),
    "mint_markets": ("Mint", "https://www.livemint.com/rss/markets"),
    "mint_companies": ("Mint", "https://www.livemint.com/rss/companies"),
    "cnbc_market": ("CNBC-TV18", "https://www.cnbctv18.com/commonfeeds/v1/cne/rss/market.xml"),
    "bs_markets": ("Business Standard", "https://www.business-standard.com/rss/markets-106.rss"),
    "bl_markets": ("BusinessLine", "https://www.thehindubusinessline.com/markets/feeder/default.rss"),
    "bl_companies": ("BusinessLine", "https://www.thehindubusinessline.com/companies/feeder/default.rss"),
}


_GOV_JUNK = re.compile(r"^(?:photo|home page|all infographics|press information bureau|infographic|video)", re.I)


def _id(link: str) -> str:
    return hashlib.md5(link.encode()).hexdigest()


def _ascii_share(s: str) -> float:
    return sum(c.isascii() for c in s) / max(1, len(s))


class _Feeds:
    pause_s = 0.0  # wait between requests to the same host
    stamp_missing = False  # feeds without pubDate: use the time we saw the item

    def _fetch_all(self, feeds: dict[str, str]) -> tuple[list[tuple[str, dict]], list[str]]:
        got: list[tuple[str, dict]] = []
        failed: list[str] = []
        now = datetime.now(IST)
        limited = False
        with client(accept="application/rss+xml,application/xml,text/xml,*/*") as c:
            for n, (key, url) in enumerate(feeds.items()):
                if limited:
                    failed.append(key)
                    continue
                if n and self.pause_s:
                    time.sleep(self.pause_s)
                try:
                    r = c.get(url)
                    if r.status_code == 429:
                        limited = True  # rate-limited: stop this run, try again next time
                        failed.append(key)
                        continue
                    r.raise_for_status()
                    items = parse_rss(r.text, now if self.stamp_missing else None)
                    if not items:
                        failed.append(key)
                    got.extend((key, it) for it in items)
                except Exception:  # noqa: BLE001 -- one feed down must not lose the others
                    failed.append(key)
        if feeds and len(failed) == len(feeds):
            raise RuntimeError("all feeds failed: " + ", ".join(failed))
        self.failed = failed
        return got, failed


class PublisherNews(_Feeds):
    name = "news_rss"
    family = "news"
    trust = SECONDARY
    interval_s = 300
    fast_interval_s = 120

    def __init__(self, feeds: dict[str, tuple[str, str]] | None = None) -> None:
        self.feeds = feeds or PUBLISHERS
        self.failed: list[str] = []

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        got, _ = self._fetch_all({k: u for k, (_, u) in self.feeds.items()})
        out = []
        for key, it in got:
            if it["published"] > now + timedelta(hours=1):
                continue
            out.append(RawItem(
                source=self.name, native_id=_id(it["link"]), published_at=it["published"], seen_at=now,
                title=it["title"], url=it["link"], kind="news", family="news", trust=SECONDARY,
                category=self.feeds[key][0], data={"publisher": self.feeds[key][0], "feed": key},
            ))
        return out


class GoogleNews(_Feeds):
    """Google News search feeds for a list of company names (watchlists first), for
    wider coverage than the publisher feeds. Personal use only (Google's feed terms)."""

    name = "google_news"
    family = "news"
    trust = TERTIARY
    interval_s = 1800
    fast_interval_s = 1200
    PER_RUN = 12
    pause_s = 2.5  # Google rate-limits fast clients (HTTP 429)

    def __init__(self, queries: Callable[[], list[tuple[str, str]]]) -> None:
        self.queries = queries  # -> [(symbol, search phrase)]
        self._turn = 0
        self.failed: list[str] = []

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        qs = self.queries()
        if not qs:
            return []
        start = (self._turn * self.PER_RUN) % len(qs)
        batch = (qs + qs)[start : start + min(self.PER_RUN, len(qs))]
        self._turn += 1
        feeds = {sym: "https://news.google.com/rss/search?q=" + quote_plus('"' + phrase + '" when:2d') + "&hl=en-IN&gl=IN&ceid=IN:en" for sym, phrase in batch}
        got, _ = self._fetch_all(feeds)
        out = []
        for sym, it in got:
            title = re.sub(r"\s+-\s+[^-]{2,60}$", "", it["title"])  # drop " - Publisher"
            out.append(RawItem(
                source=self.name, native_id=_id(it["link"]), published_at=it["published"], seen_at=now,
                title=title, url=it["link"], kind="news", family="news", trust=TERTIARY,
                category=it.get("source") or "Google News", data={"publisher": it.get("source") or "", "query": sym},
            ))
        return out


class BingNews(GoogleNews):
    """Bing News search feeds: the same company queries as GoogleNews, the backup when
    Google rate-limits us. Links point at the publisher (Bing's redirect is unwrapped),
    so the same article from both search engines is stored once."""

    name = "bing_news"
    pause_s = 2.0

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        qs = self.queries()
        if not qs:
            return []
        start = (self._turn * self.PER_RUN) % len(qs)
        batch = (qs + qs)[start : start + min(self.PER_RUN, len(qs))]
        self._turn += 1
        feeds = {sym: "https://www.bing.com/news/search?q=" + quote_plus('"' + phrase + '"') + "&format=rss&setlang=en-IN&cc=IN" for sym, phrase in batch}
        got, _ = self._fetch_all(feeds)
        out = []
        for sym, it in got:
            if now - it["published"] > timedelta(days=3):
                continue
            link = it["link"]
            real = parse_qs(urlparse(link).query).get("url")
            if real:
                link = real[0]
            out.append(RawItem(
                source=self.name, native_id=_id(link), published_at=it["published"], seen_at=now, title=it["title"], url=link,
                kind="news", family="news", trust=TERTIARY, category="Bing News", data={"publisher": urlparse(link).netloc, "query": sym},
            ))
        return out


class GovReleases(_Feeds):
    """Government press releases: PIB's own feed (English titles only) and Google News
    restricted to pib.gov.in for orders, approvals and policy."""

    name = "gov"
    family = "gov"
    stamp_missing = True  # PIB's own feed has no pubDate
    pause_s = 2.0
    trust = PRIMARY  # an official release, like a filing
    interval_s = 1800
    fast_interval_s = 900
    FEEDS = {
        "pib": "https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3",
        "pib_google": "https://news.google.com/rss/search?q=" + quote_plus("site:pib.gov.in (contract OR order OR approves OR cabinet OR policy OR duty OR scheme) when:2d") + "&hl=en-IN&gl=IN&ceid=IN:en",
    }

    def __init__(self) -> None:
        self.failed: list[str] = []

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        got, _ = self._fetch_all(self.FEEDS)
        out = []
        for key, it in got:
            title = re.sub(r"\s+-\s+(?:pib\.gov\.in|www\.pib\.gov\.in|पीआईबी|PIB)$", "", it["title"])
            if _ascii_share(title) < 0.9 or _GOV_JUNK.search(title) or now - it["published"] > timedelta(days=3):
                continue
            out.append(RawItem(
                source=self.name, native_id=_id(title.lower()), published_at=it["published"], seen_at=now,
                title=title, url=it["link"], kind="news", family="gov", trust=PRIMARY, category="PIB",
                data={"publisher": "PIB", "feed": key},
            ))
        return out


class SebiOrders:
    """SEBI's enforcement orders page (HTML table: date, title, link)."""

    name = "sebi"
    family = "sebi"
    trust = PRIMARY  # the regulator's own order
    interval_s = 3600
    fast_interval_s = 3600
    URL = "https://www.sebi.gov.in/sebiweb/home/HomeAction.do?doListing=yes&sid=2&ssid=9&smid=6"
    _ROW = re.compile(r"<td>\s*([A-Z][a-z]{2} \d{1,2}, \d{4})\s*</td>.*?<a href=\"([^\"]+)\"[^>]*title=\"([^\"]+)\"", re.S)

    def poll(self, since: datetime | None) -> list[RawItem]:
        now = datetime.now(IST)
        with client(accept="text/html,*/*") as c:
            r = c.get(self.URL)
            r.raise_for_status()
        out = []
        for d, link, title in self._ROW.findall(r.text):
            try:
                when = datetime.strptime(d, "%b %d, %Y").replace(hour=18, tzinfo=IST)
            except ValueError:
                continue
            out.append(RawItem(
                source=self.name, native_id=_id(link), published_at=when, seen_at=now, title=title.strip()[:400],
                url=link, kind="news", family="sebi", trust=PRIMARY, category="SEBI order",
            ))
        if not out:
            raise RuntimeError("SEBI orders page: no rows found (layout changed?)")
        return out


def utc(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc)
