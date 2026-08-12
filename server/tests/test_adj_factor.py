"""Bonus / split price factors — pure math, no DB."""

from decimal import Decimal

from app.application.services.adj_factor import price_factor_for_action


def test_bonus_1_for_1_halves_pre_ex_price():
    # 1:1 bonus → A=1 B=1 → B/(A+B) = 0.5
    f = price_factor_for_action(kind="bonus", ratio_num=1, ratio_den=1, face_from=None, face_to=None)
    assert f == Decimal("0.5")


def test_bonus_1_for_2():
    # 1 new for 2 held → A=1 B=2 → 2/3
    f = price_factor_for_action(kind="bonus", ratio_num=1, ratio_den=2, face_from=None, face_to=None)
    assert abs(f - Decimal("0.6666666667")) < Decimal("0.0000000001")


def test_split_face_10_to_2():
    f = price_factor_for_action(kind="split", ratio_num=None, ratio_den=None, face_from=10, face_to=2)
    assert f == Decimal("0.2")


def test_dividend_and_junk_skipped():
    assert (
        price_factor_for_action(kind="dividend", ratio_num=1, ratio_den=1, face_from=None, face_to=None)
        is None
    )
    assert (
        price_factor_for_action(kind="bonus", ratio_num=0, ratio_den=1, face_from=None, face_to=None)
        is None
    )
