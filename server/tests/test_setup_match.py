from app.application.services.setup_match import matches


def test_leader_variants():
    base = dict(rs=85, pct_from_high=-4.0, above_sma50=True)
    assert matches(**base) == ["lead"]
    assert matches(**base, group_hot_pct=45.0) == ["lead_hot"]
    assert matches(**{**base, "rs": 93}) == ["lead_rs90"]
    assert matches(**base, burst_today=True) == ["burst_lead", "lead"]
    # Below its 50-day average it is not the tested setup.
    assert matches(**{**base, "above_sma50": False}) == []
    assert matches(rs=85, pct_from_high=-18.0, above_sma50=True) == []


def test_results_gap_and_turnaround():
    assert matches(rs=88, pct_from_high=-2.0, above_sma50=True, gap_today=True, results_recent=True)[0] == (
        "why_gap_results_lead"
    )
    assert matches(rs=60, pct_from_high=-15.0, above_sma50=True, gap_today=True, results_recent=True) == [
        "why_gap_results"
    ]
    assert matches(rs=30, pct_from_high=-45.0, above_sma50=False, burst_today=True, catalyst_recent=True) == [
        "turn_move_cat"
    ]
    assert matches(rs=30, pct_from_high=-12.0, above_sma50=True, burst_today=True) == ["burst_lowrs"]
    assert matches(rs=None, pct_from_high=None, above_sma50=True) == []
