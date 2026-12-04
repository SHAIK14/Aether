"""Event types (docs/NEWS_ENGINE.md §9). Each type has a group, a default direction,
a base priority, what its size is measured against, and a short chart label."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class EventType:
    code: str
    group: str
    label: str
    direction: int = 0  # default: +1 good, -1 bad, 0 neutral or depends on facts
    base: int = 30  # base priority 0-100
    size_base: str | None = None  # "sales" | "mcap" | None
    mark: str = "•"  # chart marker text


_T = EventType
TYPES: dict[str, EventType] = {
    t.code: t
    for t in (
        # Earnings
        _T("results", "earnings", "Results", 0, 60, None, "R"),
        _T("results_date", "earnings", "Results date set", 0, 15, None, "D"),
        _T("results_delay", "earnings", "Results delayed", -1, 55, None, "!"),
        _T("auditor_qualification", "earnings", "Auditor qualification", -1, 65, None, "!"),
        _T("restatement", "earnings", "Restatement", -1, 60, None, "!"),
        _T("results_clarification", "earnings", "Clarification on results", 0, 30, None, "C"),
        # Guidance and calls
        _T("guidance", "guidance", "Guidance", 0, 55, None, "G"),
        _T("concall", "guidance", "Concall", 0, 35, None, "C"),
        _T("presentation", "guidance", "Investor presentation", 0, 25, None, "P"),
        _T("analyst_meet", "guidance", "Analyst meet", 0, 5, None, "·"),
        _T("business_update", "guidance", "Business update", 0, 40, None, "U"),
        # Business
        _T("order_win", "business", "Order win", 1, 50, "sales", "O"),
        _T("order_cancel", "business", "Order cancelled", -1, 55, "sales", "O"),
        _T("launch", "business", "Launch", 1, 30, None, "L"),
        _T("capacity", "business", "Capacity added", 1, 45, "sales", "K"),
        _T("capex", "business", "Capex approved", 1, 45, "mcap", "K"),
        _T("disruption", "business", "Disruption", -1, 60, None, "!"),
        _T("partnership", "business", "Partnership / JV", 1, 35, None, "J"),
        _T("approval", "business", "Approval / licence", 1, 50, None, "A"),
        _T("licence_loss", "business", "Licence withdrawn", -1, 60, None, "!"),
        _T("fda_observation", "business", "USFDA observation", -1, 60, None, "!"),
        # Corporate
        _T("acquisition", "corporate", "Acquisition", 1, 50, "mcap", "M"),
        _T("divestment", "corporate", "Divestment / sale", 0, 45, "mcap", "M"),
        _T("merger", "corporate", "Merger / demerger", 0, 50, None, "M"),
        _T("fund_raise", "corporate", "Fund raise", 0, 45, "mcap", "F"),
        _T("buyback", "corporate", "Buyback", 1, 55, "mcap", "B"),
        _T("dividend", "corporate", "Dividend", 1, 25, None, "₹"),
        _T("bonus_split", "corporate", "Bonus / split", 1, 45, None, "S"),
        _T("open_offer", "corporate", "Open offer / delisting", 1, 65, None, "M"),
        # Ownership
        _T("promoter_buy", "ownership", "Promoter bought", 1, 55, "mcap", "▲"),
        _T("promoter_sell", "ownership", "Promoter sold", -1, 55, "mcap", "▼"),
        _T("insider_buy", "ownership", "Insider bought", 1, 35, "mcap", "▲"),
        _T("insider_sell", "ownership", "Insider sold", -1, 30, "mcap", "▼"),
        _T("pledge_create", "ownership", "Pledge created", -1, 55, None, "P"),
        _T("pledge_release", "ownership", "Pledge released", 1, 45, None, "P"),
        _T("bulk_block", "ownership", "Bulk / block deal", 0, 40, "mcap", "$"),
        _T("stake_change", "ownership", "Stake change", 0, 30, None, "%"),
        # People
        _T("top_mgmt_change", "people", "CEO / MD / CFO change", 0, 55, None, "@"),
        _T("director_change", "people", "Director change", 0, 10, None, "·"),
        _T("auditor_resign", "people", "Auditor resigned", -1, 70, None, "!"),
        _T("kmp_change", "people", "KMP change", 0, 10, None, "·"),
        # Legal and regulatory
        _T("penalty", "legal", "Tax demand / penalty", -1, 35, "mcap", "§"),
        _T("court_order", "legal", "Court / tribunal order", 0, 40, None, "§"),
        _T("sebi_order", "legal", "SEBI order", -1, 55, None, "§"),
        _T("litigation", "legal", "Litigation", 0, 30, None, "§"),
        _T("insolvency", "legal", "Insolvency (CIRP)", -1, 45, None, "§"),
        _T("forensic_audit", "legal", "Forensic audit", -1, 65, None, "!"),
        _T("surveillance", "legal", "Surveillance (ASM/GSM)", -1, 45, None, "⚠"),
        _T("fno_ban", "legal", "F&O ban", -1, 40, None, "⚠"),
        # Credit
        _T("rating_up", "credit", "Rating upgrade", 1, 55, None, "↑"),
        _T("rating_down", "credit", "Rating downgrade", -1, 65, None, "↓"),
        _T("rating_action", "credit", "Credit rating", 0, 20, None, "r"),
        _T("default", "credit", "Default / payment delay", -1, 80, None, "!"),
        # Market
        _T("spurt_clarification", "market", "Price / volume clarification", 0, 25, None, "?"),
        _T("index_change", "market", "Index inclusion / exclusion", 0, 50, None, "I"),
        _T("fno_inclusion", "market", "F&O inclusion", 1, 50, None, "I"),
        _T("lockin_expiry", "market", "IPO lock-in ends", 0, 40, None, "⌛"),
        # Sector / macro (items that name no company)
        _T("sector_news", "sector", "Sector news", 0, 25, None, "◆"),
        _T("policy", "sector", "Policy / government", 0, 40, None, "◆"),
        # Other
        _T("board_meeting", "other", "Board meeting", 0, 15, None, "·"),
        _T("routine", "other", "Routine filing", 0, 0, None, "·"),
        _T("other", "other", "Other", 0, 15, None, "·"),
        _T("news", "other", "News", 0, 20, None, "n"),
    )
}

GROUPS = ["earnings", "guidance", "business", "corporate", "ownership", "people", "legal", "credit", "market", "sector", "other"]

# Several filings or trades of these on the same day are one story ("promoter sold 3 times").
DAY_GROUPED = {"promoter_buy", "promoter_sell", "insider_buy", "insider_sell", "bulk_block", "stake_change", "pledge_create", "pledge_release"}


def get(code: str) -> EventType:
    return TYPES.get(code) or TYPES["other"]
