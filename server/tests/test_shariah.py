"""Shariah screening rules. No DB."""

from app.application.services.shariah import (
    COMPLIANT,
    DOUBTFUL,
    NON_COMPLIANT,
    Inputs,
    aaoifi_rules,
    business_screen,
    tasis_rules,
    verdict,
)

CLEAN = Inputs(
    total_debt=100, total_assets=1000, cash=50, receivables=200,
    interest_income=5, st_investments=40, sales=1500, market_cap=5000,
)


def _with(**kw) -> Inputs:
    return Inputs(**{**{f: getattr(CLEAN, f) for f in CLEAN.__slots__}, **kw})


def test_clean_company_passes_both_standards():
    assert verdict(COMPLIANT, tasis_rules(CLEAN)) == COMPLIANT
    assert verdict(COMPLIANT, aaoifi_rules(CLEAN)) == COMPLIANT


def test_tasis_debt_limit_is_25pct_of_assets_inclusive():
    assert tasis_rules(_with(total_debt=250))[0].passed is True
    assert tasis_rules(_with(total_debt=251))[0].passed is False


def test_tasis_interest_adds_7_5pct_of_investments():
    # (5 + 0.075 * 40) / (1500 + 5) = 0.53%
    rule = tasis_rules(CLEAN)[1]
    assert abs(rule.value - 8 / 1505 * 100) < 1e-9
    assert tasis_rules(_with(interest_income=60))[1].passed is False


def test_tasis_liquidity_limit_is_90pct_of_assets():
    assert tasis_rules(_with(receivables=860, cash=50))[2].passed is False


def test_aaoifi_uses_market_cap_and_strict_limits():
    assert aaoifi_rules(_with(total_debt=1500))[0].passed is False  # exactly 30%
    assert aaoifi_rules(_with(total_debt=1499))[0].passed is True
    assert aaoifi_rules(_with(cash=1500, st_investments=100))[1].passed is False


def test_missing_input_is_doubtful_not_compliant():
    rules = tasis_rules(_with(interest_income=None))
    assert rules[1].passed is None
    assert verdict(COMPLIANT, rules) == DOUBTFUL
    # A failed screen outranks a missing one.
    assert verdict(COMPLIANT, tasis_rules(_with(interest_income=None, total_debt=900))) == NON_COMPLIANT


def test_business_screen_precedence_and_verdict():
    table = {
        ("sector", "banks"): (NON_COMPLIANT, "Conventional banking"),
        ("industry", "restaurants"): (DOUBTFUL, "May serve alcohol"),
        ("symbol", "itc"): (NON_COMPLIANT, "Tobacco"),
    }
    assert business_screen("HDFCBANK", "Banks", "Private Sector Bank", table)[0] == NON_COMPLIANT
    assert business_screen("ITC", "Diversified FMCG", "Diversified FMCG", table) == (NON_COMPLIANT, "Tobacco")
    assert business_screen("X", "Leisure Services", "Restaurants", table)[0] == DOUBTFUL
    assert business_screen("TCS", "IT - Software", "Computers - Software & Consulting", table) == (COMPLIANT, None)
    assert business_screen("NEW", None, None, table)[0] == DOUBTFUL
    assert verdict(NON_COMPLIANT, tasis_rules(CLEAN)) == NON_COMPLIANT
    assert verdict(DOUBTFUL, tasis_rules(CLEAN)) == DOUBTFUL


def test_missing_investment_line_is_zero_only_when_statement_was_fetched():
    fetched = _with(st_investments=None)
    assert aaoifi_rules(fetched)[1].value == 50 / 5000 * 100
    never_fetched = _with(st_investments=None, receivables=None, interest_income=None)
    assert aaoifi_rules(never_fetched)[1].passed is None
