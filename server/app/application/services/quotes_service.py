"""Latest price per symbol for watchlists: the newest end-of-day row, replaced by the
live price when the live gateway has one."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timezone

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

MAX_SYMBOLS = 500

_SQL = text(
    """
    SELECT s.symbol, d.trading_date, d.close, d.prev_close, d.change_pct, d.volume
    FROM symbols s
    JOIN LATERAL (
        SELECT dp.trading_date, dp.close, dp.prev_close, dp.change_pct, dp.volume
        FROM daily_prices dp
        WHERE dp.symbol_id = s.id
        ORDER BY dp.trading_date DESC
        LIMIT 1
    ) d ON true
    WHERE s.symbol = ANY(:symbols)
    """
)


@dataclass(frozen=True)
class Quote:
    symbol: str
    last: float
    change: float
    change_pct: float
    volume: int | None
    time: int  # UTC seconds
    live: bool = False


class QuotesService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def quotes(self, symbols: list[str], include_live: bool = False) -> list[Quote]:
        wanted = sorted({s.strip().upper() for s in symbols if s.strip()})[:MAX_SYMBOLS]
        if not wanted:
            return []
        rows = (await self._session.execute(_SQL, {"symbols": wanted})).all()
        out: dict[str, Quote] = {}
        for sym, td, close, prev_close, change_pct, volume in rows:
            last = float(close)
            prev = float(prev_close) if prev_close else None
            change = last - prev if prev else 0.0
            pct = float(change_pct) if change_pct is not None else ((change / prev) * 100 if prev else 0.0)
            ts = int(datetime.combine(td, time(0, 0), tzinfo=timezone.utc).timestamp())
            out[sym] = Quote(sym, last, change, pct, int(volume) if volume is not None else None, ts)

        if not include_live:
            return [out[s] for s in wanted if s in out]

        # Live prices win when the hub is streaming. Admin only: the feed is licensed for personal use.
        from app.application.services.live_hub import live_hub

        for sym, tick in live_hub.latest_many(wanted).items():
            prev = tick.prev_close or (out[sym].last - out[sym].change if sym in out else None)
            change = tick.ltp - prev if prev else 0.0
            out[sym] = Quote(
                sym,
                tick.ltp,
                change,
                (change / prev) * 100 if prev else 0.0,
                tick.volume,
                tick.time,
                live=True,
            )
        return [out[s] for s in wanted if s in out]
