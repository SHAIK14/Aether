"""NSE bulk/block CSVs + FII/DII cash tape (same warm cookies as filings)."""

from __future__ import annotations

import csv
import io
import logging
import os
import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

WARM = (
    "https://www.nseindia.com",
    "https://www.nseindia.com/report-detail/display-bulk-and-block-deals",
    "https://www.nseindia.com/reports/fii-dii",
)
BULK_CSV = "https://nsearchives.nseindia.com/content/equities/bulk.csv"
BLOCK_CSV = "https://nsearchives.nseindia.com/content/equities/block.csv"
DEALS_API = "https://www.nseindia.com/api/snapshot-capital-market-largedeal?index=bulk_deals"
FII_API = "https://www.nseindia.com/api/fiidiiTradeReact"

_DATE_FMTS = ("%d-%b-%Y", "%d-%B-%Y", "%d-%m-%Y")


@dataclass(frozen=True, slots=True)
class NseDealRow:
    trade_date: date
    kind: str  # bulk | block
    symbol: str
    client_name: str
    side: str  # buy | sell
    qty: int
    price: Decimal


@dataclass(frozen=True, slots=True)
class NseFiiDay:
    trade_date: date
    fii_buy_cr: Decimal | None
    fii_sell_cr: Decimal | None
    fii_net_cr: Decimal | None
    dii_buy_cr: Decimal | None
    dii_sell_cr: Decimal | None
    dii_net_cr: Decimal | None


class NseReportsError(RuntimeError):
    pass


def load_hft_needles(path: Path | None = None) -> tuple[str, ...]:
    # See taxonomy.py's _default_csv_path for why Docker needs AETHER_CONFIG_DIR.
    config_dir = os.environ.get("AETHER_CONFIG_DIR")
    default = (
        Path(config_dir) / "hft_dealers.txt"
        if config_dir
        else Path(__file__).resolve().parents[4] / "config" / "hft_dealers.txt"
    )
    p = path or default
    if not p.is_file():
        return ()
    out: list[str] = []
    for line in p.read_text(encoding="utf-8").splitlines():
        s = line.split("#", 1)[0].strip()
        if s:
            out.append(s.upper())
    return tuple(out)


def is_hft(client_name: str, needles: tuple[str, ...]) -> bool:
    blob = client_name.upper()
    return any(n in blob for n in needles)


def parse_deal_date(raw: str | None) -> date | None:
    if not raw:
        return None
    text = raw.strip()
    for fmt in _DATE_FMTS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _dec(raw: object) -> Decimal | None:
    if raw is None:
        return None
    s = str(raw).replace(",", "").strip()
    if not s or s == "-":
        return None
    try:
        return Decimal(s)
    except InvalidOperation:
        return None


def _int(raw: object) -> int | None:
    if raw is None:
        return None
    s = re.sub(r"[^\d]", "", str(raw))
    if not s:
        return None
    return int(s)


