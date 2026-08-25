"""Scan grammar: AND across groups, ALL/ANY inside. No DB."""

from decimal import Decimal

from app.application.services.scanner_service import ScanClause, ScanGroup, groups_match


def _row(**kw) -> dict:
    base = {
        "rs": 80,
        "above50": True,
        "above200": False,
        "stack": False,
        "mcap": Decimal("5000"),
        "close": Decimal("100"),
        "pct52": Decimal("-3"),
    }
    base.update(kw)
    return base


def test_empty_groups_match_everyone():
    assert groups_match([], _row(), {}) is True
    assert groups_match([ScanGroup(mode="all", clauses=[])], _row(), {}) is True


def test_all_inside_group_requires_every_clause():
    g = ScanGroup(
        mode="all",
        clauses=[ScanClause("rs_min", 70), ScanClause("above_sma200", True)],
    )
    assert groups_match([g], _row(above200=False), {}) is False
    assert groups_match([g], _row(above200=True), {}) is True


def test_any_inside_group_needs_one_clause():
    g = ScanGroup(
        mode="any",
        clauses=[ScanClause("rs_min", 90), ScanClause("above_sma50", True)],
    )
    assert groups_match([g], _row(rs=80, above50=True), {}) is True
    assert groups_match([g], _row(rs=80, above50=False), {}) is False


def test_and_across_groups():
    price = ScanGroup(mode="all", clauses=[ScanClause("rs_min", 80)])
    tape = ScanGroup(mode="all", clauses=[ScanClause("above_sma50", True)])
    assert groups_match([price, tape], _row(rs=85, above50=True), {}) is True
    assert groups_match([price, tape], _row(rs=85, above50=False), {}) is False
    assert groups_match([price, tape], _row(rs=40, above50=True), {}) is False


def test_ma_below_price_is_close_above_ma():
    g = ScanGroup(mode="all", clauses=[ScanClause("ma", "sma|50|below")])
    assert groups_match([g], _row(vs50=Decimal("2")), {}) is True
    assert groups_match([g], _row(vs50=Decimal("-1")), {}) is False


def test_ma_below_pct_band():
    g = ScanGroup(mode="all", clauses=[ScanClause("ma", "sma|50|below_pct|0|10")])
    assert groups_match([g], _row(vs50=Decimal("4")), {}) is True
    assert groups_match([g], _row(vs50=Decimal("15")), {}) is False


def test_blank_string_clause_is_ignored():
    g = ScanGroup(mode="all", clauses=[ScanClause("rs_min", 80), ScanClause("sector", "  ")])
    assert groups_match([g], _row(rs=80), {}) is True
