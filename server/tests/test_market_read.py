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


def test_guidance_change():
    from datetime import date

    from app.api.v1.market_routes import guidance_change

    old = {"metric": "revenue_growth", "low": 12, "high": 12, "period": "FY27", "said_on": date(2026, 8, 1)}
    d = date(2026, 11, 1)
    assert guidance_change([old, {**old, "low": 15, "high": 15, "said_on": d}], d) == "Raised"
    assert guidance_change([old, {**old, "low": 10, "high": 10, "said_on": d}], d) == "Cut"
    assert guidance_change([old, {**old, "said_on": d}], d) == "Held"
    assert guidance_change([{**old, "said_on": d}], d) is None


def test_xbrl_period_days():
    from app.infrastructure.nse.xbrl import parse_financial_xbrl

    xml = """<xbrl xmlns="http://www.xbrl.org/2003/instance" xmlns:in="x">
      <context id="OneD"><period><startDate>2026-04-01</startDate><endDate>2026-09-30</endDate></period></context>
      <in:RevenueFromOperations contextRef="OneD">904335400000</in:RevenueFromOperations></xbrl>"""
    assert parse_financial_xbrl(xml).period_days == 183
