"""Transparent print tag from YoY sales + YoY OPM. Not a buy/sell signal."""

from __future__ import annotations

from decimal import Decimal

# Rev YoY as fraction (0.10 = +10%). OPM change in percentage points.
REV_STRONG = Decimal("0.10")
REV_HOLD = Decimal("-0.02")
REV_BAD = Decimal("-0.05")
OPM_STRONG = Decimal("1.0")  # +100 bps
OPM_HOLD = Decimal("-1.0")
OPM_BAD = Decimal("-1.0")

FORMULA = (
    "Excellent = sales YoY > 0 and OPM YoY > 0. "
    "Great = one strongly up (sales ≥10% or OPM ≥+1pp) and the other holding. "
    "Weak = sales ≤−5% or OPM ≤−1pp. "
    "Good = both holding and at least one up. Else Ok. "
    "Needs prior-year same quarter. Not a trade signal."
)


def print_quality(
    sales_yoy: Decimal | None,
    opm_yoy_pp: Decimal | None,
) -> str | None:
    if sales_yoy is None or opm_yoy_pp is None:
        return None
    if sales_yoy > 0 and opm_yoy_pp > 0:
        return "excellent"
    if sales_yoy <= REV_BAD or opm_yoy_pp <= OPM_BAD:
        return "weak"
    strong_rev = sales_yoy >= REV_STRONG
    strong_m = opm_yoy_pp >= OPM_STRONG
    hold_rev = sales_yoy >= REV_HOLD
    hold_m = opm_yoy_pp >= OPM_HOLD
    if (strong_rev and hold_m) or (strong_m and hold_rev):
        return "great"
    if hold_rev and hold_m and (sales_yoy > 0 or opm_yoy_pp > 0):
        return "good"
    return "ok"
