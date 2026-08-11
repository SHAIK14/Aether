"""NSE official index EOD + constituent lists (archives, same warm as UDiFF)."""

from __future__ import annotations

import csv
import io
import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

import httpx

logger = logging.getLogger(__name__)

CLOSE_URL = "https://nsearchives.nseindia.com/content/indices/ind_close_all_{ddmmyyyy}.csv"
LIST_URLS = (
    "https://nsearchives.nseindia.com/content/indices/{file}",
    "https://www.niftyindices.com/IndexConstituent/{file}",
)
NSE_WARM = (
    "https://www.nseindia.com/all-reports",
    "https://www.nseindia.com",
)
DEFAULT_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

# Official lists we can actually download. Key = slug(Index Name) from close_all.
MEMBER_FILES: dict[str, str] = {
    "NIFTY50": "ind_nifty50list.csv",
    "NIFTYNEXT50": "ind_niftynext50list.csv",
    "NIFTY100": "ind_nifty100list.csv",
    "NIFTY200": "ind_nifty200list.csv",
    "NIFTY500": "ind_nifty500list.csv",
    "NIFTYMIDCAP50": "ind_niftymidcap50list.csv",
    "NIFTYMIDCAP100": "ind_niftymidcap100list.csv",
    "NIFTYMIDCAP150": "ind_niftymidcap150list.csv",
    "NIFTYSMALLCAP50": "ind_niftysmallcap50list.csv",
    "NIFTYSMALLCAP100": "ind_niftysmallcap100list.csv",
    "NIFTYSMALLCAP250": "ind_niftysmallcap250list.csv",
    "NIFTYMIDSMALLCAP400": "ind_niftymidsmallcap400list.csv",
    "NIFTYTOTALMARKET": "ind_niftytotalmarket_list.csv",
    "NIFTYMICROCAP250": "ind_niftymicrocap250_list.csv",
    "NIFTYLARGEMIDCAP250": "ind_niftylargemidcap250list.csv",
    "NIFTYBANK": "ind_niftybanklist.csv",
    "NIFTYFINANCIALSERVICES": "ind_niftyfinancelist.csv",
    "NIFTYIT": "ind_niftyitlist.csv",
    "NIFTYAUTO": "ind_niftyautolist.csv",
    "NIFTYPHARMA": "ind_niftypharmalist.csv",
    "NIFTYFMCG": "ind_niftyfmcglist.csv",
    "NIFTYMETAL": "ind_niftymetallist.csv",
    "NIFTYREALTY": "ind_niftyrealtylist.csv",
    "NIFTYENERGY": "ind_niftyenergylist.csv",
    "NIFTYMEDIA": "ind_niftymedialist.csv",
    "NIFTYPSUBANK": "ind_niftypsubanklist.csv",
    "NIFTYHEALTHCAREINDEX": "ind_niftyhealthcarelist.csv",
    "NIFTYCONSUMERDURABLES": "ind_niftyconsumerdurableslist.csv",
    "NIFTYOILGAS": "ind_niftyoilgaslist.csv",
    "NIFTYMIDCAPSELECT": "ind_niftymidcapselect_list.csv",
    "NIFTYPRIVATEBANK": "ind_nifty_privatebanklist.csv",
    "NIFTYCOMMODITIES": "ind_niftycommoditieslist.csv",
    "NIFTYINDIACONSUMPTION": "ind_niftyconsumptionlist.csv",
    "NIFTYCOREHOUSING": "ind_niftycorehousing_list.csv",
    "NIFTYCPSE": "ind_niftycpselist.csv",
    "NIFTYFINANCIALSERVICESEXBANK": "ind_niftyfinancialservicesexbank_list.csv",
    "NIFTYINDIADEFENCE": "ind_niftyindiadefence_list.csv",
    "NIFTYINDIADIGITAL": "ind_niftyindiadigital_list.csv",
    "NIFTYINDIAMANUFACTURING": "ind_niftyindiamanufacturing_list.csv",
    "NIFTYINDIATOURISM": "ind_niftyindiatourism_list.csv",
    "NIFTYMIDCAP150MOMENTUM50": "ind_niftymidcap150momentum50_list.csv",
    "NIFTYMIDCAP150QUALITY50": "ind_niftymidcap150quality50list.csv",
    "NIFTYMIDSMALLHEALTHCARE": "ind_niftymidsmallhealthcare_list.csv",
    "NIFTYMIDSMALLINDIACONSUMPTION": "ind_niftymidsmallindiaconsumption_list.csv",
    "NIFTYMIDSMALLITTELECOM": "ind_niftymidsmallitandtelecom_list.csv",
    "NIFTYMNC": "ind_niftymnclist.csv",
    "NIFTYMOBILITY": "ind_niftymobility_list.csv",
    "NIFTYPSE": "ind_niftypselist.csv",
    "NIFTYSMALLCAP250QUALITY50": "ind_niftysmallcap250quality50_list.csv",
    "NIFTY200ALPHA30": "ind_nifty200alpha30_list.csv",
    "NIFTYRURAL": "ind_niftyrural_list.csv",
    "NIFTYCAPITALMARKETS": "ind_niftycapitalmarkets_list.csv",
    "NIFTYNBFC": "ind_niftynbfc_list.csv",
    "NIFTYINSURANCE": "ind_niftyinsurance_list.csv",
    "NIFTYPOWER": "ind_niftypower_list.csv",
    "NIFTYCEMENT": "ind_niftycement_list.csv",
    "NIFTYCHEMICALS": "ind_niftychemicals_list.csv",
    "NIFTYCONSTRUCTION": "ind_niftyconstruction_list.csv",
    "NIFTYHOSPITALS": "ind_niftyhospitals_list.csv",
    "NIFTYIPO": "ind_niftyipo_list.csv",
    "NIFTYNEXT100": "ind_niftynext100_list.csv",
    "NIFTYSMALLCAP500": "ind_niftysmallcap500_list.csv",
    "NIFTYRETAIL": "ind_niftyretail_list.csv",
    "NIFTYTELECOMMUNICATIONS": "ind_niftytelecommunications_list.csv",
    "NIFTYCAPITALGOODS": "ind_niftycapitalgoods_list.csv",
    "NIFTYCONSUMERSERVICES": "ind_niftyconsumerservices_list.csv",
    "NIFTYINDIARAILWAYSPSU": "ind_niftyindiarailwayspsu_list.csv",
    "NIFTYINDIAINTERNET": "ind_niftyindiainternet_list.csv",
    "NIFTY500MULTICAP502525": "ind_nifty500multicap502525_list.csv",
    "NIFTYINDIANEWAGECONSUMPTION": "ind_niftyindianewageconsumption_list.csv",
    "NIFTYCONGLOMERATE50": "ind_niftyconglomerate50_list.csv",
    "NIFTYCOMMERCIALTRANSPORTSERVICES": "ind_niftycommercialtransportservices_list.csv",
    "NIFTYHOUSINGFINANCE": "ind_niftyhousingfinance_list.csv",
    "NIFTYREITSREALTY": "ind_niftyreitsrealty_list.csv",
    "NIFTYSUGARETHANOL": "ind_niftysugarethanol_list.csv",
    "NIFTY500HEALTHCARE": "ind_nifty500healthcare_list.csv",
}

