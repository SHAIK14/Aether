"""Angel One SmartAPI adapter: login with PIN + TOTP, intraday candles, and the
SmartStream live feed (binary, little-endian; layout from Angel One's own SDK,
smartapi-python/SmartApi/smartWebSocketV2.py).

Free plan limits used here: 3 stream connections × 1,000 tokens, candle API about
3 requests/second. Prices on the stream arrive in paise.
"""

from __future__ import annotations

import asyncio
import json
import logging
import struct
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidHandshake, InvalidMessage

from app.core.config import settings
from app.infrastructure.brokers.base import Candle, LiveTick, TickHandler
from app.infrastructure.brokers.totp import totp

log = logging.getLogger(__name__)

API = "https://apiconnect.angelone.in"
STREAM = "wss://smartapisocket.angelone.in/smart-stream"
SCRIP_MASTER = "https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json"
CACHE = Path("/tmp/aether-angel-scrips.json")
IST = ZoneInfo("Asia/Kolkata")

TOKENS_PER_CONNECTION = 1000
MAX_CONNECTIONS = 3
NSE_CM = 1  # exchange type on the stream
MODE_QUOTE = 2  # LTP + day OHLC + volume
MODE_SNAP = 3  # quote + five best bids/asks + circuits
MAX_DEPTH_TOKENS = 50
HEARTBEAT_S = 10
# Angel refuses connections opened at the same instant; open them this far apart.
CONNECT_STAGGER_S = 2.0

INTERVAL_NAMES = {
    "1m": "ONE_MINUTE",
    "3m": "THREE_MINUTE",
    "5m": "FIVE_MINUTE",
    "10m": "TEN_MINUTE",
    "15m": "FIFTEEN_MINUTE",
    "30m": "THIRTY_MINUTE",
    "1h": "ONE_HOUR",
    "1D": "ONE_DAY",
}
# Longest span Angel serves per candle request, by interval.
MAX_DAYS = {"1m": 30, "3m": 60, "5m": 100, "10m": 100, "15m": 200, "30m": 200, "1h": 400, "1D": 2000}


class AngelError(RuntimeError):
    pass


def parse_quote_packet(data: bytes) -> dict | None:
    """Decode one LTP/QUOTE packet. Returns None for packets too short to hold a price."""
    if len(data) < 51:
        return None
    mode = data[0]
    token = data[2:27].split(b"\x00", 1)[0].decode("ascii", "ignore")
    exch_ms, ltp = struct.unpack_from("<qq", data, 35)
    out = {"mode": mode, "token": token, "time_ms": exch_ms, "ltp": ltp / 100}
    if mode >= MODE_QUOTE and len(data) >= 123:
        last_qty, avg_price, volume = struct.unpack_from("<qqq", data, 51)
        bid_qty, ask_qty = struct.unpack_from("<dd", data, 75)
        o, h, l, c = struct.unpack_from("<qqqq", data, 91)
        out.update(
            volume=volume,
            open=o / 100,
            high=h / 100,
            low=l / 100,
            prev_close=c / 100,
            last_qty=last_qty,
            avg_price=avg_price / 100,
            bid_qty=bid_qty,
            ask_qty=ask_qty,
        )
    if mode >= MODE_SNAP and len(data) >= 379:
        bids, asks = [], []
        for k in range(10):
            flag, qty, price, orders = struct.unpack_from("<HqqH", data, 147 + 20 * k)
            if price <= 0:
                continue
            (bids if flag == 0 else asks).append((price / 100, qty, orders))
        uc, lc = struct.unpack_from("<qq", data, 347)
        out.update(bids=tuple(bids), asks=tuple(asks), upper_circuit=uc / 100, lower_circuit=lc / 100)
    return out


