"""News engine core: classifier and guards, facts, story merging, scoring, reactions,
base rates, earnings chain, promises, alerts and the source poller. No database."""

from __future__ import annotations

from datetime import date, datetime, timedelta

import numpy as np

from news_engine import alerts as A
from news_engine import dedup, earnings as E, promises as P, reactions as R
from news_engine.clock import IST, filing_window
from news_engine.extract import facts_for, rating_facts
from news_engine.model import PRIMARY, SECONDARY, RawItem
from news_engine.pipeline import Engine, StoryIndex
from news_engine.plugs import Entity
from news_engine.poller import Poller
from news_engine.sources.bse import to_raw as bse_raw
from news_engine.sources.nse import to_raw as nse_raw

T0 = datetime(2026, 11, 20, 11, 0, tzinfo=IST)


class Resolver:
    def __init__(self) -> None:
        self.ents = {
            "HAL": Entity("HAL", "HAL", "Hindustan Aeronautics", "Aerospace & Defense", mcap_cr=300000, sales_cr=30000),
            "TINY": Entity("TINY", "TINY", "Tiny Engineering", "Construction", mcap_cr=400, sales_cr=200),
        }

    def by_hint(self, h):
        return h.get("entity") or (h.get("symbol") if h.get("symbol") in self.ents else None) or ("HAL" if h.get("isin") == "INE066F01020" else None)

    def resolve(self, t):
        return [("HAL", 100)] if "Hindustan Aeronautics" in t or "HAL " in t else [("TINY", 100)] if "Tiny" in t else []

    def sectors(self, t):
        return ["Aerospace & Defense"] if "defence stocks" in t.lower() else []

    def get(self, e):
        return self.ents.get(e)


def nse(cat, body, *, sym="TINY", at=T0, nid=None) -> RawItem:
    return RawItem("nse_ann", nid or f"{sym}{abs(hash((cat, body, at))) % 10**9}", at, at, "", body, cat, "https://x/a.pdf", "filing", "nse", PRIMARY, {"symbol": sym})


def news(title, at=T0, src="news_rss", trust=SECONDARY) -> RawItem:
    return RawItem(src, str(abs(hash((title, at)))), at, at, title, "", "ET", f"https://news/{abs(hash(title))}", "news", "news", trust)


def run(raws, idx=None):
    return Engine(Resolver()).process(raws, idx if idx is not None else StoryIndex())


def one(raw):
    b = run([raw])
    return b.events[0]


# ---- classifier and guards ----------------------------------------------------


def test_order_category_and_tax_guard():
    e = one(nse("Bagging/Receiving of orders/contracts", "Tiny Engineering has informed the Exchange about receipt of work order worth Rs. 45 crore from NHAI"))
    assert e.type == "order_win" and e.facts["amount_cr"] == 45.0
    e = one(nse("Bagging/Receiving of orders/contracts", "Tiny Engineering has informed the Exchange about Order-in-Appeal received from the Commissioner of CGST"))
    assert e.type == "penalty" and "guard:official" in e.rule


def test_legal_category_variants():
    assert one(nse("Action(s) initiated or orders passed", "order passed by GST Authority")).type == "penalty"
    assert one(nse("Action(s) taken or orders passed", "order of the Hon'ble High Court of Bombay")).type == "court_order"
    assert one(nse("Action(s) taken or orders passed", "fine imposed by Stock Exchanges")).type == "penalty"


def test_meet_variants_and_routine():
    assert one(nse("Analysts/Institutional Investor Meet/Con. Call Updates", "has informed the Exchange about Transcript")).type == "concall"
    assert one(nse("Analysts/Institutional Investor Meet/Con. Call Updates", "Schedule of Analyst/ Institutional Investor Meeting")).type == "analyst_meet"
    assert one(nse("Copy of Newspaper Publication", "Newspaper publication")).type == "routine"
    assert one(nse("General Updates", "Shareholders Communication regarding TDS on Interim Dividend")).type == "routine"
    assert one(nse("Allotment of Securities", "allotment of 1004 Equity Shares under ESOP")).type == "routine"
    assert one(nse("Allotment of Securities", "allotment of 160256410 securities pursuant to Qualified Institution Placement")).type == "fund_raise"


