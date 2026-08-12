"""NSE F&O ban period (MWPL breach) — securities barred from fresh F&O positions."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import date, datetime

import httpx

from app.infrastructure.nse.udiff import DEFAULT_UA

logger = logging.getLogger(__name__)

URL = "https://nsearchives.nseindia.com/content/fo/fo_secban.csv"
WARM = ("https://www.nseindia.com", "https://www.nseindia.com/all-reports-derivatives")

_DATE_RE = re.compile(r"Trade Date\s+(\d{1,2}-[A-Za-z]{3}-\d{4})", re.I)


@dataclass(frozen=True, slots=True)
class FnoBanList:
    trade_date: date | None
    symbols: list[str]


class NseFnoBanError(RuntimeError):
    pass


class NseFnoBanClient:
    def __init__(self, *, timeout: float = 30.0) -> None:
        self._timeout = timeout
        self._headers = {
            "User-Agent": DEFAULT_UA,
            "Accept": "*/*",
            "Referer": WARM[1],
        }

    def fetch(self) -> FnoBanList:
        with httpx.Client(headers=self._headers, follow_redirects=True, timeout=self._timeout) as c:
            for w in WARM:
                try:
                    c.get(w)
                except httpx.HTTPError:
                    pass
            resp = c.get(URL)
            if resp.status_code != 200:
                raise NseFnoBanError(f"fo_secban HTTP {resp.status_code}")
            return _parse(resp.text)


def _parse(text: str) -> FnoBanList:
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    if not lines:
        return FnoBanList(trade_date=None, symbols=[])
    m = _DATE_RE.search(lines[0])
    trade_date = None
    if m:
        try:
            trade_date = datetime.strptime(m.group(1), "%d-%b-%Y").date()
        except ValueError:
            trade_date = None
    symbols: list[str] = []
    for line in lines[1:]:
        parts = line.split(",")
        if len(parts) >= 2:
            sym = parts[1].strip().upper()
            if sym:
                symbols.append(sym)
    return FnoBanList(trade_date=trade_date, symbols=symbols)
