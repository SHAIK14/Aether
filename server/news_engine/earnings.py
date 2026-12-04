"""The earnings chain (docs/NEWS_ENGINE.md §11). Pure functions over plain numbers.

before → quality (backward) → surprise (present) → guidance (forward) → reaction,
then a disagreement view that lays the readings side by side. No single opaque score.

A "surprise" here is against the company's own trend (same quarter last year grown
at its recent pace), not against analyst consensus, and is labelled so.
"""

from __future__ import annotations

import statistics
from collections import Counter
from datetime import date, datetime
from typing import Any

from news_engine.clock import filing_window


def _g(now: float | None, then: float | None) -> float | None:
    if now is None or then is None or then <= 0:
        return None
    return round((now - then) / then * 100, 1)


def _margin(ebitda: float | None, sales: float | None) -> float | None:
    if ebitda is None or not sales or sales <= 0:
        return None
    return round(ebitda / sales * 100, 2)


def quarter_for(quarters: list[dict], filed: date) -> int | None:
    """Index of the quarter a results filing reports: the latest one that ended in
    the 100 days before the filing."""
    best = None
    for i, q in enumerate(quarters):
        if 0 < (filed - q["period_end"]).days <= 100:
            best = i
    return best


def _year_ago(quarters: list[dict], i: int) -> int | None:
    pe = quarters[i]["period_end"]
    for j in range(i - 1, -1, -1):
        if 355 <= (pe - quarters[j]["period_end"]).days <= 375:
            return j
    return None


def growth(quarters: list[dict], i: int) -> dict[str, Any]:
    q = quarters[i]
    ly = _year_ago(quarters, i)
    prev = quarters[i - 1] if i > 0 and 80 <= (q["period_end"] - quarters[i - 1]["period_end"]).days <= 100 else None
    a = quarters[ly] if ly is not None else None
    out: dict[str, Any] = {"period_end": q["period_end"]}
    for k in ("sales", "ebitda", "pat", "eps"):
        out[f"{k}_yoy"] = _g(q.get(k), a.get(k)) if a else None
        out[f"{k}_qoq"] = _g(q.get(k), prev.get(k)) if prev else None
    m, m_ly = _margin(q.get("ebitda"), q.get("sales")), _margin(a.get("ebitda"), a.get("sales")) if a else None
    out["margin"] = m
    out["margin_chg_bps"] = round((m - m_ly) * 100) if m is not None and m_ly is not None else None
    out["turned"] = None
    if a and q.get("pat") is not None and a.get("pat") is not None:
        if a["pat"] <= 0 < q["pat"]:
            out["turned"] = "profit"
        elif q["pat"] <= 0 < a["pat"]:
            out["turned"] = "loss"
    return out


def quality(g: dict[str, Any], annual: dict[str, Any] | None = None) -> dict[str, Any]:
    """Quality flags and a grade from a shown rule set."""
    flags: list[dict[str, Any]] = []
    pts = 0

    def flag(code: str, text: str, tone: int) -> None:
        nonlocal pts
        flags.append({"code": code, "text": text, "tone": tone})
        pts += tone

    s, p, e = g.get("sales_yoy"), g.get("pat_yoy"), g.get("eps_yoy")
    if s is not None:
        if s >= 20:
            flag("sales_strong", f"Sales {s:+.0f}% vs last year", 2)
        elif s >= 10:
            flag("sales_good", f"Sales {s:+.0f}% vs last year", 1)
        elif s < 0:
            flag("sales_down", f"Sales {s:+.0f}% vs last year", -1)
    if g.get("turned") == "profit":
        flag("turned_profit", "Turned profitable", 1)
    elif g.get("turned") == "loss":
        flag("turned_loss", "Slipped into loss", -2)
    elif p is not None:
        if p >= 20:
            flag("profit_strong", f"Profit {p:+.0f}%", 1)
        elif p < 0:
            flag("profit_down", f"Profit {p:+.0f}%", -1)
    mc = g.get("margin_chg_bps")
    if mc is not None:
        if mc >= 150:
            flag("margin_up", f"EBITDA margin up {mc} bps", 1)
        elif mc <= -150:
            flag("margin_down", f"EBITDA margin down {abs(mc)} bps", -1)
    if s is not None and p is not None and s < 10 and p > s + 25 and g.get("turned") is None:
        flag("profit_not_sales", "Profit grew far faster than sales: check other income, tax or one-offs", -1)
    if e is not None and p is not None and p > 0 and e < p - 10:
        flag("eps_dilution", f"EPS {e:+.0f}% lags profit {p:+.0f}%: more shares", -1)
    if annual:
        cfo, pat = annual.get("cfo"), annual.get("pat")
        if cfo is not None and pat and pat > 0:
            conv = cfo / pat
            if conv < 0.5:
                flag("cash_weak", f"Last year's operating cash flow was {conv:.0%} of profit", -1)
            elif conv >= 0.9:
                flag("cash_good", f"Last year's operating cash flow was {conv:.0%} of profit", 1)
        dg = annual.get("debt_growth")
        sg = annual.get("sales_growth")
        debt, sales = annual.get("debt"), annual.get("sales")
        material = debt is not None and sales and debt > 0.1 * sales  # a jump from almost nothing is not a risk
        if dg is not None and dg > 30 and (sg is None or sg < 10) and material:
            flag("debt_rising", f"Debt up {dg:.0f}% in a year", -1)
    grade = "excellent" if pts >= 4 else "good" if pts >= 2 else "mixed" if pts >= 0 else "weak"
    if not flags:
        grade = "unknown"
    return {"grade": grade, "points": pts, "flags": flags}


