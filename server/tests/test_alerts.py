"""Server-side chart alerts: when they fire, and that stale prices never fire a new alert."""

from app.application.services.alert_service import Price, evaluate

NOW_MS = 1_795_100_000_000
TODAY = NOW_MS // 1000


def _alert(kind, value, symbol="TCS", active=True, created=NOW_MS - 60_000):
    return {"id": "a1", "symbol": symbol, "kind": kind, "value": value, "active": active, "createdAt": created}


def test_above_fires_and_deactivates():
    out, fired = evaluate([_alert("above", 2300)], {"TCS": Price(2342.7, -1.5, TODAY)}, NOW_MS)
    assert len(fired) == 1
    assert out[0]["active"] is False and out[0]["triggeredPrice"] == 2342.7 and out[0]["triggeredAt"] == NOW_MS


def test_below_and_change_rules():
    p = {"TCS": Price(2342.7, -3.2, TODAY)}
    assert evaluate([_alert("below", 2300)], p, NOW_MS)[1] == []
    assert len(evaluate([_alert("changeDown", 3)], p, NOW_MS)[1]) == 1
    assert evaluate([_alert("changeUp", 3)], p, NOW_MS)[1] == []


def test_inactive_and_unknown_symbol_are_left_alone():
    alerts = [_alert("above", 1, active=False), _alert("above", 1, symbol="NOPE")]
    out, fired = evaluate(alerts, {"TCS": Price(2342.7, 0, TODAY)}, NOW_MS)
    assert fired == [] and out == alerts


def test_stale_price_does_not_fire_new_alert():
    stale = Price(2342.7, 0, TODAY - 3 * 86400)
    assert evaluate([_alert("above", 2300)], {"TCS": stale}, NOW_MS)[1] == []
