"""NSE sec_bhavdata_full — includes DELIV_QTY / DELIV_PER."""

from __future__ import annotations

import csv
import io
import logging
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

URL = "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_{ddmmyyyy}.csv"
WARM = ("https://www.nseindia.com", "https://www.nseindia.com/all-reports")


@dataclass(frozen=True, slots=True)
class DeliveryRow:
    trading_date: date
    symbol: str
    series: str
    delivery_qty: int
    delivery_pct: Decimal


class NseDeliveryError(RuntimeError):
    pass


class NseDeliveryClient:
    def __init__(self, *, timeout: float = 45.0) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": DEFAULT_UA,
            "Accept": "*/*",
            "Referer": "https://www.nseindia.com/all-reports",
        }

    def fetch_day(self, trading_date: date) -> list[DeliveryRow] | None:
        if trading_date.weekday() >= 5:
            return None
        url = URL.format(ddmmyyyy=trading_date.strftime("%d%m%Y"))
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as c:
            for w in WARM:
                try:
                    c.get(w)
                except httpx.HTTPError:
                    pass
            resp = c.get(url)
            if resp.status_code == 404:
                return None
            if resp.status_code != 200 or b"<html" in resp.content[:80].lower():
                raise NseDeliveryError(f"delivery HTTP {resp.status_code} for {trading_date}")
            return _parse(resp.text, trading_date)


def _parse(text: str, expected: date) -> list[DeliveryRow]:
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        return []
    # headers have spaces: "SYMBOL", " SERIES", …
    out: list[DeliveryRow] = []
    for raw in reader:
        row = {(k or "").strip().upper(): (v or "").strip() for k, v in raw.items()}
        series = row.get("SERIES", "").upper()
        if series not in {"EQ", "BE", "BZ"}:
            continue
        symbol = row.get("SYMBOL", "").upper()
        if not symbol:
            continue
        d = _date(row.get("DATE1"))
        if d is None:
            d = expected
        qty_raw = row.get("DELIV_QTY", "").replace(",", "")
        pct_raw = row.get("DELIV_PER", "").replace(",", "")
        if not qty_raw or qty_raw == "-" or not pct_raw or pct_raw == "-":
            continue
        try:
            qty = int(Decimal(qty_raw))
            pct = Decimal(pct_raw)
        except (InvalidOperation, ValueError):
            continue
        out.append(
            DeliveryRow(
                trading_date=d,
                symbol=symbol,
                series=series,
                delivery_qty=qty,
                delivery_pct=pct.quantize(Decimal("0.0001")),
            )
        )
    return out


def _date(raw: str | None) -> date | None:
    if not raw:
        return None
    for fmt in ("%d-%b-%Y", "%d-%B-%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(raw.strip(), fmt).date()
        except ValueError:
            continue
    return None
