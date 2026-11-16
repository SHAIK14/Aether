"""NSE corporate financial-results list + XBRL download (session + cookie)."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from datetime import time as dtime

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

WARM_URL = "https://www.nseindia.com/companies-listing/corporate-filings-financial-results"
RESULTS_URL = "https://www.nseindia.com/api/corporates-financial-results"
ANN_URL = "https://www.nseindia.com/api/corporate-announcements"
INTEGRATED_URL = "https://www.nseindia.com/api/integrated-filing-results"
ANN_WARM = "https://www.nseindia.com/companies-listing/corporate-filings-announcements"

_RESULTS_TEXT = re.compile(r"financial result|quarter ended|un-?audited|audited financial", re.I)


@dataclass(frozen=True, slots=True)
class NseResultFiling:
    symbol: str
    period_end: date
    period_type: str  # Q | Y
    broadcast_at: datetime | None
    xbrl_url: str
    seq_number: str | None
    consolidated: bool
    relating_to: str | None
    # Which of the three NSE endpoints produced this row -- "index" and
    # "integrated" carry real XBRL; "board" is a documented PDF-only
    # fallback that exists purely to record *that* a result happened.
    # Dedup (see NseResultsService._prefer_best) must rank by this FIRST,
    # `consolidated` only as a tiebreak within the same source -- otherwise
    # a standalone-only reporter's real XBRL (consolidated=False, from
    # "index") loses to a fallback "board" row that hardcodes
    # consolidated=True, discarding the one entry that actually parses.
    source: str = "index"


class NseFilingsError(RuntimeError):
    pass


def infer_quarter_end(asof: date) -> date:
    """Most recent Mar / Jun / Sep / Dec month-end on or before `asof`."""
    for year in (asof.year, asof.year - 1):
        for month, day in ((12, 31), (9, 30), (6, 30), (3, 31)):
            if year == asof.year and month > asof.month:
                continue
            try:
                d = date(year, month, day)
            except ValueError:
                continue
            if d <= asof:
                return d
    return date(asof.year - 1, 12, 31)


def _parse_period_from_text(text: str | None) -> date | None:
    """'Financial results for quarter ended June 30, 2026' → 2026-06-30."""
    if not text:
        return None
    import re

    m = re.search(
        r"ended\s+([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})",
        text,
        re.I,
    )
    if not m:
        return None
    try:
        return datetime.strptime(f"{m.group(2)} {m.group(1)} {m.group(3)}", "%d %B %Y").date()
    except ValueError:
        try:
            return datetime.strptime(f"{m.group(2)} {m.group(1)} {m.group(3)}", "%d %b %Y").date()
        except ValueError:
            return None


def _parse_period_end(raw: str | None) -> date | None:
    if not raw:
        return None
    raw = raw.strip()
    for fmt in ("%d-%b-%Y", "%d-%m-%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    return None


def _parse_broadcast(raw: str | None) -> datetime | None:
    if not raw:
        return None
    raw = raw.strip()
    for fmt in ("%d-%b-%Y %H:%M:%S", "%d-%m-%Y %H:%M:%S"):
        try:
            return datetime.strptime(raw, fmt).replace(tzinfo=timezone(timedelta(hours=5, minutes=30)))
        except ValueError:
            continue
    return None


def _period_type(period: str | None, relating: str | None) -> str:
    blob = f"{period or ''} {relating or ''}".lower()
    if "annual" in blob or "year ended" in blob:
        return "Y"
    return "Q"


class NseFilingsClient:
    def __init__(self, *, timeout: float = 45.0) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": DEFAULT_UA,
            "Accept": "application/json,text/plain,*/*",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": WARM_URL,
        }
        self._warmed = False

    def _warm(self, client: httpx.Client) -> None:
        if self._warmed:
            return
        for url in ("https://www.nseindia.com", WARM_URL):
            try:
                client.get(url)
            except httpx.HTTPError as exc:
                logger.debug("NSE filings warm %s: %s", url, exc)
        self._warmed = True

    def _get(self, client: httpx.Client, url: str) -> httpx.Response:
        self._warm(client)
        resp = client.get(url)
        if resp.status_code in {401, 403}:
            self._warmed = False
            self._warm(client)
            resp = client.get(url)
        return resp

    def list_quarterly(self) -> list[NseResultFiling]:
        """Full quarterly results index (filter broadcast client-side)."""
        with httpx.Client(
            headers=self._headers, follow_redirects=True, timeout=self._timeout
        ) as client:
            resp = self._get(
                client,
                f"{RESULTS_URL}?index=equities&period=Quarterly",
            )
            if resp.status_code != 200:
                raise NseFilingsError(f"results list HTTP {resp.status_code}")
            try:
                raw = resp.json()
            except Exception as exc:  # noqa: BLE001
                raise NseFilingsError(f"results list not JSON: {exc}") from exc
        if not isinstance(raw, list):
            raise NseFilingsError("results list unexpected shape")
        out: list[NseResultFiling] = []
        for row in raw:
            filing = _row_to_filing(row)
            if filing:
                out.append(filing)
        return out

    def list_integrated_results(self, since: date, *, max_pages: int = 80) -> list[NseResultFiling]:
        """Results filed under 'Integrated Filing- Financials', with their XBRL.

        This is where NSE has published structured results since the March 2025
        quarter; the older corporates-financial-results index stopped at
        December 2024. Newest first, paged, read back to `since`.
        """
        out: list[NseResultFiling] = []
        with httpx.Client(
            headers=self._headers, follow_redirects=True, timeout=self._timeout
        ) as client:
            for page in range(1, max_pages + 1):
                resp = self._get(
                    client,
                    f"{INTEGRATED_URL}?index=equities&period_ended=all"
                    f"&type=Integrated%20Filing-%20Financials&page={page}&size=100",
                )
                if resp.status_code != 200:
                    raise NseFilingsError(f"integrated results HTTP {resp.status_code}")
                rows = (resp.json() or {}).get("data") or []
                if not rows:
                    break
                older = 0
                for row in rows:
                    b_at = _parse_broadcast(row.get("broadcast_Date"))
                    if b_at is not None and b_at.date() < since:
                        older += 1
                        continue
                    symbol = (row.get("symbol") or "").strip().upper()
                    xbrl = (row.get("xbrl") or "").strip()
                    period_end = _parse_period_end(row.get("qe_Date"))
                    if not symbol or not xbrl.lower().endswith(".xml") or period_end is None:
                        continue
                    out.append(
                        NseResultFiling(
                            symbol=symbol,
                            period_end=period_end,
                            period_type="Q",
                            broadcast_at=b_at,
                            xbrl_url=xbrl,
                            seq_number=str(row["seq_Id"]) if row.get("seq_Id") is not None else None,
                            consolidated=str(row.get("consolidated") or "").lower().startswith("consol"),
                            relating_to=row.get("type_Sub"),
                            source="xbrl",
                        )
                    )
                if older == len(rows):
                    break
        return out

    def list_integrated_announcements(self, since: date) -> list[NseResultFiling]:
        """Current results wire: desc == 'Integrated Filing- Financial' (post Mar-2025)."""
        today = date.today()
        qs = (
            f"index=equities&from_date={since.strftime('%d-%m-%Y')}"
            f"&to_date={today.strftime('%d-%m-%Y')}"
        )
        with httpx.Client(
            headers={**self._headers, "Referer": ANN_WARM},
            follow_redirects=True,
            timeout=self._timeout,
        ) as client:
            self._warmed = False
            for url in ("https://www.nseindia.com", ANN_WARM):
                try:
                    client.get(url)
                except httpx.HTTPError:
                    pass
            resp = client.get(f"{ANN_URL}?{qs}")
            if resp.status_code in {401, 403}:
                client.get("https://www.nseindia.com")
                resp = client.get(f"{ANN_URL}?{qs}")
            if resp.status_code != 200:
                raise NseFilingsError(f"announcements HTTP {resp.status_code}")
            raw = resp.json()
        if not isinstance(raw, list):
            raise NseFilingsError("announcements unexpected shape")
        out: list[NseResultFiling] = []
        for row in raw:
            desc = (row.get("desc") or "").strip().lower()
            if desc != "integrated filing- financial":
                continue
            symbol = (row.get("symbol") or "").strip().upper()
            att = (row.get("attchmntFile") or "").strip()
            if not symbol or not att:
                continue
            b_at = _parse_broadcast(row.get("an_dt") or row.get("exchdisstime"))
            period_end = _parse_period_from_text(row.get("attchmntText"))
            if period_end is None and b_at is not None:
                period_end = infer_quarter_end(b_at.date())
            if period_end is None:
                continue
            out.append(
                NseResultFiling(
                    symbol=symbol,
                    period_end=period_end,
                    period_type="Q",
                    broadcast_at=b_at,
                    xbrl_url=att,
                    seq_number=str(row["seq_id"]) if row.get("seq_id") is not None else None,
                    consolidated=True,
                    relating_to=row.get("attchmntText"),
                    source="integrated",
                )
            )
        return out

    def list_board_meeting_results(self, since: date) -> list[NseResultFiling]:
        """'Outcome of Board Meeting' announcements whose text names a results
        period (most companies still file results this way, not just the
        'Integrated Filing- Financial' wire). These are PDF-only (no XBRL) —
        callers get NseFilingsError('pdf-not-xbrl') on download, which the
        results service already treats as "record the filing, no numeric
        levels" (same fallback as any other non-XBRL filing)."""
        today = date.today()
        qs = (
            f"index=equities&from_date={since.strftime('%d-%m-%Y')}"
            f"&to_date={today.strftime('%d-%m-%Y')}"
        )
        with httpx.Client(
            headers={**self._headers, "Referer": ANN_WARM},
            follow_redirects=True,
            timeout=self._timeout,
        ) as client:
            self._warmed = False
            for url in ("https://www.nseindia.com", ANN_WARM):
                try:
                    client.get(url)
                except httpx.HTTPError:
                    pass
            resp = client.get(f"{ANN_URL}?{qs}")
            if resp.status_code in {401, 403}:
                client.get("https://www.nseindia.com")
                resp = client.get(f"{ANN_URL}?{qs}")
            if resp.status_code != 200:
                raise NseFilingsError(f"announcements HTTP {resp.status_code}")
            raw = resp.json()
        if not isinstance(raw, list):
            raise NseFilingsError("announcements unexpected shape")
        out: list[NseResultFiling] = []
        for row in raw:
            desc = (row.get("desc") or "").strip().lower()
            if desc != "outcome of board meeting":
                continue
            text = row.get("attchmntText") or ""
            if not _RESULTS_TEXT.search(text):
                continue
            symbol = (row.get("symbol") or "").strip().upper()
            att = (row.get("attchmntFile") or "").strip()
            if not symbol or not att:
                continue
            b_at = _parse_broadcast(row.get("an_dt") or row.get("exchdisstime"))
            period_end = _parse_period_from_text(text)
            if period_end is None and b_at is not None:
                period_end = infer_quarter_end(b_at.date())
            if period_end is None:
                continue
            out.append(
                NseResultFiling(
                    symbol=symbol,
                    period_end=period_end,
                    period_type="Q",
                    broadcast_at=b_at,
                    xbrl_url=att,
                    seq_number=str(row["seq_id"]) if row.get("seq_id") is not None else None,
                    consolidated=True,
                    relating_to=text,
                    source="board",
                )
            )
        return out

    def list_equity_announcements(self, since: date, until: date | None = None) -> list[dict]:
        """Raw equity announcements in [since, until]. Caller filters by desc."""
        until = until or date.today()
        qs = (
            f"index=equities&from_date={since.strftime('%d-%m-%Y')}"
            f"&to_date={until.strftime('%d-%m-%Y')}"
        )
        with httpx.Client(
            headers={**self._headers, "Referer": ANN_WARM},
            follow_redirects=True,
            timeout=self._timeout,
        ) as client:
            for url in ("https://www.nseindia.com", ANN_WARM):
                try:
                    client.get(url)
                except httpx.HTTPError:
                    pass
            resp = client.get(f"{ANN_URL}?{qs}")
            if resp.status_code in {401, 403}:
                client.get("https://www.nseindia.com")
                resp = client.get(f"{ANN_URL}?{qs}")
            if resp.status_code != 200:
                raise NseFilingsError(f"announcements HTTP {resp.status_code}")
            raw = resp.json()
        if not isinstance(raw, list):
            raise NseFilingsError("announcements unexpected shape")
        return raw

    def download_bytes(self, url: str, *, max_bytes: int = 8_000_000) -> bytes:
        with httpx.Client(
            headers={**self._headers, "Accept": "*/*"},
            follow_redirects=True,
            timeout=self._timeout,
        ) as client:
            resp = self._get(client, url)
            if resp.status_code != 200:
                raise NseFilingsError(f"file HTTP {resp.status_code} for {url}")
            if len(resp.content) > max_bytes:
                raise NseFilingsError(f"file too large ({len(resp.content)})")
            return resp.content

    def download_xbrl(self, url: str) -> str:
        with httpx.Client(
            headers={**self._headers, "Accept": "application/xml,text/xml,*/*"},
            follow_redirects=True,
            timeout=self._timeout,
        ) as client:
            resp = self._get(client, url)
            if resp.status_code != 200:
                raise NseFilingsError(f"XBRL HTTP {resp.status_code} for {url}")
            if resp.content[:4] == b"%PDF" or url.lower().endswith(".pdf"):
                raise NseFilingsError("pdf-not-xbrl")
            text = resp.text
            if "<html" in text[:400].lower():
                raise NseFilingsError(f"XBRL returned HTML for {url}")
            return text


