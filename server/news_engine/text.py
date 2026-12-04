"""Text helpers: cleaning, rupee amounts, and the guards that keep a tax "order"
from being read as an order win. Pure functions, no I/O.

Nothing here guesses: no stated amount, a foreign-currency amount without rupees,
or a figure outside a sane range all give None.
"""

from __future__ import annotations

import html
import re

_UNIT_CR = {
    "crore": 1.0, "crores": 1.0, "cr": 1.0, "crs": 1.0,
    "lakh": 0.01, "lakhs": 0.01, "lac": 0.01, "lacs": 0.01,
    "million": 0.1, "mn": 0.1,
    "billion": 100.0, "bn": 100.0,
}
_NUM = r"(\d[\d,]*(?:\.\d+)?)"
_UNITS = r"(crores?|crs?|lakhs?|lacs?|million|mn|billion|bn)\b"
_RUPEE = r"(?:(?:rs\.?|inr|₹|rupees)\s*)+"
# "Rs. 97.31 Crore", "₹619 crore", "INR 18 cr", "INR ₹ 15.50 crores"
_AMOUNT = re.compile(rf"{_RUPEE}{_NUM}\s*{_UNITS}", re.I)
# "97.31 Crore" with the currency left out; crore and lakh are rupee-only words.
_AMOUNT_BARE = re.compile(rf"(?<![\w.,$]){_NUM}\s*(crores?|crs?|lakhs?|lacs?)\b", re.I)
# "Rs. 45,00,00,000/-": plain rupees, no unit.
_AMOUNT_PLAIN = re.compile(rf"{_RUPEE}(\d[\d,]{{6,}})(?:\.\d+)?(?!\s*{_UNITS})", re.I)
_FOREIGN = re.compile(r"\b(?:usd|us\$|eur|euro|gbp|aed|sar)\b|\$|€|£", re.I)
_FX_AMOUNT = re.compile(r"(?:(usd|us\$|\$|eur|euro|€|gbp|£)\s*)" + _NUM + r"\s*(million|mn|billion|bn|thousand|k)?\b", re.I)
# In a letter with several figures, the one next to these words is the amount.
_NEAR = re.compile(r"order|contract|value|worth|consideration|size|award|\bLOA\b|accept|amount|aggregat|total|demand|penalt|raise|issue", re.I)

# Tax, court and regulator "orders". Plain "GST" is not here on purpose:
# genuine orders say "Rs 325 crore including GST".
OFFICIAL = re.compile(
    r"income[- ]tax|\bcommissioner|\b[csi]?gst (?:act|authorit|department|demand|officer)|"
    r"\bcustoms (?:department|authorit|duty)|\bexcise\b|order[- ]in[- ]|\bappeal|\bappellate|"
    r"assessment (?:year|order)|\bpenalt|\btribunal\b|\bnclt\b|\bnclat\b|\bcourt\b|\badjudicat|"
    r"show cause|\bdemand (?:order|notice)|rectification order|\borders? passed|"
    r"\bfurther orders?\b|\bstay order|\binterim order|\bfinal order|\bfine (?:imposed|levied)|\bfined\b",
    re.I,
)
CANCELLED = re.compile(r"\bcancel|\bterminat|\bwithdraw|\brescind|\bscrap", re.I)
_BOILER = re.compile(
    r"^.{0,140}? has (?:informed|submitted to|submitted) (?:the )?exchanges?,?\s*(?:a copy of\s*)?(?:about|regarding|that)?\s*(?:the\s+)?",
    re.I,
)
_PRESS_TITLE = re.compile(r"press release dated .{0,40}?, titled\s*[\"“']\s*(.+?)\s*(?:[\"”']\s*\.?)?$", re.I)


def clean_text(raw: str | None) -> str:
    """NSE sends '&#8377;' for the rupee sign and similar entities."""
    return re.sub(r"\s+", " ", html.unescape(raw or "").replace("\xa0", " ")).strip()


def strip_boilerplate(body: str | None, fallback: str = "") -> str:
    """Drop the "<Company> has informed the Exchange about" lead-in; keep a press
    release's own title."""
    t = clean_text(body)
    m = _PRESS_TITLE.search(t)
    if m and m.group(1).lower() != "press release":
        return m.group(1)[:500]
    t = _BOILER.sub("", t).strip(" '\".:-")
    return (t[:1].upper() + t[1:])[:500] if t else fallback


def is_official_order(text: str | None) -> bool:
    return bool(OFFICIAL.search(text or ""))


def is_cancelled(text: str | None) -> bool:
    return bool(CANCELLED.search(text or ""))


def _number(raw: str) -> float:
    """'8,415' -> 8415. A last group that is not three digits ('386,87') is a
    decimal point typed as a comma, as filings sometimes do."""
    head, sep, tail = raw.rpartition(",")
    if sep and "." not in raw and len(tail) != 3:
        return float(head.replace(",", "") + "." + tail)
    return float(raw.replace(",", ""))


def _to_cr(m: re.Match, plain: bool) -> float:
    n = _number(m.group(1))
    return n / 1e7 if plain else n * _UNIT_CR[m.group(2).lower()]


def order_value_cr(text: str | None) -> float | None:
    """The rupee amount stated in the text, in Rs crore. Reads the amount only;
    whether the text is an order win is the caller's question."""
    t = clean_text(text)
    if not t:
        return None
    found = [(m, False) for m in _AMOUNT.finditer(t)] + [(m, True) for m in _AMOUNT_PLAIN.finditer(t)]
    if not found and not _FOREIGN.search(t):
        found = [(m, False) for m in _AMOUNT_BARE.finditer(t)]
    if not found:
        return None
    found.sort(key=lambda x: x[0].start())
    pick = next((f for f in found if _NEAR.search(t[max(0, f[0].start() - 80) : f[0].start()])), found[0])
    value = _to_cr(*pick)
    # Below Rs 1 lakh or above Rs 5 lakh crore is a parsing accident.
    return round(value, 2) if 0.01 <= value <= 500_000 else None


_FX_CODE = {"usd": "USD", "us$": "USD", "$": "USD", "eur": "EUR", "euro": "EUR", "€": "EUR", "gbp": "GBP", "£": "GBP"}
_FX_SCALE = {"million": 1e6, "mn": 1e6, "billion": 1e9, "bn": 1e9, "thousand": 1e3, "k": 1e3, None: 1.0}


def fx_amount(text: str | None) -> tuple[str, float] | None:
    """A foreign-currency amount as stated: ('USD', 12500000.0). Never converted here."""
    m = _FX_AMOUNT.search(clean_text(text))
    if not m:
        return None
    unit = (m.group(3) or "").lower() or None
    value = _number(m.group(2)) * _FX_SCALE.get(unit, 1.0)
    return (_FX_CODE[m.group(1).lower()], value) if value >= 1000 else None