class NseReportsClient:
    def __init__(self, *, timeout: float = 40.0) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": DEFAULT_UA,
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.nseindia.com/report-detail/display-bulk-and-block-deals",
        }

    def _session(self) -> httpx.Client:
        client = httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout)
        for url in WARM:
            try:
                client.get(url)
            except httpx.HTTPError as exc:
                logger.debug("NSE reports warm %s: %s", url, exc)
        return client

    def latest_deals(self) -> list[NseDealRow]:
        client = self._session()
        try:
            rows = self._deals_from_csv(client, BULK_CSV, "bulk")
            rows.extend(self._deals_from_csv(client, BLOCK_CSV, "block"))
            if rows:
                return rows
            return self._deals_from_api(client)
        finally:
            client.close()

    def latest_fii(self) -> NseFiiDay | None:
        client = self._session()
        try:
            resp = client.get(FII_API, headers={**self._headers, "Accept": "application/json"})
            if resp.status_code in {401, 403}:
                client.get("https://www.nseindia.com")
                resp = client.get(FII_API)
            if resp.status_code != 200:
                raise NseReportsError(f"FII HTTP {resp.status_code}")
            try:
                raw = resp.json()
            except Exception as exc:  # noqa: BLE001
                raise NseReportsError(f"FII not JSON: {exc}") from exc
        finally:
            client.close()
        if not isinstance(raw, list):
            raise NseReportsError("FII unexpected shape")
        by_cat: dict[str, dict] = {}
        asof: date | None = None
        for row in raw:
            cat = str(row.get("category") or "").upper()
            d = parse_deal_date(row.get("date"))
            if d:
                asof = d
            if "DII" in cat:
                by_cat["dii"] = row
            elif "FII" in cat or "FPI" in cat:
                by_cat["fii"] = row
        if asof is None:
            return None
        fii, dii = by_cat.get("fii") or {}, by_cat.get("dii") or {}
        return NseFiiDay(
            trade_date=asof,
            fii_buy_cr=_dec(fii.get("buyValue")),
            fii_sell_cr=_dec(fii.get("sellValue")),
            fii_net_cr=_dec(fii.get("netValue")),
            dii_buy_cr=_dec(dii.get("buyValue")),
            dii_sell_cr=_dec(dii.get("sellValue")),
            dii_net_cr=_dec(dii.get("netValue")),
        )

    def _deals_from_csv(self, client: httpx.Client, url: str, kind: str) -> list[NseDealRow]:
        resp = client.get(url)
        if resp.status_code != 200 or b"<html" in resp.content[:80].lower():
            logger.info("deals CSV miss %s HTTP %s", kind, resp.status_code)
            return []
        text = resp.text
        reader = csv.DictReader(io.StringIO(text))
        out: list[NseDealRow] = []
        for raw in reader:
            row = {re.sub(r"\s+", " ", (k or "").strip()).lower(): v for k, v in raw.items()}
            parsed = _csv_deal(row, kind)
            if parsed:
                out.append(parsed)
        return out

    def _deals_from_api(self, client: httpx.Client) -> list[NseDealRow]:
        resp = client.get(DEALS_API, headers={**self._headers, "Accept": "application/json"})
        if resp.status_code != 200:
            raise NseReportsError(f"deals API HTTP {resp.status_code}")
        data = resp.json()
        out: list[NseDealRow] = []
        for kind, key in (("bulk", "BULK_DEALS_DATA"), ("block", "BLOCK_DEALS_DATA")):
            for raw in data.get(key) or []:
                parsed = _api_deal(raw, kind)
                if parsed:
                    out.append(parsed)
        return out


def _csv_deal(row: dict[str, str], kind: str) -> NseDealRow | None:
    d = parse_deal_date(row.get("date"))
    symbol = (row.get("symbol") or "").strip().upper()
    client = (row.get("client name") or "").strip()
    side = (row.get("buy/sell") or "").strip().lower()
    qty = _int(row.get("quantity traded"))
    price = _dec(row.get("trade price / wghht. avg. price") or row.get("trade price / wght. avg. price"))
    if price is None:
        for k, v in row.items():
            if "price" in k:
                price = _dec(v)
                break
    if not d or not symbol or not client or side not in {"buy", "sell"} or not qty or price is None:
        return None
    return NseDealRow(
        trade_date=d,
        kind=kind,
        symbol=symbol,
        client_name=client[:256],
        side=side,
        qty=qty,
        price=price.quantize(Decimal("0.0001")),
    )


def _api_deal(raw: dict, kind: str) -> NseDealRow | None:
    d = parse_deal_date(raw.get("date"))
    symbol = (raw.get("symbol") or "").strip().upper()
    client = (raw.get("clientName") or "").strip()
    side = (raw.get("buySell") or "").strip().lower()
    qty = _int(raw.get("qty"))
    price = _dec(raw.get("watp"))
    if not d or not symbol or not client or side not in {"buy", "sell"} or not qty or price is None:
        return None
    return NseDealRow(
        trade_date=d,
        kind=kind,
        symbol=symbol,
        client_name=client[:256],
        side=side,
        qty=qty,
        price=price.quantize(Decimal("0.0001")),
    )
