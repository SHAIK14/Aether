"""Promise tracker (docs/NEWS_ENGINE.md §11 step 4).

Reads management's guidance sentences (from concall transcripts and presentations),
keeps the ones with a metric, a number and a period, and checks each when that
period's results are in: met, beat, missed, raised, cut, or open. Rules only; a
sentence the rules can't read is skipped, never guessed.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from typing import Any

_PCT = r"(\d{1,3}(?:\.\d+)?)\s*(?:%|per ?cent|percent)"
_RANGE = r"(\d{1,3}(?:\.\d+)?)\s*(?:%|per ?cent|percent)?\s*(?:to|-|–|and)\s*(\d{1,3}(?:\.\d+)?)\s*(?:%|per ?cent|percent)"
_CR = r"(?:rs\.?|inr|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*(crores?|cr\b|billion|bn\b)"

METRICS: tuple[tuple[str, str, re.Pattern[str]], ...] = (
    ("ebitda_margin", "%", re.compile(r"(?:ebitda|operating)\s+margins?", re.I)),
    ("pat_growth", "%", re.compile(r"(?:\bpat\b|net profit|profit after tax|bottom[- ]?line|earnings)\s+growth|grow (?:our )?(?:pat|profit|bottom[- ]?line)", re.I)),
    ("revenue_growth", "%", re.compile(r"(?:revenue|sales|top[- ]?line|turnover)\s+growth|grow (?:our |the )?(?:revenue|sales|top[- ]?line|turnover|business)|growth in (?:revenue|sales|top[- ]?line)|(?:revenue|sales|top[- ]?line) (?:to|will|should|would|could) grow", re.I)),
    ("order_inflow", "cr", re.compile(r"order (?:inflows?|intake)", re.I)),
    ("capex", "cr", re.compile(r"\bcapex\b|capital expenditure", re.I)),
    ("revenue", "cr", re.compile(r"(?:revenue|sales|top[- ]?line|turnover) (?:of|target of|at|to)\s*(?:about |around |approximately |nearly |over |more than )?(?:rs\.?|inr|₹)", re.I)),
)
_FORWARD = re.compile(r"\bexpect|\bguid|\btarget|\bwill\b|\baim\b|\bplan|going forward|\bconfident|\bshould\b|\bwould\b|on track|aspire|outlook", re.I)
_PAST = re.compile(r"\b(?:was|were|grew|reported|achieved|delivered|registered|posted|stood at)\b", re.I)
_FY = re.compile(r"\bFY\s?'?(\d{2}|\d{4})\b|\bfiscal (?:year )?(?:20)?(\d{2})\b|\bF(\d{2})\b", re.I)
_NEXT = re.compile(r"next (?:financial |fiscal )?year|next fiscal|coming year", re.I)
_THIS = re.compile(r"this (?:financial |fiscal )?year|current (?:financial |fiscal )?year|full[- ]year|this fiscal|for the year", re.I)
_H2 = re.compile(r"\bH2\b|second half", re.I)
TOL_PP = 1.0  # percentage points for growth and margin
TOL_REL = 0.02  # 2% for absolute amounts


def fiscal_year(d: date) -> int:
    """India's April-March year: 2026-11-24 is in FY27."""
    return d.year + 1 if d.month >= 4 else d.year


@dataclass
class Promise:
    metric: str
    unit: str
    low: float
    high: float
    period: str  # FY27 | H2FY27
    said_on: date
    sentence: str
    source: str | None = None
    status: str = "open"  # open | met | beat | missed | raised | cut | unverifiable
    actual: float | None = None
    note: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def fy(self) -> int:
        return 2000 + int(self.period[-2:])


def _period(s: str, said: date) -> str | None:
    fy = fiscal_year(said)
    m = _FY.search(s)
    if m:
        y = next(g for g in m.groups() if g)
        y = int(y[-2:])
        p = f"FY{y:02d}"
    elif _NEXT.search(s):
        p = f"FY{(fy + 1) % 100:02d}"
    elif _THIS.search(s):
        p = f"FY{fy % 100:02d}"
    else:
        return None
    if _H2.search(s):
        p = "H2" + p
    return p


def _numbers(s: str, unit: str, after: int) -> tuple[float, float] | None:
    tail = s[after : after + 160]
    if unit == "%":
        m = re.search(_RANGE, tail, re.I)
        if m:
            a, b = float(m.group(1)), float(m.group(2))
            return (min(a, b), max(a, b))
        m = re.search(_PCT, tail, re.I) or re.search(_PCT, s, re.I)
        if m:
            v = float(m.group(1))
            return (v, v)
        return None
    m = re.search(_CR, tail, re.I)
    if not m:
        return None
    v = float(m.group(1).replace(",", ""))
    if m.group(2).lower().startswith("b"):
        v *= 100
    return (v, v)


