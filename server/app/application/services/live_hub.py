"""Live prices for the private chart workspace.

One broker connection shared by every open workspace tab. Ticks are not stored:
the hub keeps the latest price per symbol in memory and forwards ticks to the
connected browsers that asked for them. Admin only (exchange data is licensed for
personal use).
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import asdict, dataclass, field, replace
from datetime import datetime

from app.application.services.order_flow import FlowBook
from app.core.config import settings
from app.infrastructure.brokers.base import Candle, LiveBroker, LiveTick

log = logging.getLogger(__name__)

IDLE_STOP_S = 10 * 60
ALERT_CHECK_S = 10
QUEUE_SIZE = 5000


@dataclass(eq=False)
class LiveClient:
    symbols: set[str] = field(default_factory=set)
    queue: asyncio.Queue[LiveTick] = field(default_factory=lambda: asyncio.Queue(QUEUE_SIZE))


class LiveHub:
    def __init__(self) -> None:
        self._broker: LiveBroker | None = None
        self._latest: dict[str, LiveTick] = {}
        self._depth: dict[str, dict] = {}
        self.flow = FlowBook()
        self._clients: set[LiveClient] = set()
        self._universe = False
        self._lock = asyncio.Lock()
        self._idle_since: float | None = None
        self._reaper: asyncio.Task | None = None
        self._alerts: asyncio.Task | None = None
        self.error: str | None = None
        self.started_at: float | None = None

    # ---- lifecycle ------------------------------------------------------------

    @property
    def configured(self) -> bool:
        return settings.angel_configured

    @property
    def running(self) -> bool:
        return self._broker is not None

    async def _ensure_started(self) -> LiveBroker:
        if self._broker:
            return self._broker
        from app.infrastructure.brokers.angel import AngelBroker

        broker = AngelBroker()
        try:
            await broker.start(self._on_tick)
        except Exception as e:
            self.error = str(e)
            await broker.stop()
            raise
        self._broker = broker
        self.error = None
        self.started_at = time.time()
        if not self._reaper:
            self._reaper = asyncio.create_task(self._reap())
        if not self._alerts:
            self._alerts = asyncio.create_task(self._check_alerts())
        log.info("live hub: started")
        return broker

    async def stop(self) -> None:
        async with self._lock:
            if self._broker:
                await self._broker.stop()
            self._broker = None
            self._universe = False
            self.started_at = None
            if self._reaper:
                self._reaper.cancel()
                self._reaper = None
            if self._alerts:
                self._alerts.cancel()
                self._alerts = None

    async def _reap(self) -> None:
        """Stop the broker after a quiet spell with no one watching."""
        while True:
            await asyncio.sleep(60)
            if self._clients or self._universe:
                self._idle_since = None
                continue
            self._idle_since = self._idle_since or time.time()
            if time.time() - self._idle_since > IDLE_STOP_S:
                log.info("live hub: idle, stopping")
                self._reaper = None
                await self.stop()
                return

    async def _check_alerts(self) -> None:
        """Price alerts on live ticks. Symbols with alerts are streamed even when no tab watches them."""
        from app.application.services.alert_service import Price, active_alert_symbols, run_alerts
        from app.core.database import SessionLocal

        watched: set[str] = set()
        refreshed = 0.0
        while True:
            await asyncio.sleep(ALERT_CHECK_S)
            try:
                async with SessionLocal() as session:
                    if time.time() - refreshed > 60:
                        watched = await active_alert_symbols(session)
                        refreshed = time.time()
                        if watched and self._broker:
                            await self._broker.subscribe(sorted(watched))
                    prices = {
                        s: Price(t.ltp, (t.ltp - t.prev_close) / t.prev_close * 100 if t.prev_close else 0.0, t.time)
                        for s, t in self.latest_many(sorted(watched)).items()
                    }
                    if prices and await run_alerts(session, prices):
                        refreshed = 0.0  # re-read: fired alerts are now inactive
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - alerts must not stop the feed
                log.exception("live hub: alert check failed")

    # ---- clients ----------------------------------------------------------------

    async def add_client(self, symbols: list[str]) -> tuple[LiveClient, list[str]]:
        client = LiveClient()
        self._clients.add(client)
        live = await self.set_symbols(client, symbols)
        return client, live

    async def set_symbols(self, client: LiveClient, symbols: list[str]) -> list[str]:
        wanted = {s.strip().upper() for s in symbols if s.strip()}
        async with self._lock:
            broker = await self._ensure_started()
            client.symbols = wanted
            live = await broker.subscribe(sorted(wanted))
        for sym in live:  # send the latest known price straight away
            tick = self._latest.get(sym)
            if tick:
                self._offer(client, tick)
        return live

    async def remove_client(self, client: LiveClient) -> None:
        self._clients.discard(client)

    async def subscribe_universe(self, symbols: list[str]) -> int:
        async with self._lock:
            broker = await self._ensure_started()
            self._universe = True
            return len(await broker.subscribe(symbols))

    # ---- data -------------------------------------------------------------------

    def _on_tick(self, tick: LiveTick) -> None:
        if tick.bids is not None or tick.asks is not None:
            self._depth[tick.symbol] = {
                "bids": [list(x) for x in tick.bids or ()],
                "asks": [list(x) for x in tick.asks or ()],
                "upper_circuit": tick.upper_circuit,
                "lower_circuit": tick.lower_circuit,
                "time": tick.time,
            }
            tick = replace(tick, bids=None, asks=None, upper_circuit=None, lower_circuit=None)
        # Price-level detail (footprint) only for symbols a browser is watching.
        watched = any(tick.symbol in c.symbols for c in self._clients)
        buy, sell = self.flow.on_tick(tick.symbol, tick.ltp, tick.volume, tick.time, tick.bid_qty, tick.ask_qty, detail=watched)
        tick = replace(tick, buy_vol=buy, sell_vol=sell)
        self._latest[tick.symbol] = tick
        for c in self._clients:
            if tick.symbol in c.symbols:
                self._offer(c, tick)

    @staticmethod
    def _offer(client: LiveClient, tick: LiveTick) -> None:
        try:
            client.queue.put_nowait(tick)
        except asyncio.QueueFull:
            pass  # slow browser: it gets the next tick

    def latest_many(self, symbols: list[str]) -> dict[str, LiveTick]:
        if not self._latest:
            return {}
        return {s: self._latest[s] for s in symbols if s in self._latest}

    async def depth(self, symbol: str) -> dict:
        """Five best bids and asks (admin). Asking starts the depth stream for the symbol."""
        sym = symbol.strip().upper()
        async with self._lock:
            broker = await self._ensure_started()
            await broker.subscribe([sym])
            setter = getattr(broker, "set_depth", None)
            streaming = bool(setter) and sym in await setter([sym])
        tick = self._latest.get(sym)
        return {
            "symbol": sym,
            "streaming": streaming,
            "ltp": tick.ltp if tick else None,
            "bid_qty": tick.bid_qty if tick else None,
            "ask_qty": tick.ask_qty if tick else None,
            **(self._depth.get(sym) or {"bids": [], "asks": [], "time": None}),
        }

    def latest_all(self) -> dict[str, LiveTick]:
        return dict(self._latest)

    async def candles(self, symbol: str, interval: str, start: datetime, end: datetime) -> list[Candle]:
        async with self._lock:
            broker = await self._ensure_started()
        return await broker.candles(symbol, interval, start, end)

    def status(self) -> dict:
        return {
            "configured": self.configured,
            "running": self.running,
            "universe": self._universe,
            "clients": len(self._clients),
            "symbols_with_prices": len(self._latest),
            "started_at": self.started_at,
            "error": self.error,
        }


_DEPTH_FIELDS = ("bids", "asks", "upper_circuit", "lower_circuit")


def tick_dict(t: LiveTick) -> dict:
    d = asdict(t)
    for k in _DEPTH_FIELDS:  # depth goes through /live/depth, not every tick
        d.pop(k, None)
    return d


live_hub = LiveHub()