BROAD_CODES = frozenset(
    {
        "NIFTY50",
        "NIFTYNEXT50",
        "NIFTY100",
        "NIFTY200",
        "NIFTY500",
        "NIFTYMIDCAP50",
        "NIFTYMIDCAP100",
        "NIFTYMIDCAP150",
        "NIFTYSMALLCAP50",
        "NIFTYSMALLCAP100",
        "NIFTYSMALLCAP250",
        "NIFTYSMALLCAP500",
        "NIFTYMIDSMALLCAP400",
        "NIFTYTOTALMARKET",
        "NIFTYMICROCAP250",
        "NIFTYLARGEMIDCAP250",
        "NIFTY500MULTICAP502525",
        "NIFTYNEXT100",
        "NIFTYMIDCAPSELECT",
    }
)

SECTORAL_HINTS = (
    r"\bbank\b",
    r"\bauto\b",
    r"pharma",
    r"fmcg",
    r"\bmetal\b",
    r"realty",
    r"\bit\b",
    r"\bmedia\b",
    r"\benergy\b",
    r"healthcare",
    r"\boil\b",
    r"financial",
    r"consumer durable",
    r"chemical",
    r"cement",
    r"construction",
    r"hospital",
    r"insurance",
    r"\bpower\b",
    r"\bnbfc\b",
    r"telecom",
    r"capital good",
    r"capital market",
    r"\bretail\b",
    r"\bpsu\b",
    r"infra",
)


@dataclass(frozen=True, slots=True)
class IndexCloseRow:
    code: str
    name: str
    kind: str
    trading_date: date
    open: Decimal | None
    high: Decimal | None
    low: Decimal | None
    close: Decimal | None
    change_pct: Decimal | None
    volume: int | None
    turnover_cr: Decimal | None
    pe: Decimal | None
    pb: Decimal | None


@dataclass(frozen=True, slots=True)
class IndexMemberRow:
    code: str
    symbol: str
    name: str
    industry: str | None
    isin: str | None


class NseIndexError(RuntimeError):
    pass


