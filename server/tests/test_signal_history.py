"""The vectorised history builder must agree with the nightly per-day maths."""

from datetime import date, timedelta
from uuid import uuid4

import numpy as np
import pandas as pd

from app.application.services.daily_metrics_service import _compute_metric_rows
from app.application.services.signal_history import FLAGS, build_history_frame


def _prices(n_symbols: int = 12, n_bars: int = 300) -> pd.DataFrame:
    rng = np.random.default_rng(7)
    days = [date(2025, 1, 1) + timedelta(days=i) for i in range(n_bars)]
    frames = []
    for _ in range(n_symbols):
        close = 100 * np.exp(np.cumsum(rng.normal(0.001, 0.03, n_bars)))
        frames.append(
            pd.DataFrame(
                {
                    "symbol_id": uuid4(),
                    "trading_date": days,
                    "close": close,
                    "high": close * (1 + rng.uniform(0, 0.02, n_bars)),
                    "low": close * (1 - rng.uniform(0, 0.02, n_bars)),
                    "open": close,
                    "volume": rng.integers(150_000, 900_000, n_bars),
                }
            )
        )
    return pd.concat(frames, ignore_index=True)


def test_history_matches_nightly_metrics_on_the_last_day():
    prices = _prices()
    asof = prices["trading_date"].max()
    bench = {d: 1000.0 + i for i, d in enumerate(sorted(prices["trading_date"].unique()))}

    live = {r["symbol_id"]: r for r in _compute_metric_rows(prices, asof, {}, bench)}
    hist = build_history_frame(prices, bench)
    last = hist[hist["d"] == asof].set_index("symbol_id")

    assert len(last) == len(live) == 12
    for sid, m in live.items():
        h = last.loc[sid]
        assert int(h["rs"]) == m["rs_rating"]
        assert int(h["rs_1m"]) == m["rs_1m"]
        assert int(h["rs_chg_1m"]) == m["rs_chg_1m"]
        assert int(h["bursts_3m"]) == m["bursts_3m"]
        assert abs(h["ext_atr_x10"] - float(m["ext_atr"]) * 10) <= 1
        flags = int(h["flags"])
        assert bool(flags & FLAGS["above50"]) == (float(m["close"]) > float(m["sma_50"]))
        assert bool(flags & FLAGS["sma150_rising"]) == bool(m["sma150_rising"])
        assert bool(flags & FLAGS["pocket_pivot"]) == bool(m["pocket_pivot"])
        assert bool(flags & FLAGS["bb_squeeze"]) == bool(m["bb_squeeze"])
        assert bool(flags & FLAGS["rs_line_high"]) == bool(m["rs_line_high"])
        assert bool(flags & FLAGS["rs_line_leads"]) == bool(m["rs_line_leads"])


def test_history_starts_only_once_rs_exists():
    hist = build_history_frame(_prices(n_symbols=3, n_bars=120), None)
    # RS needs 64 bars, so the first 63 sessions produce no rows.
    assert hist.groupby("symbol_id").size().eq(120 - 63).all()
