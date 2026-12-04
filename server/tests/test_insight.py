"""Insight layers: the maths that must never cheat (no numbers before they were public)."""

from datetime import date, datetime, timedelta, timezone

from app.application.services.insight.context import (
    assign_announcements,
    grade_quarters,
    legal_deadline,
    pick_quarters,
    reaction_index,
)
from app.application.services.insight.moves import fit_betas, split
from app.application.services.insight.peers import biggest_rise, joined_day, lead_lag
from app.application.services.insight.story import Ev, build_nodes, threads
from app.application.services.insight.valuation import MIN_HISTORY, pe_rank_series

IST = timezone(timedelta(hours=5, minutes=30))


def _q(rows):
    qs = pick_quarters(rows)
    grade_quarters(qs)
    return qs


def test_pick_prefers_nse_and_yoy_compares_same_source():
    rows = [
        (date(2025, 6, 30), "yahoo", 100.0, 10.0, None),
        (date(2025, 6, 30), "bse", 110.0, 12.0, None),
        (date(2026, 6, 30), "nse", 999.0, 99.0, None),
        (date(2026, 6, 30), "bse", 132.0, 15.0, None),
    ]
    q = _q(rows)[-1]
    assert q.sales == 999.0  # NSE shown
    assert round(q.sales_yoy, 1) == 20.0 and round(q.pat_yoy, 1) == 25.0  # BSE vs BSE


def test_grades_and_acceleration():
    rows = []
    for y, pat in [(2024, 100.0), (2025, 110.0)]:
        rows.append((date(y, 6, 30), "bse", 1000.0, pat, None))
        rows.append((date(y, 9, 30), "bse", 1000.0, pat, None))
    rows.append((date(2025, 12, 31), "bse", 900.0, -5.0, None))
    qs = _q(rows)
    assert round(qs[2].pat_yoy, 6) == 10.0 and round(qs[3].pat_yoy, 6) == 10.0 and qs[3].accelerating is False
    assert qs[2].grade == "good"
    assert qs[-1].grade == "weak"  # a loss


def test_announcement_uses_filing_else_deadline():
    qs = pick_quarters([(date(2026, 6, 30), "bse", 1.0, 1.0, None), (date(2026, 9, 30), "bse", 1.0, 1.0, None)])
    filed = datetime(2026, 8, 12, 17, 5, tzinfo=IST)
    assign_announcements(qs, [datetime(2026, 5, 10, tzinfo=IST), filed])
    assert qs[0].announced == date(2026, 8, 12) and not qs[0].estimated
    assert qs[1].announced == legal_deadline(date(2026, 9, 30)) and qs[1].estimated
    assert legal_deadline(date(2026, 3, 31)) == date(2026, 5, 30)


def test_reaction_after_close_counts_from_next_session():
    days = [date(2026, 8, 11), date(2026, 8, 12), date(2026, 8, 13)]
    assert reaction_index(days, date(2026, 8, 12), datetime(2026, 8, 12, 11, 0, tzinfo=IST)) == 1
    assert reaction_index(days, date(2026, 8, 12), datetime(2026, 8, 12, 16, 0, tzinfo=IST)) == 2
    assert reaction_index(days, date(2026, 8, 13), datetime(2026, 8, 13, 18, 0, tzinfo=IST)) is None


def test_pe_rank_uses_only_the_past():
    series = [(i, float(i)) for i in range(MIN_HISTORY + 5)]
    ranked = pe_rank_series(series)
    assert ranked[MIN_HISTORY - 1][2] is None
    assert ranked[MIN_HISTORY][2] == 100.0  # highest so far, ranked against earlier days only
    falling = pe_rank_series([(i, float(-i)) for i in range(MIN_HISTORY + 2)])
    assert falling[-1][2] == 0.0


def test_move_split_adds_up_and_betas_recovered():
    rows = []
    for i in range(200):
        m = ((i * 7) % 11 - 5) / 2
        x = ((i * 3) % 7 - 3) / 3
        rows.append((1.5 * m + 0.5 * x, m, x))
    bm, bs = fit_betas(rows)
    assert abs(bm - 1.5) < 1e-6 and abs(bs - 0.5) < 1e-6
    parts = split(3.0, 1.0, 2.0, 1.2, 0.8)
    assert abs(sum(parts.values()) - 3.0) < 1e-9 and abs(parts["sector"] - 0.8) < 1e-9


def test_story_threads_join_within_two_weeks():
    evs = [
        Ev(date(2026, 1, 1), "results", "R", "results"),
        Ev(date(2026, 1, 1), "price", "G", "gap"),
        Ev(date(2026, 1, 10), "money", "I", "promoter buy"),
        Ev(date(2026, 3, 1), "news", "O", "order"),
    ]
    nodes = build_nodes(evs)
    assert len(nodes) == 3 and nodes[0].row == "results" and len(nodes[0].events) == 2
    assert [len(t) for t in threads(nodes)] == [2, 1]


def test_leader_maths():
    assert biggest_rise([100, 90, 95, 120, 110]) == (1, 3, (120 / 90 - 1) * 100)
    assert joined_day([1.0, 4.0, 6.0, 8.0]) == 1 and joined_day([0.0, -1.0]) is None
    stock = [((i * 5) % 9 - 4) / 2 for i in range(100)]
    industry = [0.0] + stock[:-1]  # the industry repeats the stock a day later
    leads, follows = lead_lag(stock, industry)
    assert leads > 0.9 and abs(follows) < 0.5
