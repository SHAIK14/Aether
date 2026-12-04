"""Option chain maths and Angel One depth packets."""

from __future__ import annotations

import struct
from datetime import date

import numpy as np

from app.application.services.options.chain import ChainRow, add_greeks, summarize
from app.application.services.options.greeks import bs_price, implied_vol
from app.infrastructure.brokers.angel import parse_quote_packet


def test_iv_round_trip_and_intrinsic():
    t = np.array([30 / 365, 10 / 365])
    for vol in (0.12, 0.35, 0.9):
        p = bs_price([100, 2500], [105, 2400], t, vol, np.array([True, False]))
        iv = implied_vol(p, [100, 2500], [105, 2400], t, np.array([True, False]))
        assert np.allclose(iv, vol, atol=1e-4)
    # a price under intrinsic value has no IV
    assert np.isnan(implied_vol(1.0, 100, 90, 0.1, True))


def _chain(day: date, spot: float, vol: float) -> list[ChainRow]:
    rows = []
    expiry = date(day.year, day.month, 28)
    for k in range(80, 125, 5):
        for opt in ("CE", "PE"):
            t = (expiry - day).days / 365
            px = float(bs_price(spot, k, t, vol, opt == "CE"))
            oi = 9000 if (opt == "CE" and k == 110) or (opt == "PE" and k == 90) else 1000
            rows.append(ChainRow(day, "TEST", expiry, float(k), opt, round(px, 2), round(px, 2), oi, 0, 10, spot, 100))
    return rows


def test_summary_atm_iv_walls():
    rows = _chain(date(2026, 11, 2), 101.0, 0.3)
    add_greeks(rows)
    s = summarize(rows)[0]
    assert abs(s["atm_iv"] - 0.3) < 0.01
    assert s["atm_strike"] == 100.0
    assert s["call_wall"] == 110.0 and s["put_wall"] == 90.0
    assert s["pcr"] is not None and s["max_pain"] is not None


def test_angel_snap_quote_depth():
    buf = bytearray(379)
    buf[0] = 3
    buf[2:7] = b"12345"
    struct.pack_into("<qq", buf, 35, 1_700_000_000_000, 10_050)
    struct.pack_into("<qqq", buf, 51, 10, 10_040, 5000)
    struct.pack_into("<dd", buf, 75, 1200.0, 900.0)
    struct.pack_into("<qqqq", buf, 91, 10_000, 10_100, 9_900, 9_950)
    for k in range(5):
        struct.pack_into("<HqqH", buf, 147 + 20 * k, 0, 100 + k, 10_045 - 5 * k, 3)
    for k in range(5):
        struct.pack_into("<HqqH", buf, 147 + 20 * (5 + k), 1, 200 + k, 10_055 + 5 * k, 2)
    struct.pack_into("<qq", buf, 347, 11_000, 9_000)
    p = parse_quote_packet(bytes(buf))
    assert p["ltp"] == 100.5
    assert p["bids"][0] == (100.45, 100, 3) and len(p["bids"]) == 5
    assert p["asks"][0] == (100.55, 200, 2) and len(p["asks"]) == 5
    assert p["upper_circuit"] == 110.0 and p["lower_circuit"] == 90.0
