from datetime import date, datetime

from app.application.services.data_health import IST, evaluate, expected_session

NOW = datetime(2026, 11, 17, 10, 0, tzinfo=IST)  # Tuesday morning
D = date(2026, 11, 16)
FRESH = {
    "prices": D, "metrics": D, "signal_history": D, "index_prices": D, "sector_index": D,
    "stock_events": D, "fii": D, "fno": D, "deals": D, "catalysts": D, "news": date(2026, 11, 17),
    "documents": D, "insider": D, "unloaded_results": 25, "unread_transcripts": 0,
}


def problems(latest):
    return {c["key"]: c["message"] for c in evaluate(latest, NOW) if not c["ok"]}


def test_expected_session():
    assert expected_session(NOW) == D
    assert expected_session(datetime(2026, 11, 17, 22, 0, tzinfo=IST)) == date(2026, 11, 17)
    assert expected_session(datetime(2026, 11, 16, 9, 0, tzinfo=IST)) == date(2026, 11, 13)  # Monday -> Friday


def test_all_fresh_is_clean():
    assert problems(FRESH) == {}


def test_each_kind_of_gap_is_named():
    assert "prices" in problems({**FRESH, "prices": date(2026, 11, 10)})
    assert problems({**FRESH, "metrics": date(2026, 11, 13)}) == {
        "metrics": "stops at 2026-11-13 but prices go to 2026-11-16"
    }
    assert problems({**FRESH, "insider": date(2026, 11, 3)}) == {"insider": "nothing new since 2026-11-03"}
    assert "news" in problems({**FRESH, "news": date(2026, 11, 13)})
    assert "results" in problems({**FRESH, "unloaded_results": 885})
    assert "transcripts" in problems({**FRESH, "unread_transcripts": 400})


def test_a_table_that_never_loaded_is_a_problem():
    assert "catalysts" in problems({**FRESH, "catalysts": None})
