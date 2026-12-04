"""Live order flow: tick-rule split of volume and per-minute book totals."""

import struct
from datetime import datetime, timedelta, timezone

from app.application.services.order_flow import FlowBook
from app.infrastructure.brokers.angel import parse_quote_packet

IST = timezone(timedelta(hours=5, minutes=30))


def _t(h, m, s=0):
    return int(datetime(2026, 11, 20, h, m, s, tzinfo=IST).timestamp())


def test_tick_rule_splits_volume():
    f = FlowBook()
    f.on_tick("X", 100.0, 1000, _t(9, 15), 5000, 4000)  # first tick: baseline only
    assert f.on_tick("X", 100.5, 1300, _t(9, 15, 20), 5100, 3900) == (300, 0)  # uptick = buy
    assert f.on_tick("X", 100.5, 1400, _t(9, 15, 40), None, None) == (400, 0)  # unchanged keeps side
    assert f.on_tick("X", 100.2, 1650, _t(9, 16, 5), 4800, 4200) == (400, 250)  # downtick = sell
    m = f.minutes("X")
    assert [(r["buy"], r["sell"]) for r in m] == [(400, 0), (0, 250)]
    assert m[0]["bid_qty"] == 5100 and m[1]["ask_qty"] == 4200
    assert m[0]["time"] == _t(9, 15) and m[1]["time"] == _t(9, 16)


def test_new_day_resets_and_out_of_session_is_not_bucketed():
    f = FlowBook()
    f.on_tick("X", 10.0, 10, _t(9, 20), None, None)
    f.on_tick("X", 11.0, 20, _t(9, 21), None, None)
    nxt = int(datetime(2026, 11, 21, 9, 20, tzinfo=IST).timestamp())
    assert f.on_tick("X", 11.0, 5, nxt, None, None) == (0, 0)
    f2 = FlowBook()
    f2.on_tick("Y", 10.0, 10, _t(15, 40), None, None)
    f2.on_tick("Y", 10.5, 30, _t(15, 41), None, None)
    assert f2.minutes("Y") == []


def test_quote_packet_carries_book_totals():
    data = bytearray(123)
    data[0] = 2
    data[2:6] = b"2885"
    struct.pack_into("<qq", data, 35, 1_700_000_000_000, 137_560)
    struct.pack_into("<qqq", data, 51, 25, 137_000, 9_999)
    struct.pack_into("<dd", data, 75, 12_345.0, 6_789.0)
    p = parse_quote_packet(bytes(data))
    assert p["last_qty"] == 25 and p["avg_price"] == 1370.0 and p["volume"] == 9_999
    assert p["bid_qty"] == 12_345.0 and p["ask_qty"] == 6_789.0


def test_footprint_levels_for_watched_symbols():
    f = FlowBook()
    f.on_tick("X", 100.0, 1000, _t(9, 15), None, None, detail=True)
    f.on_tick("X", 100.05, 1200, _t(9, 15, 10), None, None, detail=True)  # 200 bought at 100.05
    f.on_tick("X", 100.0, 1350, _t(9, 15, 20), None, None, detail=True)  # 150 sold at 100.00
    f.on_tick("X", 100.0, 1400, _t(9, 15, 30), None, None, detail=True)  # 50 more sold (same side)
    m = f.minutes("X")[0]
    assert m["levels"] == [[100.0, 0.0, 200.0], [100.05, 200.0, 0.0]]
    g = FlowBook()
    g.on_tick("Y", 10.0, 10, _t(9, 15), None, None)
    g.on_tick("Y", 10.5, 30, _t(9, 15, 5), None, None)
    assert "levels" not in g.minutes("Y")[0]
