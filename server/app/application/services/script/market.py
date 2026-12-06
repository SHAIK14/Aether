"""AetherScript over the whole market: formula scanner, exploration, scans on a past
date, "how did this scan do", and the portfolio backtest.

Bars: the liquid universe (≥ ₹2 Cr average turnover, price ≥ ₹20 — same as the pattern
scan), adjusted for splits and bonuses, on one shared date axis, cached per trading
day. Honest caveat shown with every test: the universe is chosen by *today's*
liquidity, so stocks that died or shrank are missing (survivorship bias).
"""

from __future__ import annotations

import asyncio
import math
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta

import numpy as np
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.script.costs import CostModel
from app.application.services.script.lang import ScriptError, line_col, parse
from app.application.services.script.run import Frame, Output, run_script, shift, truthy

MAX_SESSIONS = 1500
SCAN_SESSIONS = 420  # enough for 252-day highs and 200-day averages
MIN_TURNOVER_CR = 2.0
MIN_PRICE = 20.0
SURVIVORSHIP = "Stocks are today's liquid list, so ones that later died or shrank are missing; real results would be a little worse."

_cache: dict[str, object] = {}
_lock = asyncio.Lock()


@dataclass
class Market:
    frame: Frame
    meta: dict[str, dict]
    asof: date
    bench: np.ndarray  # equal-weight universe index on the same dates (always complete)
    bench_name: str
    nifty: np.ndarray  # Nifty 50 closes where we have them (NaN before)

    def bench_for(self, start: int) -> tuple[np.ndarray, str]:
        """Nifty 50 when it covers the window from `start - 1`, else the equal-weight universe."""
        seg = self.nifty[max(0, start - 1) :]
        if seg.size and not np.isnan(seg).any():
            return self.nifty, "Nifty 50"
        return self.bench, self.bench_name


async def market(session: AsyncSession) -> Market:
    async with _lock:
        asof = (await session.execute(text("SELECT max(trading_date) FROM daily_prices"))).scalar_one()
        hit = _cache.get("m")
        if isinstance(hit, Market) and hit.asof == asof and time.monotonic() - float(_cache.get("t", 0)) < 6 * 3600:
            return hit
        m = await _load(session, asof)
        _cache["m"] = m
        _cache["t"] = time.monotonic()
        return m


async def _load(session: AsyncSession, asof: date) -> Market:
    dates = (
        await session.execute(
            text("SELECT DISTINCT trading_date FROM daily_prices WHERE trading_date <= :a ORDER BY 1 DESC LIMIT :n"),
            {"a": asof, "n": MAX_SESSIONS},
        )
    ).scalars().all()
    dates = sorted(dates)
    pos = {d: i for i, d in enumerate(dates)}
    liquid = (
        await session.execute(
            text(
                """
                WITH t AS (
                    SELECT symbol_id, avg(close * volume) / 1e7 AS tv, (array_agg(close ORDER BY trading_date DESC))[1] AS last
                    FROM daily_prices WHERE trading_date > :recent GROUP BY symbol_id
                )
                SELECT s.id, s.symbol, s.name, m.sector, m.industry, t.tv,
                       (SELECT rs_rating FROM daily_metrics dm WHERE dm.symbol_id = s.id ORDER BY asof_date DESC LIMIT 1) AS rs
                FROM t JOIN symbols s ON s.id = t.symbol_id LEFT JOIN symbol_meta m ON m.symbol_id = s.id
                WHERE s.is_active AND t.tv >= :tv AND t.last >= :px
                ORDER BY s.symbol
                """
            ),
            {"recent": asof - timedelta(days=30), "tv": MIN_TURNOVER_CR, "px": MIN_PRICE},
        )
    ).all()
    symbols = [r.symbol for r in liquid]
    row_of = {r.id: i for i, r in enumerate(liquid)}
    S, T = len(symbols), len(dates)
    arr = {k: np.full((S, T), np.nan) for k in ("o", "h", "l", "c", "v")}
    res = await session.stream(
        text(
            """
            SELECT symbol_id, trading_date, open * adj_factor, high * adj_factor, low * adj_factor,
                   close * adj_factor, volume / NULLIF(adj_factor, 0)
            FROM daily_prices WHERE trading_date >= :start AND symbol_id = ANY(:ids)
            """
        ),
        {"start": dates[0], "ids": list(row_of)},
    )
    async for part in res.partitions(20000):
        for sid, d, o, h, l, c, v in part:
            i, t = row_of[sid], pos.get(d)
            if t is None or c is None:
                continue
            arr["o"][i, t] = float(o if o is not None else c)
            arr["h"][i, t] = float(h if h is not None else c)
            arr["l"][i, t] = float(l if l is not None else c)
            arr["c"][i, t] = float(c)
            arr["v"][i, t] = float(v or 0)
    bench_rows = (
        await session.execute(
            text("SELECT trading_date, close FROM index_prices WHERE code = 'NIFTY50' AND trading_date >= :s"),
            {"s": dates[0]},
        )
    ).all()
    bench = np.full(T, np.nan)
    for d, c in bench_rows:
        if d in pos:
            bench[pos[d]] = float(c)
    for t in range(1, T):  # carry the index over a missing day (after it starts)
        if np.isnan(bench[t]) and not np.isnan(bench[t - 1]):
            bench[t] = bench[t - 1]
    with np.errstate(all="ignore"):
        r = np.nanmean(np.clip(arr["c"][:, 1:] / arr["c"][:, :-1] - 1, -0.2, 0.2), axis=0)
    ew = 100 * np.concatenate([[1.0], np.cumprod(1 + np.nan_to_num(r))])
    meta = {r.symbol: {"name": r.name, "sector": r.sector, "industry": r.industry, "rs": r.rs, "tv": float(r.tv)} for r in liquid}
    frame = Frame(symbols, dates, arr["o"], arr["h"], arr["l"], arr["c"], arr["v"], await _events(session, row_of, dates))
    return Market(frame, meta, asof, ew, "Equal-weight universe", bench)


