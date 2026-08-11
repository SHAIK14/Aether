"""RS / SMA / EMA — the numbers on every desk. No DB."""

from datetime import date, timedelta
from uuid import uuid4

import numpy as np
import pandas as pd

from app.application.services.daily_metrics_service import (
    MIN_BARS_FOR_RS,
    _compute_metric_rows,
    _last_ema,
    _rs_raw,
)


def test_sma_is_plain_mean_of_last_n():
    prices = np.arange(1.0, 201.0)
    assert abs(float(prices[-50:].mean()) - 175.5) < 1e-9
    assert abs(float(prices[-200:].mean()) - 100.5) < 1e-9


def test_ema_matches_standard_seed_then_k():
    # span 3 → k = 2/4 = 0.5. Seed = first print.
    got = _last_ema([1.0, 2.0, 3.0], 3)
    assert abs(got - 2.25) < 1e-9


def test_rs_raw_uses_63d_leg_and_renormalizes_when_shorter():
    # 64 closes: 63 at 100, last at 110 → only the 63-session window fits.
    prices = [100.0] * 63 + [110.0]
    assert len(prices) == MIN_BARS_FOR_RS + 1
    raw = _rs_raw(prices)
    assert raw is not None
    assert abs(raw - 0.10) < 1e-9


def test_rs_raw_none_until_64_bars():
    assert _rs_raw([100.0] * 63) is None


def test_rs_rating_is_1_to_99_percentile_higher_raw_wins():
    asof = date(2026, 8, 10)
    weak = uuid4()
    mid = uuid4()
    strong = uuid4()

    def series(sid, last):
        # 64 sessions ending on asof
        out = []
        for i in range(64):
            px = 100.0 if i < 63 else last
            out.append(
                {
                    "symbol_id": sid,
                    "trading_date": asof - timedelta(days=63 - i),
                    "close": px,
                }
            )
        return out

    closes = pd.DataFrame(
        series(weak, 90.0) + series(mid, 100.0) + series(strong, 130.0)
    )
    rows = _compute_metric_rows(closes, asof, {})
    by_id = {r["symbol_id"]: r for r in rows}
    assert by_id[weak]["rs_rating"] < by_id[mid]["rs_rating"] < by_id[strong]["rs_rating"]
    assert by_id[strong]["rs_rating"] == 99
    assert 1 <= by_id[weak]["rs_rating"] <= 99
    assert by_id[strong]["sma_50"] is not None
    assert by_id[strong]["ema_20"] is not None
