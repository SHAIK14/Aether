"""BSE results-snapshot client -- a real alternative to NSE XBRL parsing.

BSE mandates XBRL within 24h of the PDF results (SEBI LODR), and separately
exposes an already-parsed JSON snapshot (`TabResults_PAR/w`) for the latest
1-2 quarters of any listed company -- no XBRL/PDF parsing needed on our end
at all, BSE has done it server-side. Verified live against both a mega-cap
(RELIANCE) and a micro-cap (MODIRUBBER, which NSE's structured index had
essentially abandoned) -- both return real numbers.

Caveat, confirmed by testing the `qtr` param: this endpoint only ever
returns the current rolling snapshot (same "latest ~2 quarters" ceiling as
Yahoo), not deep history. It's a better GOING-FORWARD source, not a
retroactive fix for quarters already missed.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

API_URL = "https://api.bseindia.com/BseIndiaAPI/api"
WARM_URL = "https://www.bseindia.com"

_MONTH_ABBR = {
    "Jan": 1, "Feb": 2, "Mar": 3, "Apr": 4, "May": 5, "Jun": 6,
    "Jul": 7, "Aug": 8, "Sep": 9, "Oct": 10, "Nov": 11, "Dec": 12,
}
_QUARTER_END_DAY = {3: 31, 6: 30, 9: 30, 12: 31}


class BseResultsError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class BseQuarterSnapshot:
    period_end: date
    sales_cr: float | None
    pat_cr: float | None
    eps_basic: float | None


@dataclass(frozen=True, slots=True)
class BseResultCalendarRow:
    scrip_code: str
    symbol: str
    meeting_date: date
    url: str | None


class BseResultsClient:
    def __init__(self, *, timeout: float = 20.0) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": DEFAULT_UA,
            "Accept": "application/json, text/plain, */*",
            "Referer": "https://www.bseindia.com/",
        }
        self._warmed = False

    def _client(self) -> httpx.Client:
        return httpx.Client(headers=self._headers, timeout=self._timeout, follow_redirects=True)

    def _warm(self, client: httpx.Client) -> None:
        if self._warmed:
            return
        try:
            client.get(WARM_URL)
        except httpx.HTTPError:
            pass
        self._warmed = True

    def lookup_scrip_code(self, symbol: str) -> tuple[str, str | None] | None:
        """(scrip_code, isin) for an NSE trading symbol, via BSE's own search
        -- matching by the exact trading symbol substring in the response,
        not fuzzy name matching, so a mismatch fails closed (returns None)
        rather than silently picking the wrong company."""
        with self._client() as client:
            self._warm(client)
            resp = client.get(f"{API_URL}/PeerSmartSearch/w", params={"Type": "SS", "text": symbol})
            if resp.status_code != 200:
                raise BseResultsError(f"scrip search HTTP {resp.status_code} for {symbol}")
            html = resp.json()  # response body is a JSON string containing raw HTML
        if not isinstance(html, str):
            return None
        for li in re.findall(r"<li[^>]*>.*?</li>", html, re.S):
            m = re.search(r"liclick\('(\d+)'", li)
            if not m:
                continue
            scrip_code = m.group(1)
            # The visible <span> lists SYMBOL, ISIN, scrip code separated by
            # &nbsp; runs -- strip tags/entities, then split on whitespace.
            span_m = re.search(r"<span>(.*?)</span>", li, re.S)
            if not span_m:
                continue
            text = re.sub(r"<[^>]+>", "", span_m.group(1))
            text = text.replace("&nbsp;", " ")
            parts = [p for p in text.split() if p]
            if not parts or parts[0].upper() != symbol.upper():
                continue
            isin = next((p for p in parts if len(p) == 12 and p[:2].isalpha()), None)
            return scrip_code, isin
        return None

    def fetch_result_calendar(self, from_date: date, to_date: date) -> list[BseResultCalendarRow]:
        """Scheduled/upcoming results dates for the whole exchange, filed by
        the company itself (not predicted) -- same category of signal as the
        NSE board-meeting-intimation feed we already ingest, just a second,
        independent source for the same "who's reporting soon" question."""
        with self._client() as client:
            self._warm(client)
            resp = client.get(
                f"{API_URL}/Corpforthresults/w",
                params={"fromdate": from_date.strftime("%Y%m%d"), "todate": to_date.strftime("%Y%m%d")},
            )
            if resp.status_code != 200:
                raise BseResultsError(f"result calendar HTTP {resp.status_code}")
            raw = resp.json()
        if not isinstance(raw, list):
            return []
        out: list[BseResultCalendarRow] = []
        for row in raw:
            scrip_code = str(row.get("scrip_Code") or "").strip()
            symbol = str(row.get("short_name") or "").strip().upper()
            meeting_date = _parse_bse_date(row.get("meeting_date"))
            if not scrip_code or not symbol or meeting_date is None:
                continue
            out.append(
                BseResultCalendarRow(scrip_code=scrip_code, symbol=symbol, meeting_date=meeting_date, url=row.get("URL"))
            )
        return out

    def fetch_results_snapshot(self, scrip_code: str) -> list[BseQuarterSnapshot]:
        """Latest ~2 quarters, already parsed by BSE -- no XBRL/PDF involved."""
        with self._client() as client:
            self._warm(client)
            resp = client.get(
                f"{API_URL}/TabResults_PAR/w",
                params={"scripcode": scrip_code, "tabtype": "RESULTS"},
            )
            if resp.status_code != 200:
                raise BseResultsError(f"results HTTP {resp.status_code} for {scrip_code}")
            raw = resp.json()
        import json as _json

        if isinstance(raw, str):
            raw = _json.loads(raw)

        # col2/col3 are the two quarter labels ("Jun-26", "Mar-26"); col4 is
        # a YTD/FY figure, not a clean completed quarter or year -- skipped,
        # not misrepresented as either.
        labels = {"v1": raw.get("col2"), "v2": raw.get("col3")}
        by_title: dict[str, dict[str, str]] = {}
        for item in raw.get("resultinCr", []):
            title = (item.get("title") or "").strip().lower()
            by_title[title] = item

        out: list[BseQuarterSnapshot] = []
        seen_periods: set[date] = set()
        for key, label in labels.items():
            period_end = _parse_period_label(label)
            if period_end is None or period_end in seen_periods:
                # BSE occasionally mirrors the same column label into both
                # slots for companies with thin reporting history -- two
                # rows with the same period_end would collide inside a
                # single upsert batch (Postgres can't ON CONFLICT the same
                # row twice in one statement), so only the first is kept.
                continue
            seen_periods.add(period_end)
            sales = _num(by_title.get("revenue", {}).get(key))
            pat = _num(by_title.get("net profit", {}).get(key))
            eps = _num(by_title.get("eps", {}).get(key))
            if sales is None and pat is None and eps is None:
                continue
            out.append(BseQuarterSnapshot(period_end=period_end, sales_cr=sales, pat_cr=pat, eps_basic=eps))
        return out


def _parse_period_label(label: str | None) -> date | None:
    """'Jun-26' -> 2026-06-30. Only recognizes quarter-end months; anything
    else (a half-year or FY label BSE sometimes substitutes) returns None
    rather than guessing a wrong date."""
    if not label:
        return None
    m = re.match(r"^([A-Za-z]{3})-(\d{2})$", label.strip())
    if not m:
        return None
    mon = _MONTH_ABBR.get(m.group(1).title())
    if mon is None or mon not in _QUARTER_END_DAY:
        return None
    year = 2000 + int(m.group(2))
    return date(year, mon, _QUARTER_END_DAY[mon])


def _parse_bse_date(raw: str | None) -> date | None:
    """'14 Aug 2026' -> date(2026, 8, 14)."""
    if not raw:
        return None
    try:
        return datetime.strptime(raw.strip(), "%d %b %Y").date()
    except ValueError:
        return None


def _num(raw: str | None) -> float | None:
    if raw is None:
        return None
    s = raw.strip().replace(",", "")
    if s in ("", "--", "-", "NA", "N/A"):
        return None
    try:
        return float(s)
    except ValueError:
        return None
