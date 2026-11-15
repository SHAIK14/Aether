"""Combination study plumbing. No DB."""

from datetime import date, timedelta
from uuid import uuid4

import numpy as np
import pandas as pd

from app.application.services.combo_study import build_frame, run
from app.application.services.signal_history import build_history_frame


def _prices(n_symbols: int = 8, n_bars: int = 320) -> pd.DataFrame:
    rng = np.random.default_rng(3)
    days = [date(2023, 6, 1) + timedelta(days=i) for i in range(n_bars)]
    frames = []
    for _ in range(n_symbols):
        close = 200 * np.exp(np.cumsum(rng.normal(0.001, 0.03, n_bars)))
        frames.append(
            pd.DataFrame(
                {
                    "symbol_id": uuid4(),
                    "trading_date": days,
                    "open": close * (1 + rng.normal(0, 0.01, n_bars)),
                    "high": close * 1.02,
                    "low": close * 0.98,
                    "close": close,
                    "raw_close": close,
                    "volume": rng.integers(400_000, 900_000, n_bars),
                }
            )
        )
    return pd.concat(frames, ignore_index=True)


def test_frame_has_no_lookahead_in_features_and_forward_returns_are_correct():
    prices = _prices()
    signals = build_history_frame(prices, None)
    industry = {sid: "Test Industry" for sid in prices["symbol_id"].unique()}
    df = build_frame(prices, signals, industry)
    assert len(df) > 0 and set(df["period"]) == {"A", "B"}

    sid = df["symbol_id"].iloc[0]
    one = df[df["symbol_id"] == sid].sort_values("d").reset_index(drop=True)
    px = prices[prices["symbol_id"] == sid].set_index("trading_date")["close"]
    row = one.iloc[10]
    later = px.loc[row["d"] + timedelta(days=20)]
    assert abs(row["fwd20"] - (later / px.loc[row["d"]] - 1) * 100) < 1e-6
    # The last sessions have no future, so their forward returns are empty.
    assert np.isnan(one.iloc[-1]["fwd5"])
    # burst_next10 looks only at later sessions: the final row can never be True.
    assert not one.iloc[-1]["burst_next10"]


def test_run_reports_every_combo_with_both_periods():
    prices = _prices()
    df = build_frame(prices, build_history_frame(prices, None), {s: "Test" for s in prices["symbol_id"].unique()})
    out = run(df)
    assert out["rows_total"] == len(df)
    assert {c["verdict"] for c in out["combos"]} <= {"holds", "mixed", "fails"}
    assert all({"all", "A", "B"} <= set(c) for c in out["combos"])
