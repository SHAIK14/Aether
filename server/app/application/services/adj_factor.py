"""Price-adjustment factors from bonus / split / rights / dividend.

Demerger: only when Tej supplies a usable ratio (rare); otherwise stored, not applied.
"""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation


def price_factor_for_action(
    *,
    kind: str,
    ratio_num: float | Decimal | None,
    ratio_den: float | Decimal | None,
    face_from: float | Decimal | None,
    face_to: float | Decimal | None,
    cash_amount: float | Decimal | None = None,
    issue_price: float | Decimal | None = None,
    prev_close: float | Decimal | None = None,
) -> Decimal | None:
    """Factor to multiply *pre-ex* prices by when bringing them to post-ex share basis."""
    k = (kind or "").strip().lower()
    if k == "bonus":
        a, b = _d(ratio_num), _d(ratio_den)
        if a is None or b is None or a <= 0 or b <= 0:
            return None
        return (b / (a + b)).quantize(Decimal("0.0000000001"))
    if k == "split":
        fr, to = _d(face_from), _d(face_to)
        if fr is None or to is None or fr <= 0 or to <= 0:
            return None
        return (to / fr).quantize(Decimal("0.0000000001"))
    if k == "dividend":
        cash, px = _d(cash_amount), _d(prev_close)
        if cash is None or px is None or cash < 0 or px <= 0 or cash >= px:
            return None
        return ((px - cash) / px).quantize(Decimal("0.0000000001"))
    if k == "rights":
        a, b = _d(ratio_num), _d(ratio_den)
        issue = _d(issue_price)
        px = _d(prev_close)
        if a is None or b is None or a <= 0 or b <= 0:
            return None
        if issue is not None and px is not None and px > 0:
            terp = (px * b + issue * a) / (a + b)
            if terp <= 0:
                return None
            return (terp / px).quantize(Decimal("0.0000000001"))
        # Fallback: pure share dilution (no TERP) when prev close unavailable
        return (b / (a + b)).quantize(Decimal("0.0000000001"))
    if k == "demerger":
        # Only when Tej gave a numeric spin ratio (A new : B old) — same dilution as bonus.
        a, b = _d(ratio_num), _d(ratio_den)
        if a is None or b is None or a <= 0 or b <= 0:
            return None
        return (b / (a + b)).quantize(Decimal("0.0000000001"))
    return None


_PREMIUM_RE = re.compile(
    r"(?:@\s*)?(?:Premium\s+)?Rs\.?\s*([0-9]+(?:\.[0-9]+)?)",
    re.IGNORECASE,
)


def parse_rights_issue_price(
    raw_subject: str | None,
    *,
    face: float | Decimal | None = None,
) -> Decimal | None:
    """Issue price from Tej subject like 'Rights 1:10 @ Premium Rs 193/-'."""
    if not raw_subject:
        return None
    m = _PREMIUM_RE.search(raw_subject)
    if not m:
        return None
    prem = _d(m.group(1))
    if prem is None:
        return None
    # "Premium Rs X" → face + premium; bare "@ Rs X" treated as issue price when Premium absent.
    if re.search(r"premium", raw_subject, re.I):
        fv = _d(face) or Decimal("10")
        return (fv + prem).quantize(Decimal("0.0001"))
    return prem.quantize(Decimal("0.0001"))


def _d(v) -> Decimal | None:
    if v is None:
        return None
    try:
        if isinstance(v, float) and v != v:
            return None
        d = Decimal(str(v))
        if not d.is_finite():
            return None
        return d
    except (InvalidOperation, ValueError, TypeError):
        return None