class AngelBroker:
    name = "angel"
    max_symbols = TOKENS_PER_CONNECTION * MAX_CONNECTIONS

    def __init__(self) -> None:
        if not settings.angel_configured:
            raise AngelError("Angel One keys are not set (ANGEL_API_KEY, ANGEL_CLIENT_ID, ANGEL_PIN, ANGEL_TOTP_SECRET).")
        self._http = httpx.AsyncClient(base_url=API, timeout=20)
        self._jwt: str | None = None
        self._feed: str | None = None
        self._login_day: str | None = None
        self._token_of: dict[str, str] = {}
        self._symbol_of: dict[str, str] = {}
        self._on_tick: TickHandler | None = None
        self._subscribed: list[str] = []  # tokens, in subscription order
        self._tasks: list[asyncio.Task] = []
        self._candle_lock = asyncio.Lock()
        self._last_candle_call = 0.0
        self._depth_tokens: list[str] = []
        self._ws0 = None  # first stream connection: depth subscriptions go here

    # ---- session ----------------------------------------------------------------

    def _headers(self, auth: bool = True) -> dict[str, str]:
        h = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-UserType": "USER",
            "X-SourceID": "WEB",
            "X-ClientLocalIP": "127.0.0.1",
            "X-ClientPublicIP": "127.0.0.1",
            "X-MACAddress": "00:00:00:00:00:00",
            "X-PrivateKey": settings.angel_api_key,
        }
        if auth and self._jwt:
            h["Authorization"] = f"Bearer {self._jwt}"
        return h

    async def _login(self) -> None:
        today = datetime.now(IST).strftime("%Y-%m-%d")
        if self._jwt and self._login_day == today:
            return
        body = {"clientcode": settings.angel_client_id, "password": settings.angel_pin, "totp": totp(settings.angel_totp_secret)}
        r = await self._http.post("/rest/auth/angelbroking/user/v1/loginByPassword", json=body, headers=self._headers(auth=False))
        data = r.json() if r.content else {}
        if r.status_code != 200 or not data.get("status") or not data.get("data"):
            raise AngelError(f"Angel One login failed: {data.get('message') or r.status_code} {data.get('errorcode') or ''}".strip())
        self._jwt = data["data"]["jwtToken"]
        self._feed = data["data"]["feedToken"]
        self._login_day = today
        log.info("angel: logged in")

    async def _load_scrips(self) -> None:
        if self._token_of:
            return
        fresh = CACHE.exists() and time.time() - CACHE.stat().st_mtime < 20 * 3600
        if not fresh:
            async with httpx.AsyncClient(timeout=120) as c:
                r = await c.get(SCRIP_MASTER)
                r.raise_for_status()
                rows = r.json()
            keep = []
            for x in rows:
                sym = x.get("symbol", "")
                if x.get("exch_seg") != "NSE" or not (sym.endswith("-EQ") or sym.endswith("-BE")):
                    continue
                keep.append({"t": x["token"], "s": sym[:-3], "eq": sym.endswith("-EQ")})
            CACHE.write_text(json.dumps(keep))
        # BE first, EQ second: the regular EQ series wins when a name has both.
        for x in sorted(json.loads(CACHE.read_text()), key=lambda x: x.get("eq", True)):
            self._token_of[x["s"]] = x["t"]
            self._symbol_of[x["t"]] = x["s"]
        log.info("angel: %d NSE symbols mapped", len(self._token_of))

    # ---- LiveBroker -------------------------------------------------------------

    async def start(self, on_tick: TickHandler) -> None:
        self._on_tick = on_tick
        await self._login()
        await self._load_scrips()

    async def subscribe(self, symbols: list[str]) -> list[str]:
        await self._load_scrips()
        known = [s for s in symbols if s in self._token_of]
        new_tokens = [self._token_of[s] for s in known if self._token_of[s] not in self._subscribed]
        room = self.max_symbols - len(self._subscribed)
        if new_tokens:
            self._subscribed.extend(new_tokens[:room])
            await self._restart_streams()
        live = set(self._subscribed)
        return [s for s in known if self._token_of[s] in live]

    async def set_depth(self, symbols: list[str]) -> list[str]:
        """Five-level depth (snap-quote mode) for these symbols. Added on the open
        connection without a restart; never unsubscribed mid-session (Angel would drop
        the quote stream too), only replaced on a full restart when the cap is hit."""
        await self._load_scrips()
        tokens = [self._token_of[s] for s in symbols if s in self._token_of]
        new = [t for t in tokens if t not in self._depth_tokens]
        if not new:
            return [s for s in symbols if self._token_of.get(s) in self._depth_tokens]
        if len(self._depth_tokens) + len(new) > MAX_DEPTH_TOKENS:
            self._depth_tokens = tokens[:MAX_DEPTH_TOKENS]
            await self._restart_streams()
        else:
            self._depth_tokens.extend(new)
            ws = self._ws0
            if ws is not None:
                try:
                    await ws.send(self._sub_msg("aetherdepth", MODE_SNAP, new))
                except Exception:  # noqa: BLE001 - the reconnect path re-sends depth
                    log.warning("angel: depth subscribe failed; will retry on reconnect")
        return [s for s in symbols if self._token_of.get(s) in self._depth_tokens]

    @staticmethod
    def _sub_msg(cid: str, mode: int, tokens: list[str]) -> str:
        return json.dumps({"correlationID": cid, "action": 1, "params": {"mode": mode, "tokenList": [{"exchangeType": NSE_CM, "tokens": tokens}]}})

    async def unsubscribe(self, symbols: list[str]) -> None:
        drop = {self._token_of[s] for s in symbols if s in self._token_of}
        if not drop:
            return
        self._subscribed = [t for t in self._subscribed if t not in drop]
        await self._restart_streams()

    async def candles(self, symbol: str, interval: str, start: datetime, end: datetime) -> list[Candle]:
        if interval not in INTERVAL_NAMES:
            raise AngelError(f"Unsupported interval {interval}")
        await self._login()
        await self._load_scrips()
        token = self._token_of.get(symbol)
        if not token:
            raise AngelError(f"{symbol} is not in Angel One's NSE list")
        out: list[Candle] = []
        cursor = start.astimezone(IST)
        stop = end.astimezone(IST)
        span = timedelta(days=MAX_DAYS[interval])
        while cursor < stop:
            chunk_end = min(stop, cursor + span)
            out.extend(await self._candle_chunk(token, interval, cursor, chunk_end))
            cursor = chunk_end
        seen: set[int] = set()
        return [c for c in sorted(out, key=lambda c: c.time) if not (c.time in seen or seen.add(c.time))]

    async def _candle_chunk(self, token: str, interval: str, start: datetime, end: datetime) -> list[Candle]:
        async with self._candle_lock:  # ~3 requests/second
            wait = 0.35 - (time.monotonic() - self._last_candle_call)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_candle_call = time.monotonic()
            body = {
                "exchange": "NSE",
                "symboltoken": token,
                "interval": INTERVAL_NAMES[interval],
                "fromdate": start.strftime("%Y-%m-%d %H:%M"),
                "todate": end.strftime("%Y-%m-%d %H:%M"),
            }
            r = await self._http.post("/rest/secure/angelbroking/historical/v1/getCandleData", json=body, headers=self._headers())
        data = r.json() if r.content else {}
        if r.status_code != 200 or not data.get("status"):
            raise AngelError(f"Angel One candles failed: {data.get('message') or r.status_code}")
        rows = data.get("data") or []
        out = []
        for ts, o, h, l, c, v in rows:
            t = int(datetime.fromisoformat(ts).astimezone(timezone.utc).timestamp())
            out.append(Candle(t, float(o), float(h), float(l), float(c), int(v)))
        return out

    async def stop(self) -> None:
        for t in self._tasks:
            t.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks = []
        await self._http.aclose()

    # ---- streams ------------------------------------------------------------------

    async def _restart_streams(self) -> None:
        for t in self._tasks:
            t.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        chunks = [self._subscribed[i : i + TOKENS_PER_CONNECTION] for i in range(0, len(self._subscribed), TOKENS_PER_CONNECTION)]
        self._tasks = [asyncio.create_task(self._stream(i, chunk)) for i, chunk in enumerate(chunks[:MAX_CONNECTIONS])]

    async def _stream(self, n: int, tokens: list[str]) -> None:
        backoff = 1.0
        await asyncio.sleep(n * CONNECT_STAGGER_S)
        while True:
            try:
                await self._login()
                headers = {
                    "Authorization": f"Bearer {self._jwt}",
                    "x-api-key": settings.angel_api_key,
                    "x-client-code": settings.angel_client_id,
                    "x-feed-token": self._feed or "",
                }
                async with connect(STREAM, additional_headers=headers, ping_interval=None, max_size=2**22) as ws:
                    await ws.send(
                        json.dumps(
                            {
                                "correlationID": f"aether{n}",
                                "action": 1,
                                "params": {"mode": MODE_QUOTE, "tokenList": [{"exchangeType": NSE_CM, "tokens": tokens}]},
                            }
                        )
                    )
                    if n == 0:
                        self._ws0 = ws
                        if self._depth_tokens:
                            await ws.send(self._sub_msg("aetherdepth", MODE_SNAP, self._depth_tokens))
                    log.info("angel: stream %d subscribed %d tokens", n, len(tokens))
                    backoff = 1.0
                    beat = asyncio.create_task(self._heartbeat(ws))
                    try:
                        async for msg in ws:
                            if isinstance(msg, bytes):
                                self._handle(msg)
                    finally:
                        beat.cancel()
                        if n == 0:
                            self._ws0 = None
            except asyncio.CancelledError:
                raise
            except (ConnectionClosed, InvalidHandshake, InvalidMessage, OSError, AngelError) as e:
                log.warning("angel: stream %d dropped (%s); retrying in %.0fs", n, e, backoff)
            except Exception:  # noqa: BLE001 - keep the feed alive; log and retry
                log.exception("angel: stream %d failed", n)
            await asyncio.sleep(backoff)
            backoff = min(60.0, backoff * 2)

    async def _heartbeat(self, ws) -> None:
        while True:
            await asyncio.sleep(HEARTBEAT_S)
            await ws.send("ping")

    def _handle(self, msg: bytes) -> None:
        p = parse_quote_packet(msg)
        if not p or not self._on_tick:
            return
        sym = self._symbol_of.get(p["token"])
        if not sym or p["ltp"] <= 0:
            return
        self._on_tick(
            LiveTick(
                symbol=sym,
                ltp=p["ltp"],
                open=p.get("open") or None,
                high=p.get("high") or None,
                low=p.get("low") or None,
                prev_close=p.get("prev_close") or None,
                volume=p.get("volume"),
                last_qty=p.get("last_qty"),
                avg_price=p.get("avg_price") or None,
                bid_qty=p.get("bid_qty"),
                ask_qty=p.get("ask_qty"),
                bids=p.get("bids"),
                asks=p.get("asks"),
                upper_circuit=p.get("upper_circuit"),
                lower_circuit=p.get("lower_circuit"),
                time=int(p["time_ms"] // 1000) if p["time_ms"] else int(time.time()),
            )
        )
