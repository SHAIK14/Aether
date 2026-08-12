"""NSE live equity list (EQUITY_L.csv) — mainboard universe, for new-listing/delisting sync."""

from __future__ import annotations

import csv
import io
import logging
from dataclasses import dataclass

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

URL = "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"
WARM = ("https://www.nseindia.com", "https://www.nseindia.com/market-data/securities-available-for-trading")


@dataclass(frozen=True, slots=True)
class NseListedSymbol:
    symbol: str
    name: str
    series: str
    isin: str | None


class NseUniverseError(RuntimeError):
    pass


class NseUniverseClient:
    def __init__(self, *, timeout: float = 45.0) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": DEFAULT_UA,
            "Accept": "*/*",
            "Referer": WARM[1],
        }

    def fetch(self) -> list[NseListedSymbol]:
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as c:
            for w in WARM:
                try:
                    c.get(w)
                except httpx.HTTPError:
                    pass
            resp = c.get(URL)
            if resp.status_code != 200:
                raise NseUniverseError(f"EQUITY_L.csv HTTP {resp.status_code}")
            return _parse(resp.text)


def _parse(text: str) -> list[NseListedSymbol]:
    reader = csv.DictReader(io.StringIO(text))
    out: list[NseListedSymbol] = []
    for row in reader:
        row = {(k or "").strip(): (v or "").strip() for k, v in row.items()}
        sym = row.get("SYMBOL")
        if not sym:
            continue
        out.append(
            NseListedSymbol(
                symbol=sym.upper(),
                name=row.get("NAME OF COMPANY") or sym,
                series=row.get("SERIES") or "EQ",
                isin=row.get("ISIN NUMBER") or row.get("ISIN") or None,
            )
        )
    return out
