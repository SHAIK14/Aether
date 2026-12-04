"""Live order flow from quote ticks (memory only, today's session).

NSE's feed doesn't say who started a trade, so volume is split by the tick rule:
volume that traded on a price rise counts as buying, on a fall as selling, and on an
unchanged price it keeps the side of the last move. Alongside, the order book's total
waiting bid and ask quantity is kept per minute (book imbalance).

Per symbol: one flat float array for the 375 session minutes (09:15–15:30 IST), so
the whole market (~2,600 symbols) fits in ~30 MB.
"""

from __future__ import annotations

from array import array
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
SESSION_START_MIN = 9 * 60 + 15
SESSION_MINUTES = 375
FIELDS = 4  # buy, sell, bid_qty, ask_qty


def session_minute(utc_s: int) -> tuple[int, int]:
    """(IST date ordinal, minute index from 09:15) of a UTC timestamp; index may be outside 0..374."""
    t = datetime.fromtimestamp(utc_s, IST)
    return t.toordinal(), t.hour * 60 + t.minute - SESSION_START_MIN


@dataclass
class _Sym:
    day: int
    last_ltp: float | None = None
    last_vol: int | None = None
    side: int = 0  # +1 buy, -1 sell
    buy: float = 0.0
    sell: float = 0.0
    minutes: array = field(default_factory=lambda: array("d", [0.0]) * (SESSION_MINUTES * FIELDS))
    # Footprint: minute → price → [buy, sell]. Only for symbols someone is watching.
    levels: dict[int, dict[float, list[float]]] = field(default_factory=dict)


class FlowBook:
    def __init__(self) -> None:
        self._s: dict[str, _Sym] = {}

    def on_tick(
        self,
        symbol: str,
        ltp: float,
        volume: int | None,
        utc_s: int,
        bid_qty: float | None,
        ask_qty: float | None,
        detail: bool = False,
    ) -> tuple[float, float]:
        """Record one tick; returns today's (buy, sell) volume so far."""
        day, minute = session_minute(utc_s)
        s = self._s.get(symbol)
        if s is None or s.day != day:
            s = self._s[symbol] = _Sym(day)
        if volume is not None and s.last_vol is not None and volume > s.last_vol:
            dv = volume - s.last_vol
            if s.last_ltp is not None and ltp > s.last_ltp:
                s.side = 1
            elif s.last_ltp is not None and ltp < s.last_ltp:
                s.side = -1
            if s.side > 0:
                s.buy += dv
            elif s.side < 0:
                s.sell += dv
            else:  # no move seen yet today: split evenly rather than guess
                s.buy += dv / 2
                s.sell += dv / 2
            if detail and 0 <= minute < SESSION_MINUTES:
                cell = s.levels.setdefault(minute, {}).setdefault(round(ltp, 2), [0.0, 0.0])
                if s.side > 0:
                    cell[0] += dv
                elif s.side < 0:
                    cell[1] += dv
                else:
                    cell[0] += dv / 2
                    cell[1] += dv / 2
            if 0 <= minute < SESSION_MINUTES:
                i = minute * FIELDS
                if s.side > 0:
                    s.minutes[i] += dv
                elif s.side < 0:
                    s.minutes[i + 1] += dv
                else:
                    s.minutes[i] += dv / 2
                    s.minutes[i + 1] += dv / 2
        if 0 <= minute < SESSION_MINUTES and bid_qty is not None and ask_qty is not None:
            i = minute * FIELDS
            s.minutes[i + 2] = bid_qty
            s.minutes[i + 3] = ask_qty
        if volume is not None:
            s.last_vol = volume if s.last_vol is None else max(s.last_vol, volume)
        s.last_ltp = ltp
        return s.buy, s.sell

    def minutes(self, symbol: str) -> list[dict]:
        """Today's minutes that saw trades: {time (UTC s of the minute), buy, sell, bid_qty, ask_qty}."""
        s = self._s.get(symbol)
        if not s:
            return []
        start = datetime.fromordinal(s.day).replace(tzinfo=IST) + timedelta(minutes=SESSION_START_MIN)
        base = int(start.timestamp())
        out = []
        for m in range(SESSION_MINUTES):
            i = m * FIELDS
            b, se, bq, aq = s.minutes[i : i + FIELDS]
            if b or se or bq or aq:
                row = {"time": base + m * 60, "buy": b, "sell": se, "bid_qty": bq or None, "ask_qty": aq or None}
                lv = s.levels.get(m)
                if lv:
                    row["levels"] = [[p, v[0], v[1]] for p, v in sorted(lv.items())]
                out.append(row)
        return out
