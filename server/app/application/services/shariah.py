"""Shariah screening rules. Pure functions, no DB.

Two published standards are evaluated side by side:

TASIS -- the screen behind NSE's Nifty Shariah indices (NSE Indices
"Methodology Document of NIFTY Shariah Indices"):
  * interest-based debt <= 25% of total assets
  * interest income + 7.5% of interest-based investments <= 3% of total income
  * receivables + cash and bank balances <= 90% of total assets

AAOIFI Shariah Standard No. 21:
  * interest-bearing debt < 30% of market capitalisation
  * interest-bearing deposits and securities < 30% of market capitalisation
  * non-permissible income < 5% of total income

The business screen (config/shariah_business_screen.csv) follows the TASIS
list: conventional finance, alcohol, tobacco, entertainment, hotels, gambling.

This is a screening aid built from vendor statements, not a fatwa. Approximations:
"Total Debt" includes lease liabilities; short-term investments stand in for
interest-based investments; total income = revenue + interest income.
"""

from __future__ import annotations

from dataclasses import dataclass

COMPLIANT = "compliant"
NON_COMPLIANT = "non_compliant"
DOUBTFUL = "doubtful"

TASIS_DEBT_MAX = 25.0
TASIS_INTEREST_MAX = 3.0
TASIS_INVESTMENT_RETURN = 0.075
TASIS_LIQUID_MAX = 90.0
AAOIFI_DEBT_MAX = 30.0
AAOIFI_CASH_MAX = 30.0
AAOIFI_INCOME_MAX = 5.0


@dataclass(frozen=True, slots=True)
class Rule:
    key: str
    label: str
    value: float | None  # percent; None = input missing
    limit: float
    inclusive: bool  # True: pass when value <= limit; False: value < limit

    @property
    def passed(self) -> bool | None:
        if self.value is None:
            return None
        return self.value <= self.limit if self.inclusive else self.value < self.limit


@dataclass(frozen=True, slots=True)
class Inputs:
    total_debt: float | None
    total_assets: float | None
    cash: float | None
    receivables: float | None
    interest_income: float | None
    st_investments: float | None
    sales: float | None
    market_cap: float | None


def _pct(num: float | None, den: float | None) -> float | None:
    if num is None or den is None or den <= 0:
        return None
    return num / den * 100.0


def _total_income(i: Inputs) -> float | None:
    if i.sales is None or i.interest_income is None:
        return None
    return i.sales + i.interest_income


def _investments(i: Inputs) -> float | None:
    """Short-term investments. Yahoo omits the line when a company has none, so
    a missing value reads as zero -- but only when the same statement did give
    us receivables or interest income, i.e. we know these lines were fetched."""
    if i.st_investments is not None:
        return i.st_investments
    return 0.0 if (i.receivables is not None or i.interest_income is not None) else None


def tasis_rules(i: Inputs) -> list[Rule]:
    inv = _investments(i)
    interest = (
        i.interest_income + TASIS_INVESTMENT_RETURN * inv
        if i.interest_income is not None and inv is not None
        else None
    )
    liquid = i.receivables + i.cash if i.receivables is not None and i.cash is not None else None
    return [
        Rule("tasis_debt", "Interest-based debt ÷ total assets", _pct(i.total_debt, i.total_assets), TASIS_DEBT_MAX, True),
        Rule(
            "tasis_interest",
            "Interest income + 7.5% of interest-based investments ÷ total income",
            _pct(interest, _total_income(i)),
            TASIS_INTEREST_MAX,
            True,
        ),
        Rule("tasis_liquid", "Receivables + cash ÷ total assets", _pct(liquid, i.total_assets), TASIS_LIQUID_MAX, True),
    ]


def aaoifi_rules(i: Inputs) -> list[Rule]:
    inv = _investments(i)
    cash_inv = i.cash + inv if i.cash is not None and inv is not None else None
    return [
        Rule("aaoifi_debt", "Interest-bearing debt ÷ market cap", _pct(i.total_debt, i.market_cap), AAOIFI_DEBT_MAX, False),
        Rule(
            "aaoifi_cash",
            "Cash + interest-bearing securities ÷ market cap",
            _pct(cash_inv, i.market_cap),
            AAOIFI_CASH_MAX,
            False,
        ),
        Rule(
            "aaoifi_income",
            "Interest income ÷ total income",
            _pct(i.interest_income, _total_income(i)),
            AAOIFI_INCOME_MAX,
            False,
        ),
    ]


def verdict(business_status: str, rules: list[Rule]) -> str:
    """Any failed screen -> non-compliant. Otherwise an ambiguous business or a
    missing input -> doubtful. Only a clean pass on everything is compliant."""
    if business_status == NON_COMPLIANT or any(r.passed is False for r in rules):
        return NON_COMPLIANT
    if business_status == DOUBTFUL or any(r.passed is None for r in rules):
        return DOUBTFUL
    return COMPLIANT


def business_screen(
    symbol: str,
    sector: str | None,
    industry: str | None,
    table: dict[tuple[str, str], tuple[str, str]],
) -> tuple[str, str | None]:
    """(status, reason). Lookup order: symbol override, industry, sector."""
    for level, name in (("symbol", symbol), ("industry", industry), ("sector", sector)):
        if name and (hit := table.get((level, name.strip().lower()))):
            return hit
    if not industry:
        return DOUBTFUL, "Industry not mapped yet"
    return COMPLIANT, None
