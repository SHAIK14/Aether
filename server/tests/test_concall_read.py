from app.application.services.concall_read import clean, read_transcript

FILLER = "The operator welcomed everyone to the call and read the usual housekeeping notes. " * 60

CALL = FILLER + (
    "Analyst: Would there be any upgrade in guidance for FY27 in terms of revenue, given 26% growth? "
    "Sir, in terms of guidance that we had given for FY27 earlier, around INR 13,000 crores of standalone revenue. "
    "You mentioned just now that order inflows of nearly INR 50,000 crore are expected in the coming year. "
    "Manoj Jain: So total INR 25,000 crores without QRSAM, which was our guidance, we are sticking to that. "
    "The order book position as on 01/10/2026 is INR 68,717 crores. "
    "Bharat Electronics Limited November 03, 202 6 Page 3 of 32 Our capex for the year will be around INR 1,200 crores. "
    "This call may contain forward-looking statements and actual results may differ materially by 10%. "
    "We expect EBITDA margin of 27% for the full year. "
    "It was a pleasant day and the weather in Bengaluru was fine for the whole team that joined us. "
)


def test_picks_management_statements_with_numbers():
    r = read_transcript(CALL)
    assert r["status"] == "ok"
    texts = [h["text"] for h in r["highlights"]]
    topics = [h["topic"] for h in r["highlights"]]
    assert any("sticking to that" in t for t in texts)
    assert "order_book" in topics and "capacity" in topics
    # "We expect ... margin of 27%" is forward guidance, so it files under guidance.
    assert any("margin of 27%" in t for t in texts)
    assert r["order_book_cr"] == 68717.0
    # Analyst questions, boilerplate and sentences without a figure are left out.
    assert not any(t.endswith("?") for t in texts)
    assert not any("differ materially" in t for t in texts)
    assert not any("weather" in t for t in texts)
    # Analysts' own remarks are not management's words.
    assert not any(t.startswith("Sir,") or "You mentioned" in t for t in texts)


def test_page_furniture_removed():
    assert "Page 3 of 32" not in clean(CALL)
    assert "Bharat Electronics Limited November" not in clean(CALL)


def test_cover_letter_is_thin():
    r = read_transcript("Please find enclosed the transcript of the earnings call held on 12 November 2026.")
    assert r == {"status": "thin", "highlights": [], "order_book_cr": None}
    assert read_transcript(None)["status"] == "thin"


def test_remaining_analyst_and_header_leaks():
    call = FILLER + (
        "You earlier guided that we should reach around INR 900 crores of revenue this year in Africa. "
        "Our capex this year is planned at about INR 150 crores for the new unit. "
    )
    texts = [h["text"] for h in read_transcript(call)["highlights"]]
    assert texts == ["Our capex this year is planned at about INR 150 crores for the new unit."]
    assert clean("capex is in the range Hi-Tech Pipes Limited November 06, 2026 of around INR150 crores") == (
        "capex is in the range of around INR150 crores"
    )


def test_order_book_is_the_total_not_a_part():
    call = FILLER + (
        "Our international order book stood at INR 927 crores as of September 30, 2026. "
        "Including these orders, our overall order book visibility stands at approximately INR 2,698 crores. "
    )
    assert read_transcript(call)["order_book_cr"] == 2698.0


def test_header_spanning_lines_is_removed():
    raw = "Data Patterns (India) Limited\nNovember 09, 2026\n: Revenue from operations stood at INR133 crores."
    assert "Limited" not in clean(raw)