async def _events(session: AsyncSession, row_of: dict, dates: list[date]) -> dict | None:
    """News engine stories (first item of each) on the frame: each on its reaction
    session (a filing after 15:30 IST, or on a holiday, lands on the next session)."""
    from news_engine import taxonomy
    from news_engine.reactions import reaction_day

    try:
        rows = (
            await session.execute(
                text(
                    "SELECT symbol_id, published_at, type, priority, direction FROM ne_event "
                    "WHERE novelty AND symbol_id = ANY(:ids) AND published_at >= :start AND type <> 'routine'"
                ),
                {"ids": list(row_of), "start": datetime.combine(dates[0], datetime.min.time())},
            )
        ).all()
    except Exception:  # noqa: BLE001 -- scripts still run without the news engine
        await session.rollback()
        return None
    pos = {d: i for i, d in enumerate(dates)}
    r_, c_, t_, g_, p_, d_ = [], [], [], [], [], []
    for sid, at, typ, pri, dr in rows:
        day = reaction_day(dates, at)
        if day is None or day not in pos:
            continue
        r_.append(row_of[sid])
        c_.append(pos[day])
        t_.append(typ)
        g_.append(taxonomy.get(typ).group)
        p_.append(pri)
        d_.append(dr)
    return {
        "row": np.array(r_, dtype=int), "col": np.array(c_, dtype=int), "type": np.array(t_, dtype=object),
        "group": np.array(g_, dtype=object), "pri": np.array(p_, dtype=int), "dir": np.array(d_, dtype=int),
    }


# ---- helpers ------------------------------------------------------------------------


class ScanInputError(ValueError):
    pass


def compile_script(code: str):
    try:
        return parse(code)
    except ScriptError as e:
        line, col = line_col(code, e.pos)
        raise ScanInputError(f"Line {line}: {e}") from e


def _run(prog, frame: Frame, overrides: dict | None, code: str) -> Output:
    try:
        return run_script(prog, frame, overrides)
    except ScriptError as e:
        line, _ = line_col(code, e.pos)
        raise ScanInputError(f"Line {line}: {e}") from e


def _f(v: float, nd: int = 2) -> float | None:
    return None if v is None or not math.isfinite(v) else round(float(v), nd)


