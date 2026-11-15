"""Fundamentals in plain words: six fixed checks, each green / amber / red.

For a trader who does not read statements. Every check states the number
behind it, so the same six questions teach what to look for. Thresholds are
named constants. Pure functions, no DB.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Sequence

GROWTH_GOOD = 15.0  # % year on year
MARGIN_UP = 0.5  # percentage points
MARGIN_DOWN = -1.0
DE_LOW = 0.5
DE_HIGH = 1.0
CASH_GOOD = 0.8  # operating cash flow / net profit

GOOD, OK, BAD, UNKNOWN = "good", "ok", "bad", "unknown"


def _f(v: Any) -> float | None:
    return float(v) if v is not None else None


def _year_ago(quarters: Sequence[Any], end: date) -> Any | None:
    """The same quarter one year earlier (within 20 days of the anniversary)."""
    target = end - timedelta(days=365)
    for q in quarters:
        if abs((q.period_end - target).days) <= 20:
            return q
    return None


def _yoy(now: float | None, then: float | None) -> float | None:
    if now is None or then is None or then <= 0:
        return None
    return (now / then - 1.0) * 100.0


def _check(key: str, question: str, status: str, detail: str) -> dict:
    return {"key": key, "question": question, "status": status, "detail": detail}


def _growth(key: str, question: str, noun: str, pct: float | None) -> dict:
    if pct is None:
        return _check(key, question, UNKNOWN, f"No comparable quarter on file for {noun}.")
    status = GOOD if pct >= GROWTH_GOOD else OK if pct >= 0 else BAD
    word = "up" if pct >= 0 else "down"
    return _check(key, question, status, f"{noun.capitalize()} {word} {abs(pct):.0f}% on the same quarter last year.")


def read_fundamentals(quarters: Sequence[Any], annuals: Sequence[Any], *, is_lender: bool = False) -> dict:
    """quarters / annuals: oldest first; rows with sales_cr, pat_cr,
    operating_profit_cr, equity_cr, total_debt_cr, cfo_cr, period_end."""
    checks: list[dict] = []
    q = quarters[-1] if quarters else None
    prev = _year_ago(quarters, q.period_end) if q else None
    sales_yoy = _yoy(_f(q.sales_cr), _f(prev.sales_cr)) if q and prev else None
    checks.append(_growth("sales", "Is it selling more?", "sales", sales_yoy))

    pat_now, pat_then = (_f(q.pat_cr), _f(prev.pat_cr)) if q and prev else (None, None)
    if pat_now is not None and pat_then is not None and pat_then <= 0:
        status, detail = (
            (GOOD, "Turned profitable against a loss in the same quarter last year.")
            if pat_now > 0
            else (BAD, "Still loss-making, as it was a year ago.")
        )
        checks.append(_check("profit", "Is it earning more?", status, detail))
    else:
        checks.append(_growth("profit", "Is it earning more?", "profit", _yoy(pat_now, pat_then)))

    # Speeding up: this quarter's sales growth against the previous quarter's.
    accel = _check("accel", "Is growth speeding up?", UNKNOWN, "Needs six quarters on file.")
    if len(quarters) >= 2 and sales_yoy is not None:
        q1 = quarters[-2]
        p1 = _year_ago(quarters, q1.period_end)
        before = _yoy(_f(q1.sales_cr), _f(p1.sales_cr)) if p1 else None
        if before is not None:
            status = GOOD if sales_yoy > before + 2 else BAD if sales_yoy < before - 5 else OK
            accel = _check(
                "accel",
                "Is growth speeding up?",
                status,
                f"Sales growth {sales_yoy:.0f}% this quarter against {before:.0f}% the quarter before.",
            )
    checks.append(accel)

    def opm(row: Any) -> float | None:
        s, op = _f(row.sales_cr), _f(row.operating_profit_cr)
        return op / s * 100.0 if s and s > 1 and op is not None else None

    m_now, m_then = (opm(q), opm(prev)) if q and prev else (None, None)
    if m_now is None or m_then is None:
        checks.append(_check("margin", "Is it keeping more of each rupee?", UNKNOWN, "Operating margin not on file for both quarters."))
    else:
        d = m_now - m_then
        status = GOOD if d >= MARGIN_UP else BAD if d <= MARGIN_DOWN else OK
        checks.append(
            _check(
                "margin",
                "Is it keeping more of each rupee?",
                status,
                f"Operating margin {m_now:.1f}% against {m_then:.1f}% a year ago ({d:+.1f} points).",
            )
        )

    y = annuals[-1] if annuals else None
    debt, equity = (_f(y.total_debt_cr), _f(y.equity_cr)) if y else (None, None)
    if is_lender:
        checks.append(_check("debt", "Is debt under control?", UNKNOWN, "Not meaningful for a lender; borrowing is its raw material."))
    elif debt is None or not equity or equity <= 0:
        checks.append(_check("debt", "Is debt under control?", UNKNOWN, "Debt or net worth not on file."))
    else:
        de = debt / equity
        status = GOOD if de < DE_LOW else OK if de < DE_HIGH else BAD
        checks.append(_check("debt", "Is debt under control?", status, f"Debt is {de:.2f}× its net worth (under {DE_LOW} is comfortable, over {DE_HIGH:.0f} is heavy)."))

    cfo, pat_y = (_f(y.cfo_cr), _f(y.pat_cr)) if y else (None, None)
    if cfo is None or pat_y is None or pat_y <= 0:
        checks.append(_check("cash", "Is profit turning into cash?", UNKNOWN, "Needs a profitable year with a cash-flow statement on file."))
    else:
        ratio = cfo / pat_y
        status = GOOD if ratio >= CASH_GOOD else OK if ratio > 0 else BAD
        checks.append(_check("cash", "Is profit turning into cash?", status, f"Cash from operations was {ratio * 100:.0f}% of profit last year (80%+ is healthy)."))

    known = [c for c in checks if c["status"] != UNKNOWN]
    good = sum(c["status"] == GOOD for c in known)
    bad = sum(c["status"] == BAD for c in known)
    if len(known) < 3:
        verdict = "Not enough data"
    elif bad >= 2:
        verdict = "Weak"
    elif good >= 4 and bad == 0:
        verdict = "Strong"
    elif good > bad:
        verdict = "Improving"
    else:
        verdict = "Mixed"
    return {
        "verdict": verdict,
        "quarter_end": q.period_end if q else None,
        "year_end": y.period_end if y else None,
        "checks": checks,
    }
