"""Fuel / early-leader maths. No DB."""

from app.application.services.fuel import (
    count_bursts,
    down_capture,
    fuel_read,
    is_burst,
    rs_line_state,
)


def test_burst_needs_4pct_rising_volume_and_liquidity():
    assert is_burst(100, 104, 200_000, 300_000)
    assert not is_burst(100, 103.9, 200_000, 300_000)  # under 4%
    assert not is_burst(100, 105, 300_000, 200_000)  # volume fell
    assert not is_burst(100, 105, 50_000, 90_000)  # under 100k shares
    assert not is_burst(10, 10.5, 100_000, 150_000)  # under Rs 1 Cr traded
    assert not is_burst(100, 140, 200_000, 300_000)  # discontinuity, not a burst


def test_count_bursts_reports_sessions_since_latest():
    closes = [100.0] * 10 + [105.0, 105.0, 110.5, 110.5]
    vols = [200_000] * 10 + [400_000, 200_000, 500_000, 100_000]
    assert count_bursts(closes, vols) == (2, 1)
    assert count_bursts([100.0] * 30, [200_000] * 30) == (0, None)


def test_down_capture_below_one_when_stock_falls_less():
    bench = [-1.0] * 10 + [1.0] * 10
    stock = [-0.4] * 10 + [2.0] * 10
    assert abs(down_capture(stock, bench) - 0.4) < 1e-9
    assert down_capture(stock[:5], bench[:5]) is None  # too few down-days


def test_rs_line_leads_when_ratio_peaks_before_price():
    n = 150
    # Stock dipped from 120 to 100 and recovered to 110; index fell harder.
    stock = [120.0] + [100.0] * (n - 2) + [110.0]
    index = [100.0] * (n - 1) + [80.0]
    assert rs_line_state(stock, index) == (True, True)
    # Price itself at the high: RS line high, but not "leading".
    assert rs_line_state([100.0] * (n - 1) + [130.0], [100.0] * n) == (True, False)
    assert rs_line_state(stock[:50], index[:50]) == (None, None)


def test_fuel_read_states():
    base = dict(sma_200=80.0, bursts_3m=1, days_since_burst=3, run_pct=20.0)
    assert fuel_read(close=100, sma_50=95, ext_atr=1.5, **base).state == "fresh"
    assert fuel_read(close=100, sma_50=95, ext_atr=5.0, **base).state == "running"
    assert fuel_read(close=100, sma_50=95, ext_atr=8.0, **base).state == "extended"
    assert fuel_read(close=100, sma_50=95, ext_atr=1.0, vcp_ready=True, **base).state == "coiled"
    assert fuel_read(close=70, sma_50=95, ext_atr=-3.0, **base).state == "broken"
    assert fuel_read(close=90, sma_50=95, ext_atr=-1.0, **base).state == "base"
    quiet = dict(sma_200=80.0, bursts_3m=0, days_since_burst=None, run_pct=10.0)
    assert fuel_read(close=100, sma_50=95, ext_atr=1.0, **quiet).state == "resting"
    assert fuel_read(close=None, sma_50=95, ext_atr=1.0, **quiet) is None
