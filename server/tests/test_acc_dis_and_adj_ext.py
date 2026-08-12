"""Acc/Dis proxy + extended adj factors."""

from decimal import Decimal

from app.application.services.acc_dis import acc_dis_from_series
from app.application.services.adj_factor import parse_rights_issue_price, price_factor_for_action


def test_acc_dis_heavy_up_volume_is_a():
    closes = [100.0 + i for i in range(70)]
    vols = [1000] * 70
    letter, ratio = acc_dis_from_series(closes, vols)
    assert letter == "A"
    assert ratio is not None and ratio >= Decimal("0.62")


def test_acc_dis_needs_66_bars():
    letter, ratio = acc_dis_from_series([100.0] * 60, [1] * 60)
    assert letter is None and ratio is None


def test_dividend_factor():
    f = price_factor_for_action(
        kind="dividend",
        ratio_num=None,
        ratio_den=None,
        face_from=None,
        face_to=None,
        cash_amount=10,
        prev_close=100,
    )
    assert f == Decimal("0.9")


def test_rights_terp_factor():
    # 1:1 rights at issue 50, cum close 100 → TERP = (100+50)/2 = 75 → factor 0.75
    f = price_factor_for_action(
        kind="rights",
        ratio_num=1,
        ratio_den=1,
        face_from=None,
        face_to=None,
        issue_price=50,
        prev_close=100,
    )
    assert f == Decimal("0.75")


def test_parse_rights_premium():
    assert parse_rights_issue_price("Rights 1:10 @ Premium Rs 193/-") == Decimal("203.0000")


def test_bonus_still_works():
    f = price_factor_for_action(kind="bonus", ratio_num=1, ratio_den=1, face_from=None, face_to=None)
    assert f == Decimal("0.5")
