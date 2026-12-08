import numpy as np
import pandas as pd

from app.application.services.market_read_service import classify_stages


def _frame(path: list[float]) -> pd.DataFrame:
    return pd.DataFrame({"X": path}, index=pd.RangeIndex(len(path)))


def test_steady_rise_is_uptrend():
    st = classify_stages(_frame(list(np.linspace(100, 300, 300))))
    assert st["X"].iloc[-1] == 2
    assert st["X"].iloc[:209].isna().all()  # needs 150 + 60 sessions first


def test_steady_fall_is_downtrend():
    st = classify_stages(_frame(list(np.linspace(300, 100, 300))))
    assert st["X"].iloc[-1] == 4


def test_flat_after_rise_is_top_and_flat_after_fall_is_base():
    rise_then_flat = list(np.linspace(100, 300, 200)) + [300.0] * 160
    fall_then_flat = list(np.linspace(300, 100, 200)) + [100.0] * 160
    assert classify_stages(_frame(rise_then_flat))["X"].iloc[-1] == 3
    assert classify_stages(_frame(fall_then_flat))["X"].iloc[-1] == 1
