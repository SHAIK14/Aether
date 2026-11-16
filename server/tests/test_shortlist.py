from app.application.services.shortlist import rank, score


def hit(symbol, fuel, rs=85, hot=10.0, adr=2.0, industry="A"):
    return {"symbol": symbol, "fuel_state": fuel, "rs_rating": rs, "group_hot_pct": hot, "adr": adr, "industry": industry}


def test_score_uses_only_tested_signals():
    assert score(hit("X", "coiled", rs=95, hot=45.0, adr=5.0)) == (
        4, ["Hot group (45% of it moved)", "RS 95", "Moves 5.0% a day"]
    )
    assert score(hit("X", "coiled")) == (0, [])


def test_buckets_follow_fuel_state_and_best_is_first():
    r = rank([
        hit("PLAIN", "coiled"),
        hit("BEST", "resting", rs=96, hot=50.0, adr=4.5, industry="B"),
        hit("RUN", "running", hot=40.0, industry="C"),
        hit("FAR", "extended", industry="D"),
        hit("BROKEN", "broken", rs=99, hot=90.0),
    ])
    assert [x["symbol"] for x in r["ready"]] == ["BEST", "PLAIN"]
    assert [x["symbol"] for x in r["moving"]] == ["RUN"]
    assert [x["symbol"] for x in r["late"]] == ["FAR"]
    assert r["ready"][0]["score"] == 4


def test_one_industry_cannot_fill_a_bucket():
    r = rank([hit(f"S{i}", "coiled", hot=60.0, industry="Pharma") for i in range(8)])
    assert len(r["ready"]) == 3
