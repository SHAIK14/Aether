from app.application.services.ipo_service import ipo_state


def test_new_high_and_breakout():
    closes = [100, 120, 115, 110, 112, 111, 113, 114, 112, 115, 116, 118, 125]
    state, breakout, since = ipo_state(closes, 100)
    assert state == "New high" and breakout and since == 0


def test_basing_below_and_pullback():
    assert ipo_state([100, 130] + [120] * 12, 100)[0] == "Basing"
    assert ipo_state([100, 90, 85], 100)[0] == "Below listing"
    assert ipo_state([100, 200, 140], 100)[0] == "Pulled back"