def test_text_rules_on_press_releases():
    e = one(nse("Press Release", 'Tiny has informed the Exchange regarding a press release dated November 23, 2026, titled "Tiny Secures Major Indian Defence Order for 400 Tonnes of Titanium Products".'))
    assert e.type == "order_win" and e.title.startswith("Tiny Secures")
    e = one(nse("Press Release", 'a press release dated November 20, 2026, titled "NATCO receives Establishment Inspection Report (EIR) from the U.S. Food and Drug Administration (FDA)"'))
    assert e.type == "approval"
    assert one(nse("General Updates", "Update on USFDA inspection: the facility received a Form 483 with 4 observations")).type == "fda_observation"


def test_ratings_direction():
    up = one(nse("Credit Rating- Revision", "CRISIL has upgraded the long term rating from CRISIL A to CRISIL A+ with stable outlook"))
    assert up.type == "rating_up" and up.facts["rating_from"] == "A" and up.facts["rating_to"] == "A+" and up.facts["agency"] == "CRISIL"
    down = one(nse("Credit Rating", "ICRA downgraded the rating to [ICRA]BBB; placed on watch with negative implications"))
    assert down.type == "rating_down" and down.direction == -1
    assert rating_facts("CARE reaffirmed CARE AA; Stable")["outlook"] == "stable"


def test_people_and_results_board():
    assert one(nse("Resignation of Director/KMP/SMP", "Resignation of Mr X as Chief Financial Officer")).type == "top_mgmt_change"
    assert one(nse("Resignation of Director/KMP/SMP", "Resignation of Mr X as Chief Financial Officer")).direction == -1
    assert one(nse("Appointment", "Appointment of Mr Y as Non- Executive Independent Director")).type == "director_change"
    assert one(nse("Outcome of Board Meeting", "submitted to the Exchange, the financial results for the period ended September 30, 2026")).type == "results"
    assert one(nse("Board Meeting Intimation", "to consider and approve the financial results for the quarter")).type == "results_date"


def test_news_headlines():
    b = run([news("HAL bags Rs 1,200 crore order from Indian Air Force")])
    assert b.events[0].type == "order_win" and b.events[0].entity == "HAL" and not b.events[0].confirmed
    b = run([news("Defence stocks rally on new procurement policy")])
    assert b.events[0].entity == "sector:Aerospace & Defense"
    assert run([news("Stocks to buy today: HAL and others")]).events[0].type == "news"


# ---- facts ----------------------------------------------------------------------


def test_facts():
    f = facts_for("order_win", "received a Letter of Award from Rail Vikas Nigam Limited for Rs. 97.31 Crore to be completed within 18 months")
    assert f["amount_cr"] == 97.31 and f["party"].startswith("Rail Vikas Nigam") and f["duration"] == "18 months"
    assert facts_for("order_win", "order worth USD 12.5 million from a European customer")["amount_fx"] == {"currency": "USD", "value": 12_500_000.0}
    assert facts_for("dividend", "declared an interim dividend of Rs. 5 per equity share")["dps"] == 5.0
    assert facts_for("bonus_split", "bonus issue in the ratio of 1:2")["ratio"] == "1:2"
    assert facts_for("fund_raise", "raise up to Rs 500 crore through QIP")["instrument"] == "QIP"
    assert facts_for("acquisition", "to acquire 51% stake in ABC")["stake_pct"] == 51.0


# ---- stories ----------------------------------------------------------------------


def test_nse_and_bse_same_filing_merge():
    a = nse("Bagging/Receiving of orders/contracts", "Tiny bags order worth Rs 45 crore from NHAI")
    b = RawItem("bse_ann", "x1", T0 + timedelta(minutes=2), T0, "Tiny bags order worth Rs 45 crore from NHAI", "Tiny bags order worth Rs 45 crore", "Award of Order / Receipt of Order", None, "filing", "bse", PRIMARY, {"symbol": "TINY"})
    batch = run([a, b])
    assert len(batch.stories) == 1 and batch.stories[0].families == {"nse", "bse"}
    assert [e.novelty for e in batch.events] == [True, False]
    assert batch.events[1].priority == batch.events[0].priority - 30  # repeats sink


