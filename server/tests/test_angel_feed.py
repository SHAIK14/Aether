"""Angel One stream packet decoding and TOTP, no network needed."""

import struct

from app.infrastructure.brokers.angel import parse_quote_packet
from app.infrastructure.brokers.totp import totp


def _packet(mode: int, token: str, ltp_paise: int, ohlc=(0, 0, 0, 0), volume=0) -> bytes:
    buf = bytearray(123)
    buf[0] = mode
    buf[1] = 1  # NSE cash
    buf[2 : 2 + len(token)] = token.encode()
    struct.pack_into("<qqq", buf, 27, 7, 1_795_046_400_000, ltp_paise)
    struct.pack_into("<q", buf, 67, volume)
    struct.pack_into("<qqqq", buf, 91, *ohlc)
    return bytes(buf)


def test_quote_packet_prices_are_rupees():
    p = parse_quote_packet(_packet(2, "2885", 137_560, (136_000, 138_000, 135_500, 136_300), volume=1_234_567))
    assert p["token"] == "2885"
    assert p["ltp"] == 1375.60
    assert (p["open"], p["high"], p["low"], p["prev_close"]) == (1360.0, 1380.0, 1355.0, 1363.0)
    assert p["volume"] == 1_234_567
    assert p["time_ms"] == 1_795_046_400_000


def test_ltp_packet_has_no_ohlc():
    p = parse_quote_packet(_packet(1, "11536", 234_270)[:51])
    assert p["ltp"] == 2342.70
    assert "open" not in p


def test_short_packet_is_ignored():
    assert parse_quote_packet(b"\x01\x01abc") is None


def test_totp_matches_rfc6238_vector():
    # RFC 6238 appendix B, SHA-1 key "12345678901234567890", T = 59 s → 94287082 (8 digits).
    assert totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", at=59) == "287082"
    assert totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", at=1111111109) == "081804"
