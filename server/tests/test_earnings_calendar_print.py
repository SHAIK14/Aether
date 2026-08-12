"""Unit tests for earnings calendar print helpers (no DB)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from types import SimpleNamespace

from app.application.services.earnings_calendar_service import (
    _opm,
    _yoy,
    pick_prev_quarter,
    pick_prior_year,
)
from app.application.services.print_quality import print_quality


def _q(end: date, sales=100, op=20, pat=10, eps=2.0, source="nse"):
    return SimpleNamespace(
        period_end=end,
        sales_cr=sales,
        operating_profit_cr=op,
        pat_cr=pat,
        eps_basic=eps,
        source=source,
        fiscal_quarter=None,
    )


def test_yoy_and_opm_delta():
    assert _yoy(Decimal("110"), Decimal("100")) == Decimal("0.1")
    assert _opm(Decimal("100"), Decimal("15")) == Decimal("15")
    now = _opm(Decimal("100"), Decimal("16"))
    then = _opm(Decimal("100"), Decimal("15"))
    assert now is not None and then is not None
    assert now - then == Decimal("1")


def test_print_quality_excellent_and_weak():
    assert print_quality(Decimal("0.05"), Decimal("0.5")) == "excellent"
    assert print_quality(Decimal("-0.06"), Decimal("0.5")) == "weak"


def test_pick_prev_quarter_and_prior_year():
    rows = [
        _q(date(2024, 3, 31)),
        _q(date(2024, 6, 30)),
        _q(date(2024, 9, 30)),
        _q(date(2024, 12, 31)),
        _q(date(2025, 3, 31)),
    ]
    prev = pick_prev_quarter(rows, date(2025, 3, 31))  # type: ignore[arg-type]
    assert prev is not None
    assert prev.period_end == date(2024, 12, 31)

    yoy = pick_prior_year(rows, date(2025, 3, 31))  # type: ignore[arg-type]
    assert yoy is not None
    assert yoy.period_end == date(2024, 3, 31)
