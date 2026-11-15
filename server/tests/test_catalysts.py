"""Catalyst tagging. No DB, no network."""

from app.application.services.catalysts import clean_title, tag_announcement, to_rows


def test_nse_category_decides_the_tag():
    assert tag_announcement("Bagging/Receiving of orders/contracts", "") == "order"
    assert tag_announcement("Capacity addition", "") == "capex"
    assert tag_announcement("Credit Rating- Revision", "") == "rating"
    assert tag_announcement("Resignation of Statutory Auditor", "") == "auditor"


def test_routine_filings_are_dropped():
    assert tag_announcement("Copy of Newspaper Publication", "order received") is None
    assert tag_announcement("Trading Window", "") is None
    assert tag_announcement("Analysts/Institutional Investor Meet/Con. Call Updates", "") is None
    assert tag_announcement("General Updates", "Intimation of loss of share certificate") is None


def test_generic_categories_fall_back_to_keywords():
    assert tag_announcement("General Updates", "Company has received a Letter of Award worth Rs 400 Cr") == "order"
    assert tag_announcement("Updates", "Commissioning of new plant at Dahej") == "capex"
    assert tag_announcement("Press Release", "Company announces acquisition of XYZ Ltd") == "acquisition"
    assert tag_announcement("Press Release", "Company celebrates its foundation day") == "press"
    assert tag_announcement("General Updates", "USFDA approval for generic drug") == "approval"


def test_board_meeting_outcome_only_counts_for_results_and_capital_actions():
    assert tag_announcement("Outcome of Board Meeting", "Unaudited financial results for the quarter ended") == "results"
    assert tag_announcement("Outcome of Board Meeting", "Board approved expansion of the Pune unit") is None
    assert tag_announcement("Outcome of Board Meeting", "Appointment of company secretary") is None


def test_title_drops_exchange_boilerplate():
    assert clean_title("ABC Limited has informed the Exchange about receipt of order worth Rs 50 Cr", "x") == (
        "Receipt of order worth Rs 50 Cr"
    )
    assert clean_title("", "Credit Rating") == "Credit Rating"


def test_rows_skip_unknown_symbols_and_dedupe_on_seq_id():
    raw = [
        {"symbol": "ABC", "desc": "Capacity addition", "an_dt": "13-Nov-2026 18:01:02", "seq_id": 7, "attchmntText": "x"},
        {"symbol": "ABC", "desc": "Capacity addition", "an_dt": "13-Nov-2026 18:01:02", "seq_id": 7, "attchmntText": "x"},
        {"symbol": "NOPE", "desc": "Capacity addition", "an_dt": "13-Nov-2026 18:01:02", "seq_id": 8},
        {"symbol": "ABC", "desc": "Capacity addition", "an_dt": "garbage", "seq_id": 9},
    ]
    rows = to_rows(raw, {"ABC": "sid-1"})
    assert len(rows) == 1 and rows[0]["tag"] == "capex" and rows[0]["event_date"].isoformat() == "2026-11-13"