def _row_to_filing(row: dict) -> NseResultFiling | None:
    symbol = (row.get("symbol") or "").strip().upper()
    xbrl = (row.get("xbrl") or "").strip()
    period_end = _parse_period_end(row.get("toDate"))
    if not symbol or not xbrl or period_end is None:
        return None
    cons = str(row.get("consolidated") or "").lower().startswith("consol")
    return NseResultFiling(
        symbol=symbol,
        period_end=period_end,
        period_type=_period_type(row.get("period"), row.get("relatingTo")),
        broadcast_at=_parse_broadcast(row.get("broadCastDate")),
        xbrl_url=xbrl,
        seq_number=str(row["seqNumber"]) if row.get("seqNumber") is not None else None,
        consolidated=cons,
        relating_to=row.get("relatingTo"),
    )


def broadcast_on_or_after(filings: list[NseResultFiling], since: date) -> list[NseResultFiling]:
    """Keep rows whose exchange broadcast date is on/after `since` (IST calendar)."""
    start = datetime.combine(since, dtime.min, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    kept: list[NseResultFiling] = []
    for f in filings:
        if f.broadcast_at is None:
            continue
        if f.broadcast_at >= start:
            kept.append(f)
    # Prefer consolidated when the same symbol+period+url family appears twice
    kept.sort(key=lambda f: (f.symbol, f.period_end, not f.consolidated))
    return kept
