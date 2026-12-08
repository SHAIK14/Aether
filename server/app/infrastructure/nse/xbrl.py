"""Parse NSE financial-results XBRL (in-bse-fin / Integrated Filing tags)."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Iterable

from app.infrastructure.yahoo import inr_to_cr, _num

_SALES = ("RevenueFromOperations", "Revenue", "IncomeFromOperations")
_OP = (
    "ProfitFromOperationsBeforeOtherIncomeFinanceCostsAndExceptionalItems",
    "ProfitBeforeExceptionalItemsAndTax",
    "ProfitBeforeInterestAndTax",
)
_PAT = (
    "ProfitOrLossAttributableToOwnersOfParent",
    "ProfitLossForPeriod",
    "ProfitLossForPeriodFromContinuingOperations",
)
_EPS_B = (
    "BasicEarningsLossPerShareFromContinuingAndDiscontinuedOperations",
    "BasicEarningsLossPerShareFromContinuingOperations",
    "BasicEarningsLossPerShare",
)
_EPS_D = (
    "DilutedEarningsLossPerShareFromContinuingAndDiscontinuedOperations",
    "DilutedEarningsLossPerShareFromContinuingOperations",
    "DilutedEarningsLossPerShare",
)
_EQUITY = ("EquityShareCapital", "EquityAttributableToOwnersOfParent")
_DEBT = ("Borrowings", "TotalBorrowings", "NonCurrentBorrowings")


@dataclass(frozen=True, slots=True)
class ParsedXbrl:
    sales_cr: Decimal | None
    operating_profit_cr: Decimal | None
    pat_cr: Decimal | None
    eps_basic: Decimal | None
    eps_diluted: Decimal | None
    equity_cr: Decimal | None
    total_debt_cr: Decimal | None
    # Length of the period the P&L figures cover, from the context's start and end dates
    # (None when the file gives no dates). Integrated filings for some companies carry only
    # half-year figures under OneD; a "quarter" over ~100 days is not a quarter.
    period_days: int | None = None


def _local(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[-1]
    return tag.split(":")[-1]


def _contexts(root: ET.Element) -> set[str]:
    """Prefer current-period duration contexts (OneD / Instant OneI for BS)."""
    found: set[str] = set()
    for el in root.iter():
        ref = el.attrib.get("contextRef")
        if ref:
            found.add(ref)
    prefer = {c for c in found if c in {"OneD", "OneI"} or c.endswith("_OneD") or "OneD" in c}
    return prefer or found


def _facts(root: ET.Element, wanted_ctx: set[str]) -> dict[str, Decimal]:
    out: dict[str, Decimal] = {}
    for el in root.iter():
        ctx = el.attrib.get("contextRef")
        if not ctx or ctx not in wanted_ctx:
            continue
        text = (el.text or "").strip()
        if not text or text in {"NA", "N.A.", "-"}:
            continue
        try:
            val = Decimal(text.replace(",", ""))
        except InvalidOperation:
            continue
        name = _local(el.tag)
        # First OneD hit wins; don't overwrite with emptier later aliases
        out.setdefault(name, val)
    return out


def _pick(facts: dict[str, Decimal], names: Iterable[str], *, money: bool) -> Decimal | None:
    picked: list[Decimal] = []
    for name in names:
        if name not in facts:
            continue
        raw = facts[name]
        val = inr_to_cr(raw) if money else _num(raw)
        if val is None:
            continue
        if val != 0:
            return val
        picked.append(val)
    return picked[0] if picked else None


def _duration_days(root: ET.Element, wanted: set[str]) -> int | None:
    """Days covered by the main duration context (OneD when present)."""
    from datetime import date as _date

    best: int | None = None
    for c in root.iter():
        if not c.tag.endswith("}context") and c.tag != "context":
            continue
        cid = c.attrib.get("id")
        if cid not in wanted:
            continue
        start = next((e.text for e in c.iter() if e.tag.endswith("startDate")), None)
        end = next((e.text for e in c.iter() if e.tag.endswith("endDate")), None)
        if not start or not end:
            continue
        try:
            days = (_date.fromisoformat(end.strip()) - _date.fromisoformat(start.strip())).days + 1
        except ValueError:
            continue
        if cid == "OneD":
            return days
        best = days if best is None else min(best, days)
    return best


def parse_financial_xbrl(xml_text: str) -> ParsedXbrl:
    root = ET.fromstring(xml_text)
    ctx = _contexts(root)
    facts = _facts(root, ctx)
    return ParsedXbrl(
        period_days=_duration_days(root, ctx),
        sales_cr=_pick(facts, _SALES, money=True),
        operating_profit_cr=_pick(facts, _OP, money=True),
        pat_cr=_pick(facts, _PAT, money=True),
        eps_basic=_pick(facts, _EPS_B, money=False),
        eps_diluted=_pick(facts, _EPS_D, money=False),
        equity_cr=_pick(facts, _EQUITY, money=True),
        total_debt_cr=_pick(facts, _DEBT, money=True),
    )
