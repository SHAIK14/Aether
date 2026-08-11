"""Kite Connect historical candles — requires API key + access token."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

import httpx

KITE_API_ROOT = "https://api.kite.trade"


@dataclass(frozen=True, slots=True)
class DailyCandle:
    trading_date: date
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int


class KiteHistoricalClient:
    def __init__(
        self,
        api_key: str,
        access_token: str,
        *,
        timeout: float = 30.0,
    ) -> None:
        if not api_key or not access_token:
            raise ValueError("KITE_API_KEY and KITE_ACCESS_TOKEN are required for historical OHLC")
        self._api_key = api_key
        self._access_token = access_token
        self._timeout = timeout

    async def get_daily_candles(
        self,
        instrument_token: int,
        from_date: date,
        to_date: date,
    ) -> list[DailyCandle]:
        params = {
            "from": f"{from_date.isoformat()} 00:00:00",
            "to": f"{to_date.isoformat()} 23:59:59",
        }
        url = f"{KITE_API_ROOT}/instruments/historical/{instrument_token}/day"
        async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=True) as client:
            response = await client.get(
                url,
                params=params,
                headers={
                    "X-Kite-Version": "3",
                    "Authorization": f"token {self._api_key}:{self._access_token}",
                },
            )
            response.raise_for_status()
            payload = response.json()

        if payload.get("status") != "success":
            raise RuntimeError(f"Kite historical error: {payload}")

        candles: list[DailyCandle] = []
        for row in payload.get("data", {}).get("candles", []):
            # [timestamp, open, high, low, close, volume]
            ts = datetime.fromisoformat(str(row[0]).replace("Z", "+00:00"))
            candles.append(
                DailyCandle(
                    trading_date=ts.date(),
                    open=Decimal(str(row[1])),
                    high=Decimal(str(row[2])),
                    low=Decimal(str(row[3])),
                    close=Decimal(str(row[4])),
                    volume=int(row[5]),
                )
            )
        return candles
