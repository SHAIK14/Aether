"""The broker plug on the server side. A new broker is one new module implementing this."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Awaitable, Callable, Protocol


@dataclass(frozen=True)
class LiveTick:
    symbol: str
    ltp: float
    open: float | None
    high: float | None
    low: float | None
    prev_close: float | None
    volume: int | None
    time: int  # UTC seconds of the exchange timestamp
    # Order book and trade detail (quote mode). None when the broker doesn't send it.
    last_qty: int | None = None
    avg_price: float | None = None
    bid_qty: float | None = None  # total quantity waiting to buy
    ask_qty: float | None = None  # total quantity waiting to sell
    # Filled in by the live hub: today's volume split by the tick rule.
    buy_vol: float | None = None
    sell_vol: float | None = None
    # Five best bids and asks, [(price, qty, orders), ...] best first (snap-quote mode).
    # Kept by the hub for the depth panel; not forwarded with every tick.
    bids: tuple | None = None
    asks: tuple | None = None
    upper_circuit: float | None = None
    lower_circuit: float | None = None


@dataclass(frozen=True)
class Candle:
    time: int  # UTC seconds of the bar open
    open: float
    high: float
    low: float
    close: float
    volume: int


# The engine's interval names that brokers serve directly; others are rolled up in the browser.
INTERVALS = ("1m", "3m", "5m", "10m", "15m", "30m", "1h", "1D")

TickHandler = Callable[[LiveTick], None]


class LiveBroker(Protocol):
    name: str
    max_symbols: int

    async def start(self, on_tick: TickHandler) -> None: ...

    async def subscribe(self, symbols: list[str]) -> list[str]:
        """Start streaming these symbols. Returns the ones the broker knows."""
        ...

    async def unsubscribe(self, symbols: list[str]) -> None: ...

    async def candles(self, symbol: str, interval: str, start: datetime, end: datetime) -> list[Candle]: ...

    async def stop(self) -> None: ...


BrokerFactory = Callable[[], Awaitable[LiveBroker]]
