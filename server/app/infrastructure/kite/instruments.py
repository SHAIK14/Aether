"""Public Kite instruments dump — no auth required.

Docs: https://kite.trade/docs/connect/v3/market-quotes/#instrument-list
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass

import httpx

NSE_INSTRUMENTS_URL = "https://api.kite.trade/instruments/NSE"


@dataclass(frozen=True, slots=True)
class KiteInstrument:
    instrument_token: int
    tradingsymbol: str
    name: str
    instrument_type: str
    segment: str
    exchange: str


class KiteInstrumentsClient:
    def __init__(self, *, timeout: float = 60.0) -> None:
        self._timeout = timeout

    async def fetch_nse_equity_tokens(self) -> dict[str, int]:
        """Return tradingsymbol → instrument_token for NSE EQ segment equities."""
        instruments = await self.fetch_nse_instruments()
        return {
            row.tradingsymbol: row.instrument_token
            for row in instruments
            if row.instrument_type == "EQ" and row.segment == "NSE"
        }

    async def fetch_nse_instruments(self) -> list[KiteInstrument]:
        async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=True) as client:
            response = await client.get(
                NSE_INSTRUMENTS_URL,
                headers={"User-Agent": "aether/1.0"},
            )
            response.raise_for_status()

        reader = csv.DictReader(io.StringIO(response.text))
        rows: list[KiteInstrument] = []
        for raw in reader:
            try:
                token = int(raw["instrument_token"])
            except (KeyError, TypeError, ValueError):
                continue
            rows.append(
                KiteInstrument(
                    instrument_token=token,
                    tradingsymbol=(raw.get("tradingsymbol") or "").strip().upper(),
                    name=(raw.get("name") or "").strip(),
                    instrument_type=(raw.get("instrument_type") or "").strip(),
                    segment=(raw.get("segment") or "").strip(),
                    exchange=(raw.get("exchange") or "").strip(),
                )
            )
        return rows