def slug(name: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", name.upper())


def classify(name: str) -> str:
    n = name.lower()
    code = slug(name)
    if "vix" in n:
        return "vol"
    if any(x in n for x in ("g-sec", "gsec", "bharat bond", "1d rate")):
        return "rates"
    if any(x in n for x in ("inverse", "leverage", "usd", "dividend points", "futures")):
        return "other"
    if code in BROAD_CODES:
        return "broad"
    if any(re.search(h, n) for h in SECTORAL_HINTS):
        return "sectoral"
    return "thematic"


def _dec(raw: str | None) -> Decimal | None:
    if raw is None:
        return None
    s = raw.strip()
    if not s or s in {"-", "—", "NA", "N/A"}:
        return None
    try:
        return Decimal(s)
    except InvalidOperation:
        return None


def _int(raw: str | None) -> int | None:
    d = _dec(raw)
    return int(d) if d is not None else None


def _parse_dmy(raw: str) -> date | None:
    raw = (raw or "").strip()
    for fmt in ("%d-%m-%Y", "%d-%b-%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    return None


class NseIndexClient:
    def __init__(self, *, timeout: float = 45.0, user_agent: str = DEFAULT_UA) -> None:
        self._headers = {
            "User-Agent": user_agent,
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.nseindia.com/all-reports",
        }
        self._client = httpx.Client(headers=self._headers, follow_redirects=True, timeout=timeout)
        self._warm_nse = False
        self._warm_idx = False

    def fetch_close(self, trading_date: date) -> list[IndexCloseRow] | None:
        if trading_date.weekday() >= 5:
            return None
        text = self._get(CLOSE_URL.format(ddmmyyyy=trading_date.strftime("%d%m%Y")), host="nse")
        if text is None:
            return None
        return parse_close_csv(text, trading_date)

    def fetch_close_range(self, from_date: date, to_date: date) -> list[IndexCloseRow]:
        out: list[IndexCloseRow] = []
        day = from_date
        while day <= to_date:
            rows = self.fetch_close(day)
            if rows:
                out.extend(rows)
            day += timedelta(days=1)
        return out

    def fetch_members(self, code: str) -> list[IndexMemberRow]:
        file = MEMBER_FILES.get(code)
        if not file:
            return []
        for tmpl in LIST_URLS:
            host = "idx" if "niftyindices.com" in tmpl else "nse"
            text = self._get(tmpl.format(file=file), host=host)
            if text:
                return parse_member_csv(text, code)
        return []

    def _get(self, url: str, *, host: str) -> str | None:
        self._ensure_warm(host)
        try:
            resp = self._client.get(url)
        except httpx.HTTPError as exc:
            raise NseIndexError(f"NSE index download failed: {exc}") from exc
        if resp.status_code == 403:
            if host == "nse":
                self._warm_nse = False
            else:
                self._warm_idx = False
            self._ensure_warm(host)
            resp = self._client.get(url)
        if resp.status_code in (403, 404):
            return None
        if resp.status_code != 200:
            raise NseIndexError(f"NSE index HTTP {resp.status_code} ({url})")
        body = resp.content
        if len(body) < 80 or b"<html" in body[:400].lower():
            return None
        return resp.text

    def _ensure_warm(self, host: str) -> None:
        if host == "idx":
            if self._warm_idx:
                return
            try:
                self._client.get("https://www.niftyindices.com/")
            except httpx.HTTPError as exc:
                logger.debug("niftyindices warm failed: %s", exc)
            self._warm_idx = True
            return
        if self._warm_nse:
            return
        for url in NSE_WARM:
            try:
                self._client.get(url)
            except httpx.HTTPError as exc:
                logger.debug("NSE index warm %s failed: %s", url, exc)
        self._warm_nse = True


def parse_close_csv(text: str, expected: date) -> list[IndexCloseRow]:
    rows: list[IndexCloseRow] = []
    reader = csv.DictReader(io.StringIO(text))
    for raw in reader:
        name = (raw.get("Index Name") or "").strip()
        if not name:
            continue
        d = _parse_dmy(raw.get("Index Date") or "") or expected
        close = _dec(raw.get("Closing Index Value"))
        if close is None:
            continue
        rows.append(
            IndexCloseRow(
                code=slug(name),
                name=name,
                kind=classify(name),
                trading_date=d,
                open=_dec(raw.get("Open Index Value")),
                high=_dec(raw.get("High Index Value")),
                low=_dec(raw.get("Low Index Value")),
                close=close,
                change_pct=_dec(raw.get("Change(%)")),
                volume=_int(raw.get("Volume")),
                turnover_cr=_dec(raw.get("Turnover (Rs. Cr.)")),
                pe=_dec(raw.get("P/E")),
                pb=_dec(raw.get("P/B")),
            )
        )
    return rows


def parse_member_csv(text: str, code: str) -> list[IndexMemberRow]:
    out: list[IndexMemberRow] = []
    reader = csv.DictReader(io.StringIO(text))
    for raw in reader:
        symbol = (raw.get("Symbol") or "").strip().upper()
        if not symbol:
            continue
        out.append(
            IndexMemberRow(
                code=code,
                symbol=symbol,
                name=(raw.get("Company Name") or symbol).strip(),
                industry=(raw.get("Industry") or None),
                isin=(raw.get("ISIN Code") or None),
            )
        )
    return out