def _filter_rows(m: Market, min_rs: int, sectors: list[str] | None, symbols: list[str] | None) -> list[int]:
    keep = []
    want = {s.upper() for s in symbols} if symbols else None
    for i, s in enumerate(m.frame.symbols):
        meta = m.meta[s]
        if want is not None and s not in want:
            continue
        if min_rs and (meta["rs"] or 0) < min_rs:
            continue
        if sectors and meta["sector"] not in sectors:
            continue
        keep.append(i)
    return keep


def _date_index(frame: Frame, as_of: date | None) -> int:
    if as_of is None:
        return len(frame.dates) - 1
    i = int(np.searchsorted(np.array([d.toordinal() for d in frame.dates]), as_of.toordinal(), side="right")) - 1
    if i < 0:
        raise ScanInputError(f"No data on or before {as_of}")
    return i


# ---- formula scan / exploration ---------------------------------------------------------


async def scan(
    session: AsyncSession,
    code: str,
    *,
    as_of: date | None = None,
    min_rs: int = 0,
    sectors: list[str] | None = None,
    symbols: list[str] | None = None,
    overrides: dict | None = None,
    limit: int = 500,
) -> dict:
    """Stocks where scan(cond) is true on `as_of` (default: latest session). A script with
    only column() lines is an exploration: every stock, with those columns. When `as_of`
    is in the past, each row also shows what happened next."""
    prog = compile_script(code)
    m = await market(session)
    rows = _filter_rows(m, min_rs, sectors, symbols)
    t_full = _date_index(m.frame, as_of)
    start = max(0, t_full - SCAN_SESSIONS + 1)
    sub = m.frame.pick(rows)
    ev = None
    if sub.events is not None:
        keep = (sub.events["col"] >= start) & (sub.events["col"] <= t_full)
        ev = {k: v[keep] for k, v in sub.events.items()}
        ev["col"] = ev["col"] - start
    window = Frame(sub.symbols, sub.dates[start : t_full + 1], *(a[:, start : t_full + 1] for a in (sub.open, sub.high, sub.low, sub.close, sub.volume)), ev)
    out = await asyncio.to_thread(_run, prog, window, overrides, code)
    if out.scan is None and not out.columns:
        raise ScanInputError("Add scan(condition) to filter stocks, or column(value, \"Title\") to list values.")
    t = window.close.shape[1] - 1
    hit = truthy(out.scan[:, t]) if out.scan is not None else ~np.isnan(window.close[:, t])
    fresh = None
    if out.scan is not None and t >= 1:
        fresh = hit & ~truthy(out.scan[:, t - 1])
    later = [h for h in (5, 20, 60) if t_full + h < len(m.frame.dates)]
    res = []
    for i in np.nonzero(hit)[0]:
        sym = window.symbols[i]
        meta = m.meta[sym]
        c = window.close[i, t]
        prev = window.close[i, t - 1] if t >= 1 else np.nan
        row = {
            "symbol": sym,
            "name": meta["name"],
            "sector": meta["sector"],
            "industry": meta["industry"],
            "rs": meta["rs"],
            "close": _f(c),
            "chg_pct": _f((c / prev - 1) * 100) if prev == prev and prev else None,
            "new": bool(fresh[i]) if fresh is not None else None,
            "columns": [_f(col[i, t], 4) for _, col in out.columns],
        }
        if later:
            full_i = rows[i]
            row["after"] = {f"{h}d": _f((m.frame.close[full_i, t_full + h] / c - 1) * 100) for h in later}
        res.append(row)
    def order(r: dict) -> tuple:
        first = r["columns"][0] if r["columns"] else None
        return (first is None, -(first or 0), -(r["rs"] or 0))

    res.sort(key=order)
    after_avg = None
    if later and res:
        after_avg = {}
        for h in later:
            vals = [r["after"][f"{h}d"] for r in res if r["after"].get(f"{h}d") is not None]
            if vals:
                bser, _ = m.bench_for(t_full + 1)
                bench_after = (bser[t_full + h] / bser[t_full] - 1) * 100
                after_avg[f"{h}d"] = {"avg": _f(float(np.mean(vals))), "win_pct": _f(100 * np.mean(np.array(vals) > 0), 1), "bench": _f(bench_after)}
    return {
        "asof": m.frame.dates[t_full].isoformat(),
        "latest": m.asof.isoformat(),
        "title": out.title,
        "universe": len(rows),
        "matches": len(res),
        "columns": [c for c, _ in out.columns],
        "exploration": out.scan is None,
        "rows": res[:limit],
        "after": after_avg,
        "bench_name": m.bench_for(t_full + 1)[1],
        "note": SURVIVORSHIP if later else None,
    }


