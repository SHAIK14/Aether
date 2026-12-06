"""AetherScript on the server: parser, interpreter semantics, costs, portfolio test.

The chart (TypeScript) and the server (numpy) must agree. test_matches_chart_engine
compiles the TS interpreter with the client's tsc and compares outputs when node and
the client's node_modules are present; it is skipped otherwise."""

from __future__ import annotations

import json
import math
import shutil
import subprocess
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pytest

from app.application.services.script.costs import CostModel
from app.application.services.script.lang import ScriptError, parse
from app.application.services.script.market import _scan_stats, simulate
from app.application.services.script.run import Frame, Output, resample, run_script, sma


def _frame(closes: list[list[float]], start: date = date(2024, 1, 1), vol: float = 1000.0) -> Frame:
    days, d = [], start
    while len(days) < len(closes[0]):
        if d.weekday() < 5:
            days.append(d)
        d += timedelta(days=1)
    c = np.array(closes, dtype=float)
    return Frame([f"S{i}" for i in range(len(closes))], days, c.copy(), c * 1.01, c * 0.99, c.copy(), np.full_like(c, vol))


def test_parser_errors_have_positions():
    with pytest.raises(ScriptError) as e:
        parse("x = (1 + 2")
    assert e.value.pos > 0
    with pytest.raises(ScriptError):
        parse("a b")


def test_negative_offset_refused():
    f = _frame([[1.0, 2.0, 3.0]])
    with pytest.raises(ScriptError):
        run_script("plot(close[-1])", f)


def test_scan_columns_and_within():
    f = _frame([[10, 11, 12, 13, 12, 11], [10, 9, 8, 9, 10, 11]])
    o = run_script('scan(crossover(close, sma(close, 3)))\ncolumn(close, "C")\nw = within(crossover(close, sma(close, 3)), 3)\nplot(w)', f)
    assert o.scan is not None and o.columns[0][0] == "C"
    w = o.plots[0]["values"]
    hit = np.nonzero(o.scan[1] == 1)[0]
    assert hit.size == 1
    i = int(hit[0])
    assert list(w[1][i : i + 3]) == [1, 1, 1]
    assert (w[1][i + 3 :] == 0).all() if i + 3 < w.shape[1] else True


def test_security_weekly_uses_finished_week_only():
    closes = [float(i) for i in range(1, 31)]
    f = _frame([closes])
    o = run_script('plot(security("W", close))', f)
    v = o.plots[0]["values"][0]
    _, ids = resample(f, "week")
    for t in range(len(closes)):
        if ids[t] == 0:
            assert math.isnan(v[t])
        else:
            # value = last close of the previous week, never this week's
            prev_week_last = max(i for i in range(len(closes)) if ids[i] == ids[t] - 1)
            assert v[t] == closes[prev_week_last]


def test_sma_matches_plain_mean():
    x = np.array([[1.0, 2, 3, 4, 5]])
    assert np.allclose(sma(x, 2)[0, 1:], [1.5, 2.5, 3.5, 4.5])
    assert math.isnan(sma(x, 2)[0, 0])


def test_costs_delivery_round_trip():
    cm = CostModel()
    ch = cm.charges(100_000, 110_000)
    # STT 0.1% both sides ≈ 210, stamp 15, exchange ≈ 6.2, GST ≈ 1.1, DP 15.93
    assert 240 < ch < 260
    intraday = CostModel(product="intraday", brokerage_pct=0.03, brokerage_cap=20)
    assert intraday.charges(100_000, 100_000) < ch


def test_portfolio_simulation_respects_slots_and_costs():
    # Two stocks rising steadily; buy on day 2, sell on day 8.
    f = _frame([[100 + i for i in range(12)], [50 + i for i in range(12)]])
    T = 12
    buy = np.zeros((2, T))
    sell = np.zeros((2, T))
    buy[:, 2] = 1
    sell[:, 8] = 1
    out = Output(buy=buy, sell=sell)
    bench = np.linspace(100, 110, T)
    r = simulate(f, out, bench, "Test", sessions=T - 1, capital=100_000, max_positions=1, cm=CostModel(slippage_pct=0))
    done = [t for t in r["trade_list"] if t["reason"] == "signal"]
    assert len(done) == 1  # one slot only
    t = done[0]
    assert t["entry_date"] == f.dates[3].isoformat() and t["exit_date"] == f.dates[9].isoformat()
    assert r["charges"] > 0
    gross = (f.open[0, 9] - f.open[0, 3]) * t["qty"] if t["symbol"] == "S0" else (f.open[1, 9] - f.open[1, 3]) * t["qty"]
    assert t["pnl"] < gross  # costs taken out


