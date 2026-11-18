"""SEBI PIT Regulation 7 disclosures (promoter/insider share transactions) —
NSE's `corporates-pit` endpoint. Real, company-filed disclosures (buy / sell /
pledge / pledge revoke / pledge invoke by promoters, directors, KMPs, and
other designated persons) — not a derived or predicted signal.

Same warm-cookie pattern as every other NSE client in this package.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

WARM_URL = "https://www.nseindia.com/companies-listing/corporate-filings-insider-trading"
PIT_URL = "https://www.nseindia.com/api/corporates-pit"
# Since 3 May 2026 NSE lists insider disclosures here, one row per filing with
# its XBRL file; the older corporates-pit endpoint answers with an empty list.
PIT_FILINGS_URL = "https://www.nseindia.com/api/corporates-pit-gg"

IST = timezone(timedelta(hours=5, minutes=30))


@dataclass(frozen=True, slots=True)
class InsiderTrade:
    disclosure_id: str
    symbol: str
    acquirer_name: str
    person_category: str | None
    transaction_type: str | None
    acq_mode: str | None
    security_type: str | None
    security_quantity: float | None
    security_value: float | None
    before_shares_no: float | None
    before_shares_pct: float | None
    after_shares_no: float | None
    after_shares_pct: float | None
    intimation_date: date
    filed_at: datetime | None
    xbrl_url: str | None


class NseInsiderTradingError(RuntimeError):
    pass


def _parse_date(raw: str | None) -> date | None:
    if not raw or raw.strip() in ("", "-"):
        return None
    try:
        return datetime.strptime(raw.strip(), "%d-%b-%Y").date()
    except ValueError:
        return None


def _parse_filed_at(raw: str | None) -> datetime | None:
    if not raw or raw.strip() in ("", "-"):
        return None
    try:
        return datetime.strptime(raw.strip(), "%d-%b-%Y %H:%M").replace(tzinfo=IST)
    except ValueError:
        pass
    try:
        return datetime.strptime(raw.strip(), "%d-%b-%Y %H:%M:%S").replace(tzinfo=IST)
    except ValueError:
        return None


def _num(raw) -> float | None:  # noqa: ANN001
    if raw is None:
        return None
    s = str(raw).strip()
    if s in ("", "-"):
        return None
    try:
        val = float(s.replace(",", ""))
    except ValueError:
        return None
    return val


class NseInsiderTradingClient:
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
                logger.debug("NSE insider-trading warm %s: %s", url, exc)
        self._warmed = True

    def _get(self, client: httpx.Client, url: str) -> httpx.Response:
        self._warm(client)
        resp = client.get(url)
        if resp.status_code in {401, 403}:
            self._warmed = False
            self._warm(client)
            resp = client.get(url)
        return resp

    def fetch(self, from_date: date, to_date: date) -> list[InsiderTrade]:
        """PIT disclosures intimated in [from_date, to_date]. NSE's own field
        (`intimDt`) is what's filtered here -- some filers enter obviously
        wrong dates (typos in `acqfromDt`/`acqtoDt`); that's real filed data,
        not something to silently correct."""
        qs = (
            f"index=equities&from_date={from_date.strftime('%d-%m-%Y')}"
            f"&to_date={to_date.strftime('%d-%m-%Y')}"
        )
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as client:
            resp = self._get(client, f"{PIT_URL}?{qs}")
            if resp.status_code != 200:
                raise NseInsiderTradingError(f"corporates-pit HTTP {resp.status_code}")
            try:
                raw = resp.json()
            except Exception as exc:  # noqa: BLE001
                raise NseInsiderTradingError(f"corporates-pit not JSON: {exc}") from exc
        if not isinstance(raw, dict) or "data" not in raw:
            raise NseInsiderTradingError("corporates-pit unexpected shape")

        out: list[InsiderTrade] = []
        for row in raw["data"]:
            did = str(row.get("did") or "").strip()
            symbol = (row.get("symbol") or "").strip().upper()
            acquirer = (row.get("acqName") or "").strip()
            intim = _parse_date(row.get("intimDt"))
            if not did or not symbol or not acquirer or intim is None:
                continue
            # The endpoint is explicitly filtered by intimation date. NSE
            # occasionally returns obvious century/year typos in `intimDt`;
            # accepting them corrupts 90-day insider scans and chart ordering.
            if intim < from_date or intim > to_date:
                continue
            out.append(
                InsiderTrade(
                    disclosure_id=did,
                    symbol=symbol,
                    acquirer_name=acquirer,
                    person_category=(row.get("personCategory") or "").strip() or None,
                    transaction_type=(row.get("tdpTransactionType") or "").strip() or None,
                    acq_mode=(row.get("acqMode") or "").strip() or None,
                    security_type=(row.get("secType") or "").strip() or None,
                    security_quantity=_num(row.get("secAcq")),
                    security_value=_num(row.get("secVal")),
                    before_shares_no=_num(row.get("befAcqSharesNo")),
                    before_shares_pct=_num(row.get("befAcqSharesPer")),
                    after_shares_no=_num(row.get("afterAcqSharesNo")),
                    after_shares_pct=_num(row.get("afterAcqSharesPer")),
                    intimation_date=intim,
                    filed_at=_parse_filed_at(row.get("date")),
                    xbrl_url=(row.get("xbrl") or "").strip() or None,
                )
            )
        return out

    def list_filings(self, from_date: date | None, to_date: date | None) -> list[InsiderFiling]:
        qs = "index=equities"
        if from_date and to_date:
            qs += f"&from_date={from_date.strftime('%d-%m-%Y')}&to_date={to_date.strftime('%d-%m-%Y')}"
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as client:
            resp = self._get(client, f"{PIT_FILINGS_URL}?{qs}")
            if resp.status_code != 200:
                raise NseInsiderTradingError(f"corporates-pit-gg HTTP {resp.status_code}")
            raw = resp.json()
        if not isinstance(raw, dict) or "data" not in raw:
            raise NseInsiderTradingError("corporates-pit-gg unexpected shape")
        out: list[InsiderFiling] = []
        for row in raw["data"]:
            app_id = str(row.get("appId") or "").strip()
            symbol = (row.get("symbol") or "").strip().upper()
            url = (row.get("xmlFileName") or "").strip()
            if not app_id or not symbol or not url.lower().endswith(".xml"):
                continue
            out.append(
                InsiderFiling(
                    app_id=app_id,
                    prev_app_id=str(row["prevAppId"]).strip() if row.get("prevAppId") else None,
                    symbol=symbol,
                    xbrl_url=url,
                    broadcast_at=_parse_filed_at(row.get("broadcastDateTime")),
                )
            )
        return out


    def download_xml(self, url: str) -> str:
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as client:
            resp = client.get(url)
            if resp.status_code != 200:
                raise NseInsiderTradingError(f"insider xbrl HTTP {resp.status_code}")
            return resp.text


@dataclass(frozen=True, slots=True)
class InsiderFiling:
    app_id: str
    prev_app_id: str | None
    symbol: str
    xbrl_url: str
    broadcast_at: datetime | None


_X = {
    "name": "NameOfThePerson",
    "category": "CategoryOfPerson",
    "security": "TypeOfInstrument",
    "txn": "SecuritiesAcquiredOrDisposedTransactionType",
    "mode": "ModeOfAcquisitionOrDisposal",
    "qty": "SecuritiesAcquiredOrDisposedNumberOfSecurity",
    "value": "SecuritiesAcquiredOrDisposedValueOfSecurity",
    "before_no": "SecuritiesHeldPriorToAcquisitionOrDisposalNumberOfSecurity",
    "before_pct": "SecuritiesHeldPriorToAcquisitionOrDisposalPercentageOfShareholding",
    "after_no": "SecuritiesHeldPostAcquistionOrDisposalNumberOfSecurity",  # NSE's spelling
    "after_pct": "SecuritiesHeldPostAcquistionOrDisposalPercentageOfShareholding",
    "intimated": "DateOfIntimationToCompany",
}


def _pct(raw) -> float | None:  # noqa: ANN001
    """The XBRL states holdings as a fraction (0.2975); the table holds percent."""
    v = _num(raw)
    return round(v * 100, 4) if v is not None else None


def parse_insider_xbrl(xml_text: str, filing: InsiderFiling) -> list[InsiderTrade]:
    """One InsiderTrade per person disclosed in the filing (contexts Disclosure1..n)."""
    import xml.etree.ElementTree as ET

    root = ET.fromstring(xml_text)
    by_ctx: dict[str, dict[str, str]] = {}
    for el in root.iter():
        ctx = el.attrib.get("contextRef")
        if not ctx or not ctx.startswith("Disclosure"):
            continue
        by_ctx.setdefault(ctx, {})[el.tag.rsplit("}", 1)[-1]] = (el.text or "").strip()
    out: list[InsiderTrade] = []
    for ctx, f in by_ctx.items():
        name = f.get(_X["name"], "")
        intim = None
        try:
            intim = date.fromisoformat(f.get(_X["intimated"], "")[:10])
        except ValueError:
            pass
        if intim is None and filing.broadcast_at is not None:
            intim = filing.broadcast_at.date()
        if not name or intim is None:
            continue
        out.append(
            InsiderTrade(
                disclosure_id=f"g{filing.app_id}-{ctx.removeprefix('Disclosure')}"[:32],
                symbol=filing.symbol,
                acquirer_name=name[:256],
                person_category=f.get(_X["category"]) or None,
                transaction_type=f.get(_X["txn"]) or None,
                acq_mode=f.get(_X["mode"]) or None,
                security_type=f.get(_X["security"]) or None,
                security_quantity=_num(f.get(_X["qty"])),
                security_value=_num(f.get(_X["value"])),
                before_shares_no=_num(f.get(_X["before_no"])),
                before_shares_pct=_pct(f.get(_X["before_pct"])),
                after_shares_no=_num(f.get(_X["after_no"])),
                after_shares_pct=_pct(f.get(_X["after_pct"])),
                intimation_date=intim,
                filed_at=filing.broadcast_at,
                xbrl_url=filing.xbrl_url,
            )
        )
    return out
