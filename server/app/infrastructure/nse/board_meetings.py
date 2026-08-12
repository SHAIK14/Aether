"""NSE Board Meeting Intimations — real, company-announced future results dates.

Different from filings.py's announcements wire: this is a dedicated NSE
endpoint (corporate-board-meetings) that lists scheduled board meetings with
their stated purpose, before the meeting happens. Not a prediction — the
company itself files this in advance.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

WARM_URL = "https://www.nseindia.com/companies-listing/corporate-filings-board-meetings"
BM_URL = "https://www.nseindia.com/api/corporate-board-meetings"

IST = timezone(timedelta(hours=5, minutes=30))


@dataclass(frozen=True, slots=True)
class BoardMeeting:
    symbol: str
    meeting_date: date
    purpose: str
    announced_at: datetime | None
    attachment_url: str | None


class NseBoardMeetingsError(RuntimeError):
    pass


def _parse_date(raw: str | None) -> date | None:
    if not raw:
        return None
    try:
        return datetime.strptime(raw.strip(), "%d-%b-%Y").date()
    except ValueError:
        return None


def _parse_announced(raw: str | None) -> datetime | None:
    if not raw:
        return None
    try:
        return datetime.strptime(raw.strip(), "%d-%b-%Y %H:%M:%S").replace(tzinfo=IST)
    except ValueError:
        return None


class NseBoardMeetingsClient:
    def __init__(self, *, timeout: float = 45.0) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": DEFAULT_UA,
            "Accept": "application/json,text/plain,*/*",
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
                logger.debug("NSE board-meetings warm %s: %s", url, exc)
        self._warmed = True

    def _get(self, client: httpx.Client, url: str) -> httpx.Response:
        self._warm(client)
        resp = client.get(url)
        if resp.status_code in {401, 403}:
            self._warmed = False
            self._warm(client)
            resp = client.get(url)
        return resp

    def fetch(self, from_date: date, to_date: date) -> list[BoardMeeting]:
        """Board meetings scheduled in [from_date, to_date] — only rows whose
        stated purpose names financial results (companies also file board
        meeting intimations for dividends, buybacks, fundraising, etc)."""
        qs = (
            f"index=equities&from_date={from_date.strftime('%d-%m-%Y')}"
            f"&to_date={to_date.strftime('%d-%m-%Y')}"
        )
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as client:
            resp = self._get(client, f"{BM_URL}?{qs}")
            if resp.status_code != 200:
                raise NseBoardMeetingsError(f"board-meetings HTTP {resp.status_code}")
            try:
                raw = resp.json()
            except Exception as exc:  # noqa: BLE001
                raise NseBoardMeetingsError(f"board-meetings not JSON: {exc}") from exc
        if not isinstance(raw, list):
            raise NseBoardMeetingsError("board-meetings unexpected shape")

        out: list[BoardMeeting] = []
        for row in raw:
            purpose = (row.get("bm_purpose") or "").strip()
            if "financial result" not in purpose.lower():
                continue
            symbol = (row.get("bm_symbol") or "").strip().upper()
            meeting_date = _parse_date(row.get("bm_date"))
            if not symbol or meeting_date is None:
                continue
            out.append(
                BoardMeeting(
                    symbol=symbol,
                    meeting_date=meeting_date,
                    purpose=purpose,
                    announced_at=_parse_announced(row.get("bm_timestamp")),
                    attachment_url=(row.get("attachment") or "").strip() or None,
                )
            )
        return out