# ---- how did this scan do -----------------------------------------------------------------


async def scan_test(
    session: AsyncSession,
    code: str,
    *,
    sessions: int = 500,
    min_rs: int = 0,
    sectors: list[str] | None = None,
    first_day_only: bool = True,
    overrides: dict | None = None,
) -> dict:
    """Every day the scan matched over the last `sessions`: buy at the next open, measure
    5/20/60 sessions later. Compared with the average stock on the same days."""
    prog = compile_script(code)
    m = await market(session)
    rows = _filter_rows(m, min_rs, sectors, None)
    f = m.frame.pick(rows)
    out = await asyncio.to_thread(_run, prog, f, overrides, code)
    if out.scan is None:
        raise ScanInputError("Testing needs scan(condition).")
    return await asyncio.to_thread(_scan_stats, m, f, out, sessions, first_day_only)


def _scan_stats(m: Market, f: Frame, out: Output, sessions: int, first_day_only: bool) -> dict:
    T = len(f.dates)
    hits = truthy(out.scan)
    if first_day_only:
        prev = np.zeros_like(hits)
        prev[:, 1:] = hits[:, :-1]
        hits = hits & ~prev
    start = max(1, T - sessions)
    hits[:, :start] = False
    hits[:, T - 1] = False  # needs a next open
    entry = np.full_like(f.close, np.nan)
    entry[:, :-1] = f.open[:, 1:]
    horizons = [5, 20, 60]
    stats = {}
    with np.errstate(all="ignore"):
        for h in horizons:
            fwd = np.full_like(f.close, np.nan)
            if h < T:
                fwd[:, :-h] = f.close[:, h:] / entry[:, :-h] - 1
            sel = fwd[hits & ~np.isnan(fwd)]
            base_days = hits.any(axis=0)
            base = fwd[:, base_days]
            base = base[~np.isnan(base)]
            if sel.size:
                stats[f"{h}d"] = {
                    "trades": int(sel.size),
                    "avg": _f(100 * sel.mean()),
                    "median": _f(100 * np.median(sel)),
                    "win_pct": _f(100 * (sel > 0).mean(), 1),
                    "best": _f(100 * sel.max()),
                    "worst": _f(100 * sel.min()),
                    "all_stocks_avg": _f(100 * base.mean()) if base.size else None,
                }
    per_day = hits.sum(axis=0)
    ii, tt = np.nonzero(hits)
    order = np.argsort(-tt, kind="stable")[:60]
    fwd20 = np.full_like(f.close, np.nan)
    if 20 < T:
        fwd20[:, :-20] = f.close[:, 20:] / entry[:, :-20] - 1
    recent = [
        {
            "symbol": f.symbols[ii[k]],
            "date": f.dates[tt[k]].isoformat(),
            "close": _f(f.close[ii[k], tt[k]]),
            "after_20d": _f(100 * fwd20[ii[k], tt[k]]),
        }
        for k in order
    ]
    years: dict[int, list[float]] = {}
    for k in range(len(ii)):
        v = fwd20[ii[k], tt[k]]
        if v == v:
            years.setdefault(f.dates[tt[k]].year, []).append(v)
    return {
        "from": f.dates[start].isoformat(),
        "to": f.dates[T - 1].isoformat(),
        "universe": len(f.symbols),
        "signals": int(hits.sum()),
        "first_day_only": first_day_only,
        "horizons": stats,
        "by_year": [{"year": y, "trades": len(v), "avg_20d": _f(100 * float(np.mean(v))), "win_pct": _f(100 * float(np.mean(np.array(v) > 0)), 1)} for y, v in sorted(years.items())],
        "per_day": [{"date": f.dates[t].isoformat(), "count": int(per_day[t])} for t in range(start, T)],
        "recent": recent,
        "rule": "Signal at a close, bought at the next open, measured on later closes. No costs.",
        "note": SURVIVORSHIP,
    }


# ---- portfolio backtest -----------------------------------------------------------------


