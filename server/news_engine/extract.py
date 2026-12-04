"""Facts from the text, by rules (docs/NEWS_ENGINE.md §8 step 6). Never invent: a
fact not stated is left out, and the card shows it as unknown.

Each fact is {key: value}; a few carry a unit in the key (amount_cr, stake_pct).
"""

from __future__ import annotations

import re
from typing import Any

from news_engine.text import clean_text, fx_amount, order_value_cr

AMOUNT_TYPES = {
    "order_win", "order_cancel", "acquisition", "divestment", "fund_raise", "buyback", "capex", "capacity",
    "penalty", "guidance", "court_order", "litigation", "default", "open_offer", "merger", "business_update", "partnership",
}

_COUNTERPARTY = re.compile(
    r"\b(?:from|by)\s+(?:the\s+)?((?:M/s\.?\s*)?[A-Z][A-Za-z0-9&.'\-]*(?:\s+(?:[A-Z][A-Za-z0-9&.'\-]*|of|and|&|for|the|de)){0,9})"
)
_CP_STOP = re.compile(r"^(?:the )?(?:company|board|exchange|stock exchange|us|our|its|regulation|sebi \(listing|way of|time to time)", re.I)
_CP_TRAIL = re.compile(r"\s+(?:for|of|and|&|the|de|worth|valued|Limited\s+for)$")
_DURATION = re.compile(r"(?:within|over|in|period of|duration of|tenure of)\s+(?:a period of\s+)?(\d{1,3})\s*(months?|years?|days?)", re.I)
_BY_DATE = re.compile(r"\b(?:by|before|completed by|completion by)\s+((?:january|february|march|april|may|june|july|august|september|october|november|december)\s*,?\s*\d{4}|fy ?\d{2,4})", re.I)
_STAKE = re.compile(r"(\d{1,3}(?:\.\d+)?)\s*%\s*(?:stake|equity|shareholding|of (?:the )?(?:paid[- ]up|equity|share capital))|stake of (\d{1,3}(?:\.\d+)?)\s*%", re.I)
_SHARES = re.compile(r"(\d[\d,]{2,})\s*(?:fully paid[- ]up\s*)?(?:equity\s+)?shares", re.I)
_PRICE = re.compile(r"(?:at (?:a|an)? ?(?:issue |offer )?price of|price of|@|at)\s*(?:rs\.?|inr|₹)\s*(\d[\d,]*(?:\.\d+)?)\s*(?:/-)?\s*(?:per (?:equity )?share|each)", re.I)
_DPS = re.compile(r"dividend of\s*(?:rs\.?|inr|₹)\s*(\d+(?:\.\d+)?)\s*(?:/-)?\s*per (?:equity )?share|(?:rs\.?|inr|₹)\s*(\d+(?:\.\d+)?)\s*(?:/-)?\s*per (?:equity )?share.{0,40}dividend", re.I)
_DIV_PCT = re.compile(r"(\d{1,4}(?:\.\d+)?)\s*%\s*(?:interim |final |special )?dividend|dividend (?:of|@)\s*(\d{1,4}(?:\.\d+)?)\s*%", re.I)
_RATIO = re.compile(r"\b(\d{1,3})\s*:\s*(\d{1,3})\b")
_SPLIT = re.compile(r"(?:face value|fv)\s*(?:of)?\s*(?:rs\.?|inr|₹)?\s*(\d+)\s*(?:/-)?\s*(?:each\s*)?(?:to|into)\s*(?:rs\.?|inr|₹)?\s*(\d+)", re.I)
_AGENCY = re.compile(r"\b(CRISIL|ICRA|CARE(?: ?Edge)?|India Ratings|Ind-?Ra|Brickwork|Acuit[eé]|Infomerics|Moody'?s|Fitch|S&P)\b", re.I)
_GRADE = re.compile(r"((?:CRISIL|\[ICRA\]|ICRA|CARE|IND|BWR|ACUITE|IVR)\s*)?\b(AAA|AA\+|AA-|AA|A\+|A-|A1\+|A1|A2\+|A2|A|BBB\+|BBB-|BBB|BB\+|BB-|BB|B\+|B-|B|C|D)(?=[\s,;.()/]|$)")
_OUTLOOK = re.compile(r"\b(stable|positive|negative|developing)\b(?:\s+outlook)?|outlook[:\s]+(stable|positive|negative|developing)", re.I)
_FROM_TO = re.compile(r"from\s+([^.;]{2,40}?)\s+to\s+([^.;]{2,40}?)(?:[.;,]|\s+(?:with|and|on)\b|$)", re.I)
_GROWTH = re.compile(r"(\d{1,3}(?:\.\d+)?)\s*%\s*(?:to\s*(\d{1,3}(?:\.\d+)?)\s*%\s*)?(?:revenue|sales|top-?line|volume|growth|yoy|y-o-y)", re.I)
_FY = re.compile(r"\bFY\s?'?(\d{2,4})\b", re.I)