def test_news_then_filing_confirms():
    idx = StoryIndex()
    first = run([news("Tiny Engineering wins Rs 45 crore order from NHAI")], idx)
    assert not first.stories[0].confirmed
    second = run([nse("Bagging/Receiving of orders/contracts", "Tiny bags order of Rs 45 crore from NHAI", at=T0 + timedelta(hours=3))], idx)
    st = second.stories[0]
    assert st.confirmed and st.changed == "confirmed" and second.links[0].kind == "news_to_filing"


def test_different_orders_stay_apart():
    a = nse("Bagging/Receiving of orders/contracts", "order worth Rs 45 crore from NHAI")
    b = nse("Bagging/Receiving of orders/contracts", "order worth Rs 900 crore from Indian Railways", at=T0 + timedelta(hours=1))
    assert len(run([a, b]).stories) == 2


def test_promoter_sales_same_day_are_one_story():
    def sale(n):
        return RawItem("nse_pit", f"p{n}", T0 + timedelta(minutes=n), T0, f"Promoter sold {n}", kind="data", family="nse", trust=PRIMARY,
                       hints={"symbol": "TINY"}, data={"type": "promoter_sell", "direction": -1, "amount_cr": 2.0, "party": "Promoter Co"})
    b = run([sale(1), sale(2), sale(3)])
    assert len(b.stories) == 1 and b.stories[0].amount_cr == 6.0 and b.events[-1].facts["count"] == 3


def test_exact_repeat_skipped():
    a = nse("Press Release", "same text", nid="1")
    idx = StoryIndex()
    b1 = run([a], idx)
    b2 = Engine(Resolver()).process([a], idx, known={i.id for i in b1.items})
    assert b2.skipped == 1 and not b2.events


def test_minhash_similarity():
    a = dedup.signature("Tiny Engineering bags Rs 45 crore order from NHAI for highway project")
    b = dedup.signature("Tiny Engineering bags Rs 45 crore order from NHAI for highway project in Bihar")
    c = dedup.signature("Completely different text about a dividend and record date")
    assert dedup.similarity(a, b) > 0.6 > dedup.similarity(a, c)


# ---- scoring ------------------------------------------------------------------------


def test_priority_size_and_noise():
    big = one(nse("Bagging/Receiving of orders/contracts", "order worth Rs 45 crore"))  # 22.5% of Tiny's sales
    small = one(nse("Bagging/Receiving of orders/contracts", "order worth Rs 450 crore", sym="HAL"))  # 1.5% of HAL's
    meet = one(nse("Analysts/Institutional Investor Meet/Con. Call Updates", "Schedule of meet"))
    assert big.size_tier == "large" and small.size_tier == "small"
    assert big.priority > small.priority > meet.priority
    assert meet.priority < 20 and "base" in big.score and big.score["size"] == 22 and small.score["size"] == -5


def test_writer_line():
    e = one(nse("Bagging/Receiving of orders/contracts", "Letter of Award from NHAI for Rs. 45 crore"))
    assert e.line.startswith("TINY · Order win ₹45.0 Cr from NHAI") and "22.5% of yearly sales (large)" in e.line


# ---- reactions and base rates -------------------------------------------------------------


def _series(days, closes):
    return R.PriceSeries(np.array([d.toordinal() for d in days]), np.array(closes, float), np.ones(len(days)) * 100)


def test_reaction_day_rules():
    days = [date(2026, 11, 19), date(2026, 11, 20), date(2026, 11, 23), date(2026, 11, 24)]
    assert R.reaction_day(days, datetime(2026, 11, 20, 11, 0, tzinfo=IST)) == date(2026, 11, 20)
    assert R.reaction_day(days, datetime(2026, 11, 20, 18, 0, tzinfo=IST)) == date(2026, 11, 23)  # after market, Friday
    assert R.reaction_day(days, datetime(2026, 11, 22, 10, 0, tzinfo=IST)) == date(2026, 11, 23)  # Sunday


def test_measure_abnormal():
    days = [date(2026, 11, 18) + timedelta(days=i) for i in range(10)]
    stock = _series(days, [100, 100, 110, 111, 112, 113, 114, 115, 116, 117])
    market = R.IndexSeries(np.array([d.toordinal() for d in days]), np.array([100, 100, 101, 101, 101, 101, 101, 101, 101, 101.0]))
    m = R.measure(datetime(2026, 11, 20, 11, 0, tzinfo=IST), stock, market, None, days)
    assert m["r0"] == 10.0 and m["ar0"] == 9.0 and m["r5"] == 15.0 and m["r60"] is None and not m["complete"]