async def portfolio(
    session: AsyncSession,
    code: str,
    *,
    sessions: int = 750,
    capital: float = 1_000_000,
    max_positions: int = 10,
    min_rs: int = 0,
    sectors: list[str] | None = None,
    costs: dict | None = None,
    overrides: dict | None = None,
) -> dict:
    prog = compile_script(code)
    m = await market(session)
    rows = _filter_rows(m, min_rs, sectors, None)
    f = m.frame.pick(rows)
    out = await asyncio.to_thread(_run, prog, f, overrides, code)
    if out.buy is None:
        raise ScanInputError("The portfolio test needs buy(condition) and a way out: sell(condition), stop(%) or target(%).")
    bser, bname = m.bench_for(max(1, len(f.dates) - sessions))
    return await asyncio.to_thread(simulate, f, out, bser, bname, sessions, capital, max_positions, CostModel.from_dict(costs))


def simulate(f: Frame, out: Output, bench: np.ndarray, bench_name: str, sessions: int, capital: float, max_positions: int, cm: CostModel) -> dict:
    """Long only (delivery). Each day: exits first (signal → next open; stop/target inside
    the bar, stop checked first), then new buys at the open, ranked by rank() (or by
    20-day return), each sized at equity / max_positions while cash lasts."""
    T = len(f.dates)
    start = max(1, T - sessions)
    buy = truthy(out.buy) if out.buy is not None else np.zeros(f.close.shape, bool)
    sell = truthy(out.sell) if out.sell is not None else np.zeros(f.close.shape, bool)
    with np.errstate(all="ignore"):
        rank = out.rank if out.rank is not None else f.close / shift(f.close, 20) - 1
    cash = capital
    held: dict[int, dict] = {}
    trades: list[dict] = []
    curve = []
    charges_total = 0.0
    exposure_days = 0
    peak = capital
    max_dd = 0.0

    def close_pos(i: int, t: int, price: float, reason: str) -> None:
        nonlocal cash, charges_total
        p = held.pop(i)
        fill = cm.fill(price, buying=False)
        value = fill * p["qty"]
        ch = cm.charges(p["cost"], value)
        charges_total += ch
        cash += value - ch
        pnl = value - ch - p["cost"]
        trades.append(
            {
                "symbol": f.symbols[i],
                "entry_date": f.dates[p["t"]].isoformat(),
                "entry": _f(p["price"]),
                "exit_date": f.dates[t].isoformat(),
                "exit": _f(fill),
                "qty": p["qty"],
                "pnl": _f(pnl),
                "pct": _f(pnl / p["cost"] * 100),
                "days": t - p["t"],
                "reason": reason,
            }
        )

    for t in range(start, T):
        o, h, l, c = f.open[:, t], f.high[:, t], f.low[:, t], f.close[:, t]
        sig = t - 1
        for i in list(held):
            if np.isnan(o[i]):
                continue  # no trade today (suspended): hold
            if sell[i, sig]:
                close_pos(i, t, o[i], "signal")
                continue
            p = held[i]
            stop = p["price"] * (1 - out.stop_pct / 100) if out.stop_pct is not None else None
            target = p["price"] * (1 + out.target_pct / 100) if out.target_pct is not None else None
            if stop is not None and l[i] <= stop:
                close_pos(i, t, min(stop, o[i]), "stop")  # a gap below the stop fills at the open
            elif target is not None and h[i] >= target:
                close_pos(i, t, max(target, o[i]), "target")
        room = max_positions - len(held)
        if room > 0:
            cand = np.nonzero(buy[:, sig] & ~np.isnan(o))[0]
            cand = [i for i in cand if i not in held]
            cand.sort(key=lambda i: -(rank[i, sig] if rank[i, sig] == rank[i, sig] else -1e18))
            equity_now = cash + sum(p["qty"] * (f.close[i, t - 1] if f.close[i, t - 1] == f.close[i, t - 1] else p["price"]) for i, p in held.items())
            slot = equity_now / max_positions
            for i in cand[:room]:
                fill = cm.fill(o[i], buying=True)
                budget = min(slot, cash)
                qty = int(budget // fill)
                if qty < 1:
                    break
                cost = qty * fill
                cash -= cost
                held[i] = {"t": t, "price": fill, "qty": qty, "cost": cost}
        mark = cash + sum(p["qty"] * (c[i] if c[i] == c[i] else p["price"]) for i, p in held.items())
        exposure_days += bool(held)
        peak = max(peak, mark)
        max_dd = max(max_dd, (peak - mark) / peak)
        curve.append((f.dates[t], mark))
    for i in list(held):
        last = f.close[i, T - 1]
        p = held[i]
        value = (last if last == last else p["price"]) * p["qty"]
        trades.append(
            {
                "symbol": f.symbols[i],
                "entry_date": f.dates[p["t"]].isoformat(),
                "entry": _f(p["price"]),
                "exit_date": None,
                "exit": _f(last),
                "qty": p["qty"],
                "pnl": _f(value - p["cost"]),
                "pct": _f((value / p["cost"] - 1) * 100),
                "days": T - 1 - p["t"],
                "reason": "open",
            }
        )
    final = curve[-1][1] if curve else capital
    years = max(1e-9, (f.dates[T - 1] - f.dates[start]).days / 365.25)
    done = [x for x in trades if x["reason"] != "open"]
    wins = [x for x in done if (x["pnl"] or 0) > 0]
    gross_win = sum(x["pnl"] for x in wins)
    gross_loss = -sum(x["pnl"] for x in done if (x["pnl"] or 0) <= 0)
    b0, b1 = bench[start - 1], bench[T - 1]
    step = max(1, len(curve) // 400)
    bench_curve = [(f.dates[t], bench[t] / b0 * capital) for t in range(start, T)] if b0 == b0 else []
    return {
        "from": f.dates[start].isoformat(),
        "to": f.dates[T - 1].isoformat(),
        "capital": capital,
        "final": _f(final),
        "total_pct": _f((final / capital - 1) * 100),
        "cagr_pct": _f(((final / capital) ** (1 / years) - 1) * 100),
        "max_drawdown_pct": _f(max_dd * 100),
        "trades": len(done),
        "open_positions": len(trades) - len(done),
        "win_rate": _f(100 * len(wins) / len(done), 1) if done else None,
        "profit_factor": _f(gross_win / gross_loss) if gross_loss else None,
        "avg_trade_pct": _f(float(np.mean([x["pct"] for x in done]))) if done else None,
        "avg_days": _f(float(np.mean([x["days"] for x in done])), 1) if done else None,
        "exposure_pct": _f(100 * exposure_days / max(1, T - start), 1),
        "charges": _f(charges_total),
        "bench_name": bench_name,
        "bench_pct": _f((b1 / b0 - 1) * 100) if b0 == b0 and b1 == b1 else None,
        "equity": [{"date": d.isoformat(), "value": _f(v)} for d, v in curve[::step]],
        "bench": [{"date": d.isoformat(), "value": _f(v)} for d, v in bench_curve[::step] if v == v],
        "trade_list": sorted(trades, key=lambda x: x["entry_date"], reverse=True)[:500],
        "costs": cm.to_dict(),
        "rule": f"Long only. Signals at a close act at the next open. Up to {max_positions} positions, each about 1/{max_positions} of equity. Stops are checked before targets.",
        "note": SURVIVORSHIP,
    }


# ---- alerts from scripts ------------------------------------------------------------------


async def script_alert_hits(session: AsyncSession, code: str, symbols: list[str] | None) -> list[dict]:
    """alert(cond, text) lines true on the latest session (and not the one before), for
    the given symbols or the whole liquid universe. scan(cond) counts as an alert too:
    a stock newly matching the scan."""
    prog = compile_script(code)
    m = await market(session)
    rows = _filter_rows(m, 0, None, symbols)
    if not rows:
        return []
    f = m.frame.pick(rows).tail(SCAN_SESSIONS)
    out = _run(prog, f, None, code)
    t = f.close.shape[1] - 1
    conds = list(out.alerts)
    if out.scan is not None:
        conds.append(("New match: " + out.title, out.scan))
    hits = []
    for msg, cond in conds:
        now = truthy(cond[:, t])
        before = truthy(cond[:, t - 1]) if t >= 1 else np.zeros_like(now)
        for i in np.nonzero(now & ~before)[0]:
            hits.append({"symbol": f.symbols[i], "message": msg, "date": f.dates[t].isoformat(), "close": _f(f.close[i, t])})
    return hits
