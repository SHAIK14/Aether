from app.application.services.results_season_service import grade


def test_grades():
    assert grade(130, 100, 140, 100)[0] == "Blockbuster"
    assert grade(115, 100, 112, 100)[0] == "Good"
    assert grade(105, 100, 103, 100)[0] == "Steady"
    assert grade(110, 100, 90, 100)[0] == "Mixed"
    assert grade(90, 100, 80, 100)[0] == "Weak"
    assert grade(100, 100, 5, -3)[0] == "Turnaround"
    assert grade(100, 100, -2, 5)[0] == "Weak"
    assert grade(None, 100, 5, 5)[0] is None
