"""Shared bits for the built-in sources: a browser-like HTTP client, RSS parsing,
and per-source health (docs/NEWS_ENGINE.md §7, "each source records its health")."""

from __future__ import annotations

import re
import statistics
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

import httpx

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"


def client(referer: str | None = None, timeout: float = 20.0, accept: str = "application/json, text/plain, */*") -> httpx.Client:
    headers = {"User-Agent": UA, "Accept": accept, "Accept-Language": "en-IN,en;q=0.9"}
    if referer:
        headers["Referer"] = referer
    return httpx.Client(headers=headers, timeout=timeout, follow_redirects=True)


def parse_rss(xml_text: str, default_time: datetime | None = None) -> list[dict]:
    """[{title, link, published, source}] from an RSS 2.0 feed. Bad XML gives [].
    Items without a pubDate get default_time (the time we saw them), or are dropped."""
    try:
        root = ET.fromstring(xml_text.encode("utf-8", "ignore"))
    except ET.ParseError:
        return []
    out = []
    for it in root.iter("item"):
        title = re.sub(r"\s+", " ", it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        raw = (it.findtext("pubDate") or "").strip()
        src = (it.findtext("source") or "").strip()
        if not title or not link.startswith("http"):
            continue
        try:
            when = parsedate_to_datetime(raw)
        except (TypeError, ValueError):
            if default_time is None:
                continue
            when = default_time
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        out.append({"title": title[:400], "link": link, "published": when, "source": src})
    return out


@dataclass
class Health:
    name: str
    last_run: datetime | None = None
    last_ok: datetime | None = None
    last_error: str | None = None
    failures: int = 0  # in a row
    items_last: int = 0
    items_total: int = 0
    delays: list[float] = field(default_factory=list)  # published -> seen, seconds, recent live items

    def ok(self, at: datetime, items: int, delays: list[float] | None = None) -> None:
        self.last_run = self.last_ok = at
        self.failures = 0
        self.last_error = None
        self.items_last = items
        self.items_total += items
        self.add_delays(delays or [])

    def add_delays(self, delays: list[float]) -> None:
        """Published → seen, only for items that were new to us on this poll."""
        self.delays = (self.delays + [d for d in delays if d >= 0])[-200:]

    def fail(self, at: datetime, err: str) -> None:
        self.last_run = at
        self.failures += 1
        self.last_error = err[:300]

    @property
    def delay_p50(self) -> float | None:
        return round(statistics.median(self.delays), 1) if self.delays else None

    @property
    def status(self) -> str:
        if self.last_run is None:
            return "idle"
        return "ok" if self.failures == 0 else "failing" if self.failures >= 3 else "retrying"

    def as_dict(self) -> dict:
        return {
            "name": self.name, "status": self.status, "last_run": self.last_run, "last_ok": self.last_ok,
            "last_error": self.last_error, "failures": self.failures, "items_last": self.items_last,
            "items_total": self.items_total, "delay_p50_s": self.delay_p50,
        }
