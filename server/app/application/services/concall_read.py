"""What management said on the call, from the transcript text. No LLM.

Picks the sentences worth reading: management's own statements (not analyst
questions) on guidance, order book, capacity, margins and demand that carry a
number. Also reads the order-book figure when one is stated.

It selects and quotes; it never rewrites or summarises. A transcript that is
only a cover letter, or a scanned image, gives nothing (status "thin").
"""

from __future__ import annotations

import re

from app.application.services.catalyst_quality import order_value_cr

MIN_CHARS = 4000  # shorter than this is a cover letter, not a transcript
PER_TOPIC = 2
MAX_TOTAL = 8

# Order = the order shown on the page.
TOPICS: tuple[tuple[str, str, re.Pattern[str]], ...] = (
    ("guidance", "Guidance", re.compile(r"\bguidance\b|\bguid(?:e|ed|ing)\b|\boutlook\b|we (?:expect|aim|target|aspire)|our target", re.I)),
    ("order_book", "Order book", re.compile(r"order ?book|order inflows?|order backlog|order pipeline|bid pipeline|orders? in hand", re.I)),
    ("capacity", "Capacity and capex", re.compile(r"\bcapacity\b|\bcapex\b|capital expenditure|new plant|commission(?:ed|ing)|\butili[sz]ation\b|expansion", re.I)),
    ("margin", "Margins", re.compile(r"\bmargins?\b|\bebitda\b|operating leverage|pricing power|price hikes?", re.I)),
    ("demand", "Demand", re.compile(r"\bdemand\b|volume growth|revenue growth|top-?line growth|\bgrowth of\b|grow(?:th)? (?:by|at) ", re.I)),
)
TOPIC_LABELS = {k: label for k, label, _ in TOPICS}

_FORWARD = re.compile(
    r"\bexpect|\bguidance\b|\btarget|\bwill\b|\bplan(?:s|ned|ning)?\b|going forward|next (?:year|quarter|fiscal)|"
    r"\bby fy ?\d|\bfy ?\d{2,4}\b|second half|\bh2\b|full year|coming (?:quarters?|years?)|\bconfident\b|on track",
    re.I,
)
_FIGURE = re.compile(r"\d[\d,.]*\s*(?:%|per ?cent|crores?|cr\b|lakhs?|million|billion|mw\b|gw\b|tonnes?|mtpa|bps|basis points|x\b)", re.I)
_WE = re.compile(r"\b(?:we|our|us)\b", re.I)
# Page furniture that pypdf leaves inside sentences.
_MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December"
_FURNITURE = re.compile(
    r"\bPage \d+ of \d+\b|"
    rf"\b[A-Z][A-Za-z&.'()\- ]{{3,60}} (?:Limited|Ltd\.?) (?:{_MONTHS}) \d{{1,2}} ?, ?\d[\d ]{{3,4}}(?!\d)",
)
# Safe-harbour boilerplate and call logistics.
_BOILER = re.compile(
    r"forward[- ]looking statements?|safe harbou?r|\bdisclaimer\b|may differ materially|"
    r"good (?:morning|afternoon|evening)|thank you|next question|question[- ]and[- ]answer|hand(?:ing)? (?:it|the (?:call|conference)) over",
    re.I,
)
# An analyst speaking: addresses management, or refers to what "you" said.
_ANALYST = re.compile(
    r"\bsir\b|\bma'?am\b|\bmadam\b|my (?:first |second |next |last |other )?question|"
    r"\byou (?:earlier |also |just )?(?:mentioned|said|guided|indicated|spoke|talked|have|had|are|were|will|would|expect|see)\b|"
    r"\byour (?:guidance|commentary|outlook|view|sense|thoughts|order ?book|margins?|capacity|capex)\b|"
    r"could you|can you|would you|do you|are you|wanted to (?:know|understand|check|ask)|"
    r"just (?:to|wanted to) (?:clarify|understand|check)|thanks for (?:taking|the opportunity)|\bcongrat",
    re.I,
)
_ORDER_BOOK = re.compile(r"order ?book|order backlog|orders? in hand", re.I)


def clean(text: str | None) -> str:
    # Collapse line breaks first: page headers span lines in the raw text.
    t = re.sub(r"\s+", " ", text or "")
    t = _FURNITURE.sub(" ", t)
    return re.sub(r"\s+", " ", t).replace(" ,", ",").replace(" .", ".").replace(" :", ":").strip()


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.?!])\s+(?=[A-Z\"“])", text) if s.strip()]


def _score(s: str) -> int:
    score = 2  # has a figure (checked by the caller)
    if _FORWARD.search(s):
        score += 2
    if _WE.search(s):
        score += 1
    if 90 <= len(s) <= 260:
        score += 1
    return score


def read_transcript(raw: str | None) -> dict:
    """{'status': 'ok' | 'thin', 'highlights': [{topic, label, text}], 'order_book_cr'}"""
    text = clean(raw)
    if len(text) < MIN_CHARS:
        return {"status": "thin", "highlights": [], "order_book_cr": None}
    picked: dict[str, list[tuple[int, int, str]]] = {k: [] for k, _, _ in TOPICS}
    order_book = None
    for pos, s in enumerate(sentences(text)):
        if not 45 <= len(s) <= 340 or s.endswith("?") or _BOILER.search(s) or not _FIGURE.search(s):
            continue
        if _ANALYST.search(s):
            continue
        # A speaker label glued to the front ("Manoj Jain: So, ...") is kept; it says who spoke.
        for key, _, pattern in TOPICS:
            if pattern.search(s):
                picked[key].append((_score(s), -pos, s))
                break
        # Calls quote parts of the book too (exports, one segment); the total is the largest.
        if _ORDER_BOOK.search(s) and not re.search(r"inflow|pipeline|opportunit|target", s, re.I):
            value = order_value_cr(s)
            if value is not None and (order_book is None or value > order_book):
                order_book = value
    highlights: list[dict] = []
    for key, label, _ in TOPICS:
        best = sorted(picked[key], reverse=True)[:PER_TOPIC]
        # Back into the order they were said.
        for _, neg_pos, s in sorted(best, key=lambda x: -x[1]):
            highlights.append({"topic": key, "label": label, "text": s})
    highlights = highlights[:MAX_TOTAL]
    return {
        "status": "ok" if highlights else "thin",
        "highlights": highlights,
        "order_book_cr": order_book,
    }
