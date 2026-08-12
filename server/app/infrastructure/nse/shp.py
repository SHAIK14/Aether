"""NSE Shareholding Pattern (SHP) — corporate-share-holdings-master + XBRL.

Same warm-cookie/retry shape as filings.py. The list endpoint gives a quick
promoter%/public% summary; the linked XBRL has the dimensional category
breakdown (FII/DII/pledge) — see shp_xbrl.py for that parse.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

WARM_URL = "https://www.nseindia.com/companies-listing/corporate-filings-shareholding-pattern"
MASTER_URL = "https://www.nseindia.com/api/corporate-share-holdings-master"

IST = timezone(timedelta(hours=5, minutes=30))


@dataclass(frozen=True, slots=True)
class NseShpFiling:
    symbol: str
    period_end: date
    broadcast_at: datetime | None
    promoter_pct_summary: float | None
    public_pct_summary: float | None
    xbrl_url: str


class NseShpError(RuntimeError):
    pass


def _parse_date(raw: str | None) -> date | None:
    if not raw:
        return None
    raw = raw.strip()
    for fmt in ("%d-%b-%Y", "%d-%m-%Y"):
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
            return datetime.strptime(raw, fmt).replace(tzinfo=IST)
        except ValueError:
            continue
    return None


def _num(raw: str | None) -> float | None:
    if raw is None:
        return None
    raw = raw.strip()
    if not raw or raw == "-":
        return None
    try:
        return float(raw)
    except ValueError:
        return None


def _row_to_filing(row: dict) -> NseShpFiling | None:
    symbol = (row.get("symbol") or "").strip().upper()
    xbrl = (row.get("xbrl") or "").strip()
    period_end = _parse_date(row.get("date"))
    if not symbol or not xbrl or period_end is None:
        return None
    return NseShpFiling(
        symbol=symbol,
        period_end=period_end,
        broadcast_at=_parse_broadcast(row.get("broadcastDate")),
        promoter_pct_summary=_num(row.get("pr_and_prgrp")),
        public_pct_summary=_num(row.get("public_val")),
        xbrl_url=xbrl,
    )


class NseShpClient:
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
                logger.debug("NSE SHP warm %s: %s", url, exc)
        self._warmed = True

    def _get(self, client: httpx.Client, url: str) -> httpx.Response:
        self._warm(client)
        resp = client.get(url)
        if resp.status_code in {401, 403}:
            self._warmed = False
            self._warm(client)
            resp = client.get(url)
        return resp

    def list_symbol(self, symbol: str) -> list[NseShpFiling]:
        """Recent quarterly SHP filings for one symbol."""
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as client:
            resp = self._get(client, f"{MASTER_URL}?symbol={symbol}&index=equities")
            if resp.status_code != 200:
                raise NseShpError(f"SHP list HTTP {resp.status_code} for {symbol}")
            try:
                raw = resp.json()
            except Exception as exc:  # noqa: BLE001
                raise NseShpError(f"SHP list not JSON for {symbol}: {exc}") from exc
        if not isinstance(raw, list):
            raise NseShpError(f"SHP list unexpected shape for {symbol}")
        return [f for row in raw if (f := _row_to_filing(row)) is not None]

    def list_all(self) -> list[NseShpFiling]:
        """Bulk discovery feed — current-quarter filings across ~the whole universe
        in one request (~2.3k rows). Caller filters by broadcast_at for incremental
        catch-up, same shape as NseFilingsClient.list_quarterly()."""
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as client:
            resp = self._get(client, f"{MASTER_URL}?index=equities")
            if resp.status_code != 200:
                raise NseShpError(f"SHP list-all HTTP {resp.status_code}")
            try:
                raw = resp.json()
            except Exception as exc:  # noqa: BLE001
                raise NseShpError(f"SHP list-all not JSON: {exc}") from exc
        if not isinstance(raw, list):
            raise NseShpError("SHP list-all unexpected shape")
        return [f for row in raw if (f := _row_to_filing(row)) is not None]

    def download_xbrl(self, url: str) -> str:
        with httpx.Client(
            headers={**self._headers, "Accept": "application/xml,text/xml,*/*"},
            follow_redirects=True,
            timeout=self._timeout,
        ) as client:
            resp = self._get(client, url)
            if resp.status_code != 200:
                raise NseShpError(f"SHP XBRL HTTP {resp.status_code} for {url}")
            text = resp.text
            if "<html" in text[:400].lower():
                raise NseShpError(f"SHP XBRL returned HTML for {url}")
            return text