def test_scan_stats_buys_next_open():
    f = _frame([[100.0] * 5 + [110.0] * 30])
    scan = np.zeros(f.close.shape)
    scan[0, 4] = 1
    out = Output(scan=scan)
    r = _scan_stats(None, f, out, sessions=34, first_day_only=True)
    # signal day 4 (close 100) → buy day 5 open (110) → flat after
    assert r["signals"] == 1
    assert r["horizons"]["5d"]["avg"] == 0.0


def test_matches_chart_engine(tmp_path: Path):
    client = Path(__file__).resolve().parents[2] / "client"
    tsc = client / "node_modules" / ".bin" / "tsc"
    if not shutil.which("node") or not tsc.exists():
        pytest.skip("node or the client's TypeScript compiler not installed")
    out = tmp_path / "js"
    subprocess.run(
        [str(tsc), str(client / "chart-engine/script/run.ts"), "--outDir", str(out), "--module", "commonjs", "--target", "es2020", "--skipLibCheck"],
        check=True,
        capture_output=True,
    )
    rng = np.random.default_rng(3)
    n = 330
    c = 100 * np.cumprod(1 + rng.normal(0, 0.02, n))
    o = c * (1 + rng.normal(0, 0.005, n))
    h = np.maximum(o, c) * 1.01
    lo = np.minimum(o, c) * 0.99
    v = rng.integers(1000, 50000, n).astype(float)
    f = _frame([list(c)])
    f = Frame(["X"], f.dates, o[None], h[None], lo[None], c[None], v[None])
    bars = [{"time": int((d - date(1970, 1, 1)).total_seconds()), "open": o[i], "high": h[i], "low": lo[i], "close": c[i], "volume": v[i]} for i, d in enumerate(f.dates)]
    script = "\n".join(
        [
            "plot(sma(close, 20))",
            "plot(ema(close, 9))",
            "plot(rsi(close, 14))",
            "plot(atr(14))",
            "plot(stdev(close, 20))",
            "plot(wma(close, 10))",
            "plot(highest(high, 50)[1])",
            "plot(barssince(crossover(close, sma(close, 20))))",
            "plot(within(crossunder(close, ema(close, 20)), 4))",
            'plot(security("W", ema(close, 5)))',
            'plot(security("M", sma(close, 2)))',
            "plot(roc(close, 10))",
            "plot(round(close / 3, 1) % 2)",
            "plot(close > open and volume > sma(volume, 10) ? 1 : 0)",
        ]
    )
    runner = tmp_path / "run.js"
    runner.write_text(
        "const {runScript}=require(process.argv[2]);const fs=require('fs');const a=JSON.parse(fs.readFileSync(process.argv[3]));"
        "const r=runScript(a.src,a.bars);process.stdout.write(JSON.stringify(r.plots.map(p=>Array.from(p.values).map(x=>Number.isNaN(x)?null:x))));"
    )
    spec = tmp_path / "in.json"
    spec.write_text(json.dumps({"src": script, "bars": bars}))
    js = json.loads(subprocess.check_output(["node", str(runner), str(out / "script/run.js"), str(spec)]))
    py = run_script(script, f).plots
    assert len(js) == len(py)
    for k, (a, b) in enumerate(zip(py, js)):
        a = a["values"][0]
        b = np.array([np.nan if x is None else x for x in b])
        assert np.array_equal(np.isnan(a), np.isnan(b)), f"NaN pattern differs in plot {k}"
        m = ~np.isnan(a)
        assert np.allclose(a[m], b[m], rtol=1e-9, atol=1e-9), f"values differ in plot {k}"


def test_event_functions():
    from datetime import date as _d

    import numpy as np

    from app.application.services.script.run import Frame, run_script

    days = [_d(2026, 11, i) for i in (2, 3, 4, 5, 6)]
    z = np.ones((2, 5))
    ev = {
        "row": np.array([0, 0, 1]), "col": np.array([1, 3, 3]), "type": np.array(["order_win", "rating_down", "order_win"], dtype=object),
        "group": np.array(["business", "credit", "business"], dtype=object), "pri": np.array([70, 65, 40]), "dir": np.array([1, -1, 1]),
    }
    f = Frame(["A", "B"], days, z, z, z, z, z, ev)
    out = run_script('column(event("order_win"), "o")\ncolumn(event("good"), "g")\ncolumn(event("bad"), "b")\ncolumn(story_priority(), "p")', f)
    cols = {name: v for name, v in out.columns}
    assert cols["o"].tolist() == [[0, 1, 0, 0, 0], [0, 0, 0, 1, 0]]
    assert cols["g"].tolist() == [[0, 1, 0, 0, 0], [0, 0, 0, 0, 0]]  # B's order is priority 40: not "good"
    assert cols["b"][0].tolist() == [0, 0, 0, 1, 0]
    assert cols["p"][1].tolist() == [0, 0, 0, 40, 0]
    assert f.tail(3).events["col"].tolist() == [1, 1] and f.pick([1]).events["row"].tolist() == [0]