def test_base_rates():
    rows = [R.ReactionRow("order_win", "+", "large", "small", "market", {1: 2.0, 5: 4.0, 20: x, 60: None}) for x in (5.0, 3.0, -1.0)]
    out = R.base_rates(rows)
    top = next(r for r in out if r["dir"] == "*" and r["size"] == "*" and r["cap"] == "*" and r["window"] == "*")
    assert top["n"] == 3 and top["thin"] and top["stats"]["h20"]["mean"] == 2.33 and top["stats"]["h20"]["pos"] == 66.7
    assert "3 events" in R.describe(top, "Order win")


# ---- earnings and promises --------------------------------------------------------------


def _q(y, m, sales, ebitda, pat, eps=None):
    return {"period_end": date(y, m, 30 if m in (6, 9) else 31), "sales": sales, "ebitda": ebitda, "pat": pat, "eps": eps}


def test_earnings_chain():
    qs = [_q(2024, 9, 100, 15, 8, 4), _q(2024, 12, 105, 16, 9, 4.5), _q(2025, 3, 110, 17, 10, 5), _q(2025, 6, 112, 17, 10, 5),
          _q(2025, 9, 115, 18, 10, 5), _q(2025, 12, 120, 19, 11, 5.5), _q(2026, 3, 126, 20, 12, 6), _q(2026, 6, 130, 21, 12, 6), _q(2026, 9, 150, 27, 15, 7.5)]
    i = E.quarter_for(qs, date(2026, 11, 10))
    assert qs[i]["period_end"] == date(2026, 9, 30)
    g = E.growth(qs, i)
    assert g["sales_yoy"] == 30.4 and g["margin_chg_bps"] > 150
    q = E.quality(g)
    assert q["grade"] in ("excellent", "good")
    s = E.surprise(qs, i)
    assert s["basis"] == "own trend" and s["surprise_pct"] > 0
    d = E.disagreement({"quality": "excellent", "surprise_pct": 10, "ar1": -3, "ar20": -5, "runup_pct": 12})
    assert any("weak reaction" in f for f in d["flags"]) and any("Ran up" in f for f in d["flags"])
    assert E.filing_time(datetime(2026, 11, 10, 17, 0, tzinfo=IST), [datetime(2026, 8, 10, 11, 0, tzinfo=IST)] * 3)["unusual"]


def test_promises():
    ps = P.extract("We expect revenue growth of 12% to 15% in FY27 and EBITDA margin of around 18%.", date(2026, 5, 20))
    kinds = {p.metric: p for p in ps}
    assert kinds["revenue_growth"].low == 12 and kinds["revenue_growth"].high == 15 and kinds["revenue_growth"].period == "FY27"
    assert kinds["ebitda_margin"].low == 18
    assert P.extract("Revenue grew 20% last year.", date(2026, 5, 20)) == []
    years = {2026: {"sales": 1000, "ebitda": 170, "pat": 80}, 2027: {"sales": 1130, "ebitda": 200, "pat": 90}}
    out = P.check(ps, years, date(2027, 6, 1))
    st = {p.metric: p.status for p in out}
    assert st["revenue_growth"] == "met" and st["ebitda_margin"] == "met"
    later = P.extract("We now expect revenue growth of 18% in FY27.", date(2026, 11, 20))
    out = P.check(P.extract("We expect revenue growth of 12% in FY27.", date(2026, 5, 20)) + later, {}, date(2026, 12, 1))
    assert out[0].status == "raised"
    assert P.credibility([P.Promise("x", "%", 1, 1, "FY27", date(2026, 1, 1), "", status=s) for s in ("met", "beat", "missed")])["pct"] == 67


# ---- alerts and sources ----------------------------------------------------------------------


