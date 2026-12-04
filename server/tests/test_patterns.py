"""Base detection: synthetic price paths with a known pattern."""

from datetime import date, timedelta

from app.application.services.insight.fno import classify
from app.application.services.insight.patterns import Day, find_bases, stop_for


def _days(closes, vol=100_000, spike_at=None):
    out = []
    d0 = date(2024, 1, 1)
    for i, c in enumerate(closes):
        v = vol * (3 if spike_at is not None and i == spike_at else 1)
        out.append(Day(d0 + timedelta(days=i), c, c * 1.005, c * 0.995, c, v))
    return out


def _advance(start, end, n):
    return [start + (end - start) * i / (n - 1) for i in range(n)]


def test_flat_base_then_breakout():
    up = _advance(100, 150, 60)  # +50% advance
    base = [150 - (i % 7) * 1.2 for i in range(35)]  # ≤ ~6% deep, 7 weeks
    out = _advance(150.5, 165, 15)
    days = _days(up + base + out, spike_at=len(up) + len(base) + 1)
    bases = find_bases(days)
    b = bases[-1]
    assert b.kind == "flat"
    assert b.breakout is not None and days[b.breakout].close > b.pivot
    assert b.depth_pct <= 15


def test_cup_with_handle_pivot_is_handle_high():
    up = _advance(100, 160, 60)
    left = _advance(160, 120, 20)  # 25% deep
    bottom = [120] * 10
    right = _advance(120, 156, 20)  # back near the high
    handle = _advance(156, 148, 8)  # shallow handle in the upper half
    days = _days(up + left + bottom + right + handle + [149, 150, 152, 158, 162])
    b = find_bases(days)[-1]
    assert b.kind == "cup_handle", b.kind
    assert abs(b.pivot - 156 * 1.005) < 0.6
    assert b.breakout is not None
    assert stop_for(b, days) >= b.pivot * 0.92


def test_no_base_without_prior_advance():
    flat = [100 + (i % 5) for i in range(200)]
    assert find_bases(_days(flat)) == []


def test_forming_base_has_no_breakout():
    up = _advance(100, 140, 60)
    base = [140 - (i % 9) * 1.5 for i in range(40)]
    b = find_bases(_days(up + base))[-1]
    assert b.breakout is None and b.status == "forming"


def test_fno_classification():
    assert classify(1.2, 500)[0] == "Long buildup"
    assert classify(-1.2, 500)[0] == "Short buildup"
    assert classify(1.2, -500)[0] == "Short covering"
    assert classify(-1.2, -500)[0] == "Long unwinding"
    assert classify(0, 10) is None
