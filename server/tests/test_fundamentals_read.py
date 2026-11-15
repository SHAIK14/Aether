"""Plain-language fundamentals checks. No DB."""

from datetime import date
from types import SimpleNamespace as R

from app.application.services.fundamentals_read import read_fundamentals


def q(end, sales, pat, op):
    return R(period_end=end, sales_cr=sales, pat_cr=pat, operating_profit_cr=op)


def y(debt, equity, cfo, pat):
    return R(period_end=date(2026, 3, 31), total_debt_cr=debt, equity_cr=equity, cfo_cr=cfo, pat_cr=pat)


QUARTERS = [
    q(date(2025, 6, 30), 100, 10, 15),
    q(date(2025, 9, 30), 105, 11, 16),
    q(date(2025, 12, 31), 110, 12, 17),
    q(date(2026, 3, 31), 115, 13, 18),
    q(date(2026, 6, 30), 115, 12, 18),   # +15% yoy
    q(date(2026, 9, 30), 140, 20, 26),   # +33% yoy, margin 18.6% vs 15.2%
]


def _status(out, key):
    return next(c["status"] for c in out["checks"] if c["key"] == key)


def test_strong_company_reads_strong_with_numbers_in_the_text():
    out = read_fundamentals(QUARTERS, [y(50, 500, 60, 55)])
    assert out["verdict"] == "Strong"
    assert _status(out, "sales") == "good" and _status(out, "accel") == "good"
    assert _status(out, "margin") == "good" and _status(out, "debt") == "good" and _status(out, "cash") == "good"
    assert "33%" in next(c["detail"] for c in out["checks"] if c["key"] == "sales")


def test_weak_company_reads_weak():
    weak = QUARTERS[:-1] + [q(date(2026, 9, 30), 90, 5, 9)]
    out = read_fundamentals(weak, [y(900, 500, -20, 40)])
    assert out["verdict"] == "Weak"
    assert _status(out, "sales") == "bad" and _status(out, "debt") == "bad" and _status(out, "cash") == "bad"


def test_missing_data_is_unknown_never_a_pass():
    out = read_fundamentals(QUARTERS[-1:], [])
    assert out["verdict"] == "Not enough data"
    assert all(c["status"] == "unknown" for c in out["checks"])


def test_turnaround_and_lender_cases():
    turn = QUARTERS[:-1] + [q(date(2026, 9, 30), 140, 8, 20)]
    turn[1] = q(date(2025, 9, 30), 105, -4, 2)
    assert _status(read_fundamentals(turn, []), "profit") == "good"
    assert _status(read_fundamentals(QUARTERS, [y(5000, 500, 60, 55)], is_lender=True), "debt") == "unknown"