def surprise(quarters: list[dict], i: int, key: str = "sales") -> dict[str, Any] | None:
    """Actual against the same quarter last year grown at the median of the four
    previous quarters' YoY growth. Needs those four."""
    ly = _year_ago(quarters, i)
    if ly is None or quarters[ly].get(key) in (None, 0):
        return None
    past = []
    for j in range(i - 1, -1, -1):
        jy = _year_ago(quarters, j)
        if jy is not None:
            g = _g(quarters[j].get(key), quarters[jy].get(key))
            if g is not None:
                past.append(g)
        if len(past) == 4:
            break
    if len(past) < 4:
        return None
    pace = max(-50.0, min(100.0, statistics.median(past)))
    base = quarters[ly][key]
    if base <= 0:
        return None
    expected = base * (1 + pace / 100)
    actual = quarters[i].get(key)
    if actual is None:
        return None
    return {"key": key, "expected": round(expected, 2), "actual": actual, "pace_pct": round(pace, 1), "surprise_pct": round((actual / expected - 1) * 100, 1), "basis": "own trend"}


def filing_time(at: datetime, past: list[datetime]) -> dict[str, Any]:
    w = filing_window(at)
    usual = Counter(filing_window(p) for p in past).most_common(1)
    return {"window": w, "usual": usual[0][0] if usual else None, "unusual": bool(usual) and usual[0][0] != w and len(past) >= 3}


def _sign(v: float | None, band: float = 0.0) -> int | None:
    if v is None:
        return None
    return 1 if v > band else -1 if v < -band else 0


def disagreement(readings: dict[str, Any]) -> dict[str, Any]:
    """readings: quality (grade), surprise_pct, credibility (0-100 or None), runup_pct,
    ar1, ar20 (abnormal returns, %). Lays them side by side and flags conflicts."""
    grade = readings.get("quality")
    q = {"excellent": 1, "good": 1, "mixed": 0, "weak": -1}.get(grade or "", None)
    cred = readings.get("credibility")
    signs = {
        "quality": q,
        "surprise": _sign(readings.get("surprise_pct"), 3),
        "guidance": None if cred is None else (1 if cred >= 60 else -1 if cred <= 40 else 0),
        "runup": _sign(readings.get("runup_pct"), 5),
        "reaction": _sign(readings.get("ar1"), 1),
        "drift": _sign(readings.get("ar20"), 2),
    }
    flags = []
    fundamentals = [v for v in (signs["quality"], signs["surprise"]) if v]
    fund = 1 if fundamentals and all(v > 0 for v in fundamentals) else -1 if fundamentals and all(v < 0 for v in fundamentals) else 0
    if fund > 0 and signs["reaction"] == -1:
        flags.append("Good numbers, weak reaction: maybe priced in, or doubts about what comes next")
    if fund < 0 and signs["reaction"] == 1:
        flags.append("Weak numbers, strong reaction: the market looks past this quarter")
    if signs["reaction"] == 1 and signs["drift"] == -1:
        flags.append("First-day pop faded over the next month")
    if signs["reaction"] == -1 and signs["drift"] == 1:
        flags.append("First-day drop recovered over the next month")
    if signs["runup"] == 1 and signs["reaction"] == -1:
        flags.append("Ran up into results, then sold off: expectations were high")
    if signs["quality"] == 1 and signs["guidance"] == -1:
        flags.append("Good quarter, but management has missed most past promises")
    return {"signs": signs, "flags": flags}