def test_one_alert_per_story_then_update():
    now = T0 + timedelta(minutes=1)
    idx = StoryIndex()
    eng = Engine(Resolver())
    subs = {"u1": [{"id": "s", "min_priority": 40, "symbols": ["TINY"], "push": True}]}
    lookup = {"TINY": ("TINY", "Construction")}
    sent: set = set()
    b1 = eng.process([news("Tiny Engineering wins Rs 45 crore order from NHAI")], idx)
    a1 = A.plan(b1.stories, b1.events, subs, lookup, {}, sent, now)
    assert len(a1) == 1 and a1[0]["kind"] == "new"
    b2 = eng.process([nse("Bagging/Receiving of orders/contracts", "order of Rs 45 crore from NHAI", at=T0 + timedelta(minutes=1))], idx)
    a2 = A.plan(b2.stories, b2.events, subs, lookup, {}, sent, now)
    assert len(a2) == 1 and a2[0]["kind"] == "confirmed" and a2[0]["text"].startswith("Confirmed by filing")
    old = eng.process([nse("Bagging/Receiving of orders/contracts", "order of Rs 900 crore", at=T0 - timedelta(hours=5))], idx)
    assert A.plan(old.stories, old.events, subs, lookup, {}, sent, now) == []  # stale: no alert


def test_poller_backup_switches_to_fast():
    class S:
        def __init__(self, name, fast):
            self.name, self.family, self.trust, self.interval_s, self.fast_interval_s = name, "x", PRIMARY, 300, fast

        def poll(self, since):
            return []

    p = Poller([S("nse_ann", 12), S("bse_ann", 25)], backups={"nse_ann": ["bse_ann"]})
    assert p.interval("bse_ann", market_hours=False) == 300
    for _ in range(3):
        p.record_fail("nse_ann", T0, "HTTP 403")
    assert p.interval("bse_ann", market_hours=False) == 25
    assert [s["backup_active"] for s in p.status() if s["name"] == "bse_ann"] == [True]


def test_source_parsers():
    r = nse_raw({"an_dt": "24-Nov-2026 22:16:11", "exchdisstime": "24-Nov-2026 22:16:12", "symbol": "PARKHOTELS", "seq_id": "106869933",
                 "desc": "Analysts/Institutional Investor Meet/Con. Call Updates", "attchmntText": "about Transcript", "attchmntFile": "https://a/b.pdf", "sm_isin": "INE988S01028"}, T0)
    assert r.id == "nse_ann:106869933" and r.hints["isin"] == "INE988S01028" and r.published_at.hour == 22
    b = bse_raw({"NEWSID": "e1", "SCRIP_CD": 539175, "HEADLINE": "Change in Management", "NEWSSUB": "Starbeam - Change in Management",
                 "DissemDT": "2026-11-24T22:17:08.627", "SUBCATNAME": "Change in Management", "ATTACHMENTNAME": "x.pdf"}, {"539175": {"isin": "INE1", "symbol": "STARBEAM"}}, T0)
    assert b.id == "bse_ann:e1" and b.hints["isin"] == "INE1" and b.url.endswith("x.pdf") and b.category == "Change in Management"


def test_filing_window():
    assert filing_window(datetime(2026, 11, 20, 10, 0, tzinfo=IST)) == "market"
    assert filing_window(datetime(2026, 11, 20, 16, 0, tzinfo=IST)) == "after_market"
    assert filing_window(datetime(2026, 11, 21, 10, 0, tzinfo=IST)) == "weekend"


# ---- labelled set (docs/NEWS_ENGINE.md §16) ------------------------------------------


def test_labelled_set_accuracy():
    """Real NSE filings from 17-24 Nov 2026, labelled by hand. Every rule change is
    scored here; keep accuracy at 95% or more."""
    import json
    from pathlib import Path

    rows = json.loads((Path(__file__).parent / "fixtures" / "news_labelled.json").read_text())
    wrong = []
    for i, r in enumerate(rows):
        got = one(nse(r["category"], r["text"], nid=f"l{i}")).type
        if got != r["type"]:
            wrong.append((r["type"], got, r["text"][:80]))
    acc = 1 - len(wrong) / len(rows)
    assert acc >= 0.95, (acc, wrong)


def test_promise_progress_mid_year():
    ps = P.extract("We expect revenue growth of 15% in FY27.", date(2026, 5, 20))
    ytd = {2027: {"quarters": 2, "sales": 230.0, "sales_ly": 200.0}}
    out = P.check(ps, {}, date(2026, 11, 25), ytd)
    assert out[0].status == "on_track" and out[0].actual == 15.0 and "2 of 4" in out[0].note
    ytd = {2027: {"quarters": 2, "sales": 210.0, "sales_ly": 200.0}}
    assert P.check(P.extract("We expect revenue growth of 15% in FY27.", date(2026, 5, 20)), {}, date(2026, 11, 25), ytd)[0].status == "behind"
    assert P.credibility(out)["checked"] == 0  # a running year is not counted


