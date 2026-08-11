"""A/D line rebase + McClellan. Same functions the /breadth desk uses."""

from datetime import date
from decimal import Decimal

from app.application.services.market_breadth_service import (
    BreadthDay,
    _ema,
    _mcclellan,
    rebase_ad_line,
)


def _day(i: int, net: int, ad_line: int) -> BreadthDay:
    return BreadthDay(
        date=date(2026, 1, 1 + i),
        adv=max(net, 0),
        dec=max(-net, 0),
        unc=0,
        net=net,
        ad_line=ad_line,
        nh=0,
        nl=0,
        index_close=None,
        mcclellan=None,
    )


def test_ad_line_visible_window_starts_at_first_net():
    # Full tape nets: +10, -4, +6 → cumulative 10, 6, 12. Show last two days.
    visible = [_day(1, -4, 6), _day(2, 6, 12)]
    rebase_ad_line(visible)
    assert visible[0].ad_line == -4
    assert visible[1].ad_line == 2


def test_mcclellan_blank_until_39_observations():
    nets = [1] * 38
    out = _mcclellan(nets)
    assert len(out) == 38
    assert all(v is None for v in out)


def test_mcclellan_is_ema19_minus_ema39():
    nets = list(range(1, 50))
    out = _mcclellan(nets)
    assert out[37] is None
    e19 = _ema(nets, 19)
    e39 = _ema(nets, 39)
    expect = (Decimal(str(e19[38])) - Decimal(str(e39[38]))).quantize(Decimal("0.1"))
    assert out[38] == expect


def test_ema_seed_then_k():
    # span 3, k=0.5
    assert _ema([10, 20], 3) == [10.0, 15.0]
