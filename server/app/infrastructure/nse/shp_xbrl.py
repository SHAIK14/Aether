"""Parse NSE Shareholding Pattern (SHP) XBRL — in-bse-shp taxonomy.

Different shape from xbrl.py (financial results): SHP repeats the SAME fact
tag once per shareholder category via a dimensional context
(`in-bse-shp:CategoryOfShareholdersAxis`). The category lives on the
*context*, not the tag name — so contexts must be resolved to a category
member before any value can be picked, or every category collapses into
whichever one happens to appear first in the file.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

_PCT_TAG = "ShareholdingAsAPercentageOfTotalNumberOfShares"
_HOLDER_COUNT_TAG = "NumberOfShareholders"

_PROMOTER_MEMBER = "ShareholdingOfPromoterAndPromoterGroupMember"
_DII_MEMBER = "InstitutionsDomesticMember"
_FII_MEMBER = "InstitutionsForeignMember"
_PUBLIC_MEMBER = "PublicShareholdingMember"
_NON_INST_MEMBER = "NonInstitutionsMember"

# The in-bse-shp taxonomy has two shapes in the wild: newer filings report
# these as single aggregate members (_FII_MEMBER/_DII_MEMBER, matching the
# pct tags above); older filings only break "Institutions" down into finer
# sub-categories with no aggregate FII/DII member at all. Prefer the
# aggregate when present (avoids double-counting); fall back to summing the
# sub-categories only when the aggregate is genuinely absent.
_FII_HOLDER_COMPONENTS = ["InstitutionsForeignPortfolioInvestorMember", "ForeignVentureCapitalInvestorsMember"]
_DII_HOLDER_COMPONENTS = [
    "MutualFundsOrUtiMember",
    "VentureCapitalFundsMember",
    "AlternativeInvestmentFundsMember",
    "FinancialInstitutionOrBanksMember",
    "InsuranceCompaniesMember",
    "ProvidentFundsOrPensionFundsMember",
    "OtherInstitutionsMember",
]

_PLEDGE_FLAG_TAG = "WhetherAnySharesHeldByPromotersAreEncumberedUnderPledgedForPromoterAndPromoterGroup"
# Dimensioned the same way as _PCT_TAG: value under the promoter category
# context is "% of promoter's own holding that is pledged" (the number
# trackers usually headline, e.g. Screener's "Pledged percentage").
_PLEDGE_PCT_TAG = "EncumberedShareUnderPledgedAsPercentageOfTotalNumberOfShares"


@dataclass(frozen=True, slots=True)
class ParsedShp:
    promoter_pct: Decimal | None
    fii_pct: Decimal | None
    dii_pct: Decimal | None
    public_pct: Decimal | None
    non_institutions_pct: Decimal | None
    promoter_pledge_pct: Decimal | None
    has_pledge: bool | None
    fii_holder_count: int | None
    dii_holder_count: int | None


class ShpXbrlError(RuntimeError):
    pass


def _local(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[-1]
    return tag.split(":")[-1]


def _decimal(text: str | None) -> Decimal | None:
    if not text:
        return None
    text = text.strip()
    if not text or text in {"NA", "N.A.", "-"}:
        return None
    try:
        return Decimal(text.replace(",", ""))
    except InvalidOperation:
        return None


def _context_category(root: ET.Element) -> dict[str, str]:
    """contextRef -> shareholder-category member (local name) for dimensional contexts."""
    out: dict[str, str] = {}
    for ctx in root.iter():
        if _local(ctx.tag) != "context":
            continue
        cid = ctx.attrib.get("id")
        if not cid:
            continue
        for em in ctx.iter():
            if _local(em.tag) == "explicitMember":
                member = _local((em.text or "").strip())
                if member:
                    out[cid] = member
                break
    return out


def parse_shp_xbrl(xml_text: str) -> ParsedShp:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise ShpXbrlError(f"SHP XBRL not valid XML: {exc}") from exc

    ctx_category = _context_category(root)

    by_category: dict[str, dict[str, Decimal]] = {}
    main_facts: dict[str, str] = {}

    for el in root.iter():
        ctx = el.attrib.get("contextRef")
        if not ctx:
            continue
        text = (el.text or "").strip()
        if not text:
            continue
        name = _local(el.tag)
        category = ctx_category.get(ctx)
        if category:
            val = _decimal(text)
            if val is not None:
                # First hit per (tag, category) wins — filings occasionally
                # repeat a fact across near-duplicate contexts for the same
                # category; the first is the primary one.
                by_category.setdefault(name, {}).setdefault(category, val)
        elif ctx == "MainI":
            main_facts.setdefault(name, text)

    def pct_for(member: str) -> Decimal | None:
        return by_category.get(_PCT_TAG, {}).get(member)

    has_pledge: bool | None = None
    flag_raw = main_facts.get(_PLEDGE_FLAG_TAG)
    if flag_raw is not None:
        has_pledge = flag_raw.strip().lower() == "true"

    pledge_pct = by_category.get(_PLEDGE_PCT_TAG, {}).get(_PROMOTER_MEMBER)

    def holder_count(aggregate_member: str, component_members: list[str]) -> int | None:
        counts = by_category.get(_HOLDER_COUNT_TAG, {})
        if aggregate_member in counts:
            return int(counts[aggregate_member])
        present = [counts[m] for m in component_members if m in counts]
        return int(sum(present)) if present else None

    return ParsedShp(
        promoter_pct=pct_for(_PROMOTER_MEMBER),
        fii_pct=pct_for(_FII_MEMBER),
        dii_pct=pct_for(_DII_MEMBER),
        public_pct=pct_for(_PUBLIC_MEMBER),
        non_institutions_pct=pct_for(_NON_INST_MEMBER),
        promoter_pledge_pct=pledge_pct,
        has_pledge=has_pledge,
        fii_holder_count=holder_count(_FII_MEMBER, _FII_HOLDER_COMPONENTS),
        dii_holder_count=holder_count(_DII_MEMBER, _DII_HOLDER_COMPONENTS),
    )