def test_lockins_and_index_parser():
    from news_engine.lockins import expiries
    from news_engine.sources.indices import parse_changes

    ex = {k: d for d, k, _ in expiries(date(2026, 10, 30), date(2026, 11, 4))}
    assert ex["anchor_30"] == date(2026, 12, 2) and ex["anchor_90"] == date(2027, 1, 31) and ex["pre_ipo"] == date(2027, 5, 2)
    old = {k: d for d, k, _ in expiries(date(2020, 1, 10), date(2020, 1, 20))}
    assert "anchor_90" not in old and old["pre_ipo"] == date(2021, 1, 17)
    text = "1) Nifty50 Shariah\nThe following company is being excluded:\nSr. No. Company Name Symbol\n1 Hindalco Industries Ltd. HINDALCO\n2) Nifty500 Shariah\nThe following companies are being included:\n1 LG Electronics India Ltd. LGEINDIA\n"
    got = {(c["symbol"], c["action"], c["index"]) for c in parse_changes(text)}
    assert got == {("HINDALCO", "exclusion", "Nifty50 Shariah"), ("LGEINDIA", "inclusion", "Nifty500 Shariah")}


def test_blocked_source_retries_rarely():
    class S:
        name, family, trust, interval_s, fast_interval_s = "bse_ann", "bse", PRIMARY, 180, 25

        def poll(self, since):
            return []

    p = Poller([S()])
    p.record_fail("bse_ann", T0, "RuntimeError: BSE HTTP 403")
    assert p.interval("bse_ann", market_hours=True) == 6 * 3600


def test_options_strike_is_not_a_labour_strike():
    assert run([news("Rs 1,350 Puts Draw Over 1,100 Contracts as Hindustan Aeronautics Trades Near Strike")]).events[0].type != "disruption"
    assert one(nse("General Updates", "Workers at the Pune plant are on strike since Monday")).type == "disruption"


def test_line_alert_reads_sloped_line_today():
    from app.application.services.alert_service import Price, is_hit, line_value

    line = {"t1": 0, "p1": 100.0, "t2": 100, "p2": 110.0}
    assert line_value(line, 200) == 120.0
    a = {"kind": "lineCross", "side": "above", "line": line, "value": 105}
    assert is_hit(a, Price(121.0, 1.0, 200)) and not is_hit(a, Price(119.0, 1.0, 200))
    assert is_hit({**a, "side": "below"}, Price(119.0, -1.0, 200))


def test_host_checks_warn_on_low_disk_and_old_backup():
    from app.application.services.data_health import host_checks

    now = datetime(2026, 12, 6, 12, 0, tzinfo=IST)
    ok = {c["key"]: c["ok"] for c in host_checks({"disk_free_gb": 22.0, "backup_at": "2026-12-06T05:00:00Z"}, now)}
    assert ok == {"disk": True, "backup": True}
    bad = {c["key"]: c["ok"] for c in host_checks({"disk_free_gb": 5.9, "backup_at": "2026-12-01T05:00:00Z"}, now)}
    assert bad == {"disk": False, "backup": False}
    assert host_checks(None, now) == []


def test_stats_table_growth_and_acceleration():
    from app.api.v1.datapanel_routes import build_table

    rows = []
    for i, (y, m) in enumerate([(2025, 3), (2025, 6), (2025, 9), (2025, 12), (2026, 3), (2026, 6), (2026, 9), (2026, 12)]):
        d = date(y, m, 31 if m in (3, 12) else 30)
        rows.append({"period_end": d, "period_type": "Q", "sales": 100 + (i * 15 if i >= 4 else i * 2), "op": 15.0, "pat": 10.0, "eps": 1.0})
    out = build_table(rows, "Q", 8)
    assert out[4]["sales_yoy"] == round((160 / 100 - 1) * 100, 1)
    assert out[-1]["sales_yoy_accel"] is True and out[3]["sales_yoy_accel"] is False