def _cr(text: str) -> float | None:
    return order_value_cr(text)


def counterparty(text: str) -> str | None:
    for m in _COUNTERPARTY.finditer(text):
        name = _CP_TRAIL.sub("", m.group(1).strip(" .,'"))
        while _CP_TRAIL.search(name):
            name = _CP_TRAIL.sub("", name)
        if len(name) < 3 or _CP_STOP.search(name) or name.lower() in ("rs", "inr"):
            continue
        if not re.search(r"[A-Z]{2,}|[A-Z][a-z]+", name):
            continue
        return name[:80]
    return None


def rating_facts(text: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    if m := _AGENCY.search(text):
        out["agency"] = m.group(1).replace("Ind-Ra", "India Ratings")
    if m := _FROM_TO.search(text):
        a, b = _GRADE.search(m.group(1)), _GRADE.search(m.group(2))
        if a and b:
            out["rating_from"], out["rating_to"] = a.group(2), b.group(2)
    if "rating_to" not in out and (g := _GRADE.search(text)):
        out["rating"] = g.group(2)
    if m := _OUTLOOK.search(text):
        out["outlook"] = (m.group(1) or m.group(2)).lower()
    return out


def facts_for(code: str, text: str, data: dict[str, Any] | None = None) -> dict[str, Any]:
    t = clean_text(text)
    out: dict[str, Any] = {}
    if data:
        for k in ("amount_cr", "shares", "price", "stake_pct", "stake_before_pct", "stake_after_pct", "party", "side", "mode", "category", "period_end", "deal_kind", "ratio", "ex_date", "record_date", "meeting_date", "purpose", "list"):
            if data.get(k) is not None:
                out[k] = data[k]
    if code in AMOUNT_TYPES and "amount_cr" not in out:
        v = _cr(t)
        if v is not None:
            out["amount_cr"] = v
        elif fx := fx_amount(t):
            out["amount_fx"] = {"currency": fx[0], "value": fx[1]}
    if code in ("order_win", "order_cancel", "partnership", "acquisition", "divestment") and "party" not in out:
        if cp := counterparty(t):
            out["party"] = cp
    if code in ("order_win", "capacity", "capex"):
        if m := _DURATION.search(t):
            out["duration"] = f"{m.group(1)} {m.group(2).lower()}"
        elif m := _BY_DATE.search(t):
            out["by"] = m.group(1)
    if code in ("acquisition", "divestment", "stake_change", "open_offer", "merger") and "stake_pct" not in out:
        if m := _STAKE.search(t):
            out["stake_pct"] = float(m.group(1) or m.group(2))
    if code in ("fund_raise", "buyback", "open_offer") or code.startswith("promoter") or code.startswith("insider"):
        if "price" not in out and (m := _PRICE.search(t)):
            out["price"] = float(m.group(1).replace(",", ""))
        if "shares" not in out and (m := _SHARES.search(t)):
            n = int(m.group(1).replace(",", ""))
            if n >= 100:
                out["shares"] = n
    if code == "fund_raise":
        for kind, p in (("QIP", r"\bQIP\b|qualified institution"), ("preferential", r"preferential"), ("rights", r"rights issue"), ("NCD", r"\bNCDs?\b|non-convertible debenture"), ("warrants", r"\bwarrants?\b"), ("commercial paper", r"commercial paper")):
            if re.search(p, t, re.I):
                out["instrument"] = kind
                break
    if code == "dividend":
        if m := _DPS.search(t):
            out["dps"] = float(m.group(1) or m.group(2))
        elif m := _DIV_PCT.search(t):
            out["dividend_pct"] = float(m.group(1) or m.group(2))
        for kind in ("interim", "final", "special"):
            if re.search(rf"\b{kind}\b", t, re.I):
                out["kind"] = kind
                break
    if code == "bonus_split" and "ratio" not in out:
        if re.search(r"bonus", t, re.I) and (m := _RATIO.search(t)):
            out["ratio"] = f"{m.group(1)}:{m.group(2)}"
            out["kind"] = "bonus"
        elif m := _SPLIT.search(t):
            out["ratio"] = f"₹{m.group(1)} → ₹{m.group(2)}"
            out["kind"] = "split"
    if code.startswith("rating"):
        out.update(rating_facts(t))
    if code == "guidance":
        if m := _GROWTH.search(t):
            out["growth_pct"] = float(m.group(1)) if not m.group(2) else [float(m.group(1)), float(m.group(2))]
        if m := _FY.search(t):
            y = m.group(1)
            out["period"] = f"FY{y[-2:]}"
    return out
