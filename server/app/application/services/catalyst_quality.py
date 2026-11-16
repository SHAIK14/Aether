"""How big is the catalyst? Pure helpers, no I/O.

- order_value_cr: the rupee value stated in an order filing or headline.
- is_official_order: a tax / court / regulator "order", which is not an order win.
- order_size: that value against the company's yearly sales.
- results_growth: sales and profit against the same quarter a year earlier.

Nothing here guesses. No stated amount, a foreign-currency amount or missing
sales all give None, and the caller shows the catalyst without a size.
"""

from __future__ import annotations

import html
import re

# An order worth this share of yearly sales or more is "large".
BIG_ORDER_PCT = 10.0
SMALL_ORDER_PCT = 2.0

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
# In a letter with several figures, the one next to these words is the order.
_NEAR = re.compile(r"order|contract|value|worth|consideration|size|award|\bLOA\b|accept|amount|aggregat|total", re.I)

# Tax, court and regulator "orders". Plain "GST" is not here on purpose:
# genuine orders say "Rs 325 crore including GST".
_OFFICIAL = re.compile(
    r"income[- ]tax|\bcommissioner|\b[csi]?gst (?:act|authorit|department|demand|officer)|"
    r"\bcustoms (?:department|authorit|duty)|\bexcise\b|order[- ]in[- ]|\bappeal|\bappellate|"
    r"assessment (?:year|order)|\bpenalt|\btribunal\b|\bnclt\b|\bnclat\b|\bcourt\b|\badjudicat|"
    r"show cause|\bdemand (?:order|notice)|rectification order|\borders? passed|"
    r"\bfurther orders?\b|\bstay order|\binterim order|\bfinal order",
    re.I,
)
_CANCELLED = re.compile(r"\bcancel|\bterminat|\bwithdraw|\brescind|\bscrap", re.I)


def clean_text(raw: str | None) -> str:
    """NSE sends '&#8377;' for the rupee sign and similar entities."""
    return html.unescape(raw or "").replace("\xa0", " ").strip()


def is_official_order(text: str | None) -> bool:
    return bool(_OFFICIAL.search(text or ""))


def is_cancelled(text: str | None) -> bool:
    return bool(_CANCELLED.search(text or ""))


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
    """The rupee amount stated in the text, in Rs crore.

    Reads the amount only; whether the text is an order win at all is the
    caller's question (is_official_order, is_cancelled).
    """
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


def order_size(value_cr: float | None, yearly_sales_cr: float | None) -> dict | None:
    """Order value against yearly sales: {'pct', 'size'} or None."""
    if value_cr is None or not yearly_sales_cr or yearly_sales_cr <= 0:
        return None
    pct = value_cr / yearly_sales_cr * 100
    size = "large" if pct >= BIG_ORDER_PCT else "small" if pct < SMALL_ORDER_PCT else "medium"
    return {"pct": round(pct, 1), "size": size}


def order_note(value_cr: float | None, yearly_sales_cr: float | None) -> str | None:
    """'Rs 619 Cr · 2.6% of yearly sales (medium)'."""
    if value_cr is None:
        return None
    amount = f"₹{value_cr:,.0f} Cr" if value_cr >= 10 else f"₹{value_cr:,.1f} Cr"
    s = order_size(value_cr, yearly_sales_cr)
    return f"{amount} · {s['pct']:g}% of yearly sales ({s['size']})" if s else amount


def _growth(now: float | None, then: float | None) -> float | None:
    if now is None or then is None or then <= 0:
        return None
    return round((now - then) / then * 100, 1)


def results_growth(
    sales: float | None, sales_ly: float | None, pat: float | None, pat_ly: float | None
) -> dict | None:
    """This quarter against the same quarter last year."""
    sales_g = _growth(sales, sales_ly)
    pat_g = _growth(pat, pat_ly)
    turned = None
    if pat is not None and pat_ly is not None:
        if pat_ly <= 0 < pat:
            turned = "profit"
        elif pat <= 0 < pat_ly:
            turned = "loss"
    if sales_g is None and pat_g is None and turned is None:
        return None
    return {"sales_yoy": sales_g, "pat_yoy": pat_g, "turned": turned}


def results_note(g: dict | None) -> str | None:
    """'Sales +19%, profit +8% vs last year'."""
    if not g:
        return None
    parts = []
    if g["sales_yoy"] is not None:
        parts.append(f"sales {g['sales_yoy']:+.0f}%")
    if g["turned"] == "profit":
        parts.append("turned profitable")
    elif g["turned"] == "loss":
        parts.append("slipped into loss")
    elif g["pat_yoy"] is not None:
        parts.append(f"profit {g['pat_yoy']:+.0f}%")
    if not parts:
        return None
    text = ", ".join(parts) + " vs last year"
    return text[0].upper() + text[1:]