def extract(sentence: str, said_on: date, source: str | None = None) -> list[Promise]:
    s = re.sub(r"\s+", " ", sentence).strip()
    if not _FORWARD.search(s) or (_PAST.search(s) and not re.search(r"\bexpect|\bguid|\btarget|\bwill\b", s, re.I)):
        return []
    period = _period(s, said_on)
    if period is None:
        return []
    if 2000 + int(period[-2:]) < fiscal_year(said_on):
        return []  # talks about a year already over
    out: list[Promise] = []
    seen = set()
    for metric, unit, pat in METRICS:
        m = pat.search(s)
        if not m or metric in seen:
            continue
        if metric == "revenue" and "revenue_growth" in seen:
            continue
        nums = _numbers(s, unit, m.start())
        if nums is None:
            continue
        lo, hi = nums
        if unit == "%" and not (-50 <= lo <= 200 and hi <= 300):
            continue
        seen.add(metric)
        out.append(Promise(metric, unit, lo, hi, period, said_on, s[:400], source))
    return out


def actual_for(p: Promise, years: dict[int, dict[str, float | None]]) -> float | None:
    """years: {fiscal year: {sales, ebitda, pat}} from annual figures."""
    if p.period.startswith("H2"):
        return None
    now, prev = years.get(p.fy), years.get(p.fy - 1)
    if not now:
        return None
    if p.metric == "revenue_growth":
        return round((now["sales"] / prev["sales"] - 1) * 100, 1) if prev and now.get("sales") and prev.get("sales") else None
    if p.metric == "pat_growth":
        return round((now["pat"] / prev["pat"] - 1) * 100, 1) if prev and now.get("pat") and prev.get("pat") and prev["pat"] > 0 else None
    if p.metric == "ebitda_margin":
        return round(now["ebitda"] / now["sales"] * 100, 1) if now.get("ebitda") is not None and now.get("sales") else None
    if p.metric == "revenue":
        return now.get("sales")
    return None


def progress(p: Promise, ytd: dict[int, dict[str, float | int | None]]) -> tuple[float, int] | None:
    """(value so far, quarters reported) for a full-year promise whose year is still
    running: growth or margin over the quarters reported against the same quarters
    a year earlier. Needs two quarters or more."""
    y = ytd.get(p.fy)
    if not y or (y.get("quarters") or 0) < 2 or p.period.startswith("H2"):
        return None
    n = int(y["quarters"])
    if p.metric == "revenue_growth" and y.get("sales") and y.get("sales_ly"):
        return round((y["sales"] / y["sales_ly"] - 1) * 100, 1), n
    if p.metric == "pat_growth" and y.get("pat") and y.get("pat_ly") and y["pat_ly"] > 0:
        return round((y["pat"] / y["pat_ly"] - 1) * 100, 1), n
    if p.metric == "ebitda_margin" and y.get("ebitda") is not None and y.get("sales"):
        return round(y["ebitda"] / y["sales"] * 100, 1), n
    return None


def check(promises: list[Promise], years: dict[int, dict[str, float | None]], today: date, ytd: dict[int, dict] | None = None) -> list[Promise]:
    """Sets status on each promise, in place, and returns them. A year still running
    gets on_track / behind from the quarters reported so far (not counted in credibility)."""
    ps = sorted(promises, key=lambda p: p.said_on)
    for i, p in enumerate(ps):
        if p.metric in ("order_inflow", "capex"):
            p.status = "unverifiable"
            p.note = "Not in the results; check the next concall"
            continue
        act = actual_for(p, years)
        if act is not None:
            p.actual = act
            tol = TOL_PP if p.unit == "%" else abs(p.low) * TOL_REL
            if act > p.high + tol:
                p.status = "beat"
            elif act >= p.low - tol:
                p.status = "met"
            else:
                p.status = "missed"
            continue
        so_far = progress(p, ytd or {})
        if so_far is not None:
            val, n = so_far
            tol = TOL_PP if p.unit == "%" else abs(p.low) * TOL_REL
            p.status = "on_track" if val >= p.low - tol else "behind"
            p.actual = val
            p.note = f"{n} of 4 quarters of FY{p.fy % 100:02d} in: {val:g}{'%' if p.unit == '%' else ''} so far"
            continue
        later = [q for q in ps[i + 1 :] if q.metric == p.metric and q.period == p.period]
        if later:
            q = later[-1]
            if q.low > p.high + 1e-9:
                p.status = "raised"
            elif q.high < p.low - 1e-9:
                p.status = "cut"
            else:
                p.status = "open"
            p.note = f"Later said {fmt_range(q)} on {q.said_on.isoformat()}"
        elif today.year > p.fy + 1 or (today.year == p.fy + 1 and today.month > 6):
            p.status = "open"
            p.note = "Year over; results not in yet"
    return ps


def fmt_range(p: Promise) -> str:
    u = "%" if p.unit == "%" else " Cr"
    return f"{p.low:g}{u}" if p.low == p.high else f"{p.low:g}–{p.high:g}{u}"


def credibility(promises: list[Promise]) -> dict[str, Any]:
    done = [p for p in promises if p.status in ("met", "beat", "missed")]
    kept = sum(p.status in ("met", "beat") for p in done)
    return {"checked": len(done), "kept": kept, "pct": round(kept / len(done) * 100) if len(done) >= 2 else None}
