"""Nightly news-engine jobs over Aether's data: reactions, base rates, the results
direction (from the earnings chain), the calendar, promises and event links.

Prices: adjusted closes from daily_prices. The market and each sector are buy-and-hold
equal-weight panels built from the same table: the benchmark's return between two dates
is the average of every stock's own return between them. Works back to 2020 and has no
daily-rebalancing drift."""

from __future__ import annotations

import hashlib
import logging
import re
import time
import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any

import numpy as np
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.news_plugs.store import _json
from news_engine import earnings as E
from news_engine import links as L
from news_engine import promises as P
from news_engine import reactions as R
from news_engine.clock import IST, filing_window

log = logging.getLogger("uvicorn.error")
SKIP_REACTION = ("routine", "kmp_change", "director_change", "board_meeting", "news")


# ---- prices -----------------------------------------------------------------------


async def sessions(session: AsyncSession) -> list[date]:
    return list((await session.execute(text("SELECT DISTINCT trading_date FROM daily_prices ORDER BY 1"))).scalars().all())


async def run_reactions(session: AsyncSession, *, all_events: bool = False) -> int:
    """Reactions for novel events. The market and each sector are buy-and-hold
    equal-weight panels over the same dates (R.PanelBench)."""
    t0 = time.monotonic()
    days = await sessions(session)
    where = "" if all_events else "AND (r.event_id IS NULL OR NOT r.complete)"
    evs = (
        await session.execute(
            text(
                f"""
                SELECT e.id, e.symbol_id, e.published_at FROM ne_event e
                LEFT JOIN ne_reaction r ON r.event_id = e.id
                WHERE e.symbol_id IS NOT NULL AND e.novelty AND NOT (e.type = ANY(:skip)) {where}
                """
            ),
            {"skip": list(SKIP_REACTION)},
        )
    ).all()
    if not evs:
        return 0
    by_sym: dict[uuid.UUID, list] = defaultdict(list)
    for e in evs:
        by_sym[e.symbol_id].append(e)
    # The whole panel: every stock's adjusted close and volume on one date axis.
    meta = (await session.execute(text("SELECT s.id, m.sector FROM symbols s LEFT JOIN symbol_meta m ON m.symbol_id = s.id"))).all()
    row_of = {r.id: i for i, r in enumerate(meta)}
    pos = {d: i for i, d in enumerate(days)}
    S, T = len(meta), len(days)
    C = np.full((S, T), np.nan)
    V = np.zeros((S, T))
    res = await session.stream(text("SELECT symbol_id, trading_date, close * adj_factor, volume / NULLIF(adj_factor, 0) FROM daily_prices"))
    async for part in res.partitions(100000):
        for sid, d, c, v in part:
            i, t = row_of.get(sid), pos.get(d)
            if i is None or t is None or c is None:
                continue
            C[i, t] = float(c)
            V[i, t] = float(v or 0)
    dates = np.array([d.toordinal() for d in days], dtype=np.int64)
    market = R.PanelBench(dates, C)
    sector_rows: dict[str, list[int]] = defaultdict(list)
    for r in meta:
        if r.sector:
            sector_rows[r.sector].append(row_of[r.id])
    sectors = {k: R.PanelBench(dates, C, np.array(v)) for k, v in sector_rows.items() if len(v) >= 5}
    sector_of = {r.id: r.sector for r in meta}
    out: list[dict[str, Any]] = []
    for sid, items in by_sym.items():
        i = row_of.get(sid)
        if i is None:
            continue
        ok = np.isfinite(C[i])
        if ok.sum() < 2:
            continue
        ps = R.PriceSeries(dates[ok], C[i][ok], V[i][ok])
        bench = sectors.get(sector_of.get(sid) or "")
        for e in items:
            m = R.measure(e.published_at, ps, market, bench, days)  # type: ignore[arg-type]
            if m is None:
                continue
            out.append({"event_id": e.id, **{k: m.get(k) for k in ("reaction_date", "base_date", "vol_ratio", "complete")}, **{f"{p}{h}": m.get(f"{p}{h}") for p in ("r", "ar", "as") for h in R.HORIZONS}})
    cols = ["event_id", "reaction_date", "base_date", "vol_ratio", "complete"] + [f"{p}{h}" for p in ("r", "ar", "as") for h in R.HORIZONS]
    stmt = text(
        f"INSERT INTO ne_reaction ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)}) "
        f"ON CONFLICT (event_id) DO UPDATE SET {', '.join(f'{c} = EXCLUDED.{c}' for c in cols[1:])}, computed_at = now()"
    )
    for k in range(0, len(out), 2000):
        await session.execute(stmt, out[k : k + 2000])
    await session.commit()
    log.info("news engine reactions: %s events in %.1fs", len(out), time.monotonic() - t0)
    return len(out)


# ---- results direction (earnings chain) -----------------------------------------------

_Q = text(
    """
    SELECT DISTINCT ON (symbol_id, period_end) symbol_id, period_end, sales_cr AS sales, ebitda_cr AS ebitda, pat_cr AS pat, eps_basic AS eps
    FROM fundamentals_period WHERE period_type = 'Q' AND symbol_id = ANY(:ids)
    ORDER BY symbol_id, period_end, CASE source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END
    """
)


def _qrows(rows) -> dict[uuid.UUID, list[dict]]:
    out: dict[uuid.UUID, list[dict]] = defaultdict(list)
    for r in rows:
        out[r.symbol_id].append({"period_end": r.period_end, **{k: float(getattr(r, k)) if getattr(r, k) is not None else None for k in ("sales", "ebitda", "pat", "eps")}})
    return out


async def run_results_direction(session: AsyncSession, since: date | None = None) -> int:
    """Each results event gets a direction from the quarter's quality grade
    (excellent/good +1, weak -1, mixed 0) and a one-line note."""
    evs = (
        await session.execute(
            text("SELECT id, symbol_id, published_at, facts FROM ne_event WHERE type = 'results' AND symbol_id IS NOT NULL AND published_at >= :s"),
            {"s": datetime.combine(since or date(2019, 1, 1), datetime.min.time(), tzinfo=IST)},
        )
    ).all()
    if not evs:
        return 0
    qs = _qrows((await session.execute(_Q, {"ids": list({e.symbol_id for e in evs})})).all())
    ups = []
    for e in evs:
        quarters = qs.get(e.symbol_id) or []
        i = E.quarter_for(quarters, e.published_at.astimezone(IST).date())
        if i is None:
            continue
        g = E.growth(quarters, i)
        q = E.quality(g)
        d = {"excellent": 1, "good": 1, "weak": -1}.get(q["grade"], 0)
        bits = []
        if g.get("sales_yoy") is not None:
            bits.append(f"sales {g['sales_yoy']:+.0f}%")
        if g.get("turned") == "profit":
            bits.append("turned profitable")
        elif g.get("turned") == "loss":
            bits.append("slipped into loss")
        elif g.get("pat_yoy") is not None:
            bits.append(f"profit {g['pat_yoy']:+.0f}%")
        note = (", ".join(bits) + " vs last year") if bits else None
        facts = dict(e.facts or {})
        facts.update({"grade": q["grade"], "period_end": g["period_end"].isoformat(), "sales_yoy": g.get("sales_yoy"), "pat_yoy": g.get("pat_yoy"), "margin_chg_bps": g.get("margin_chg_bps")})
        if note:
            facts["note"] = note[:1].upper() + note[1:]
        ups.append({"id": e.id, "d": d, "facts": _json(facts)})
    for i in range(0, len(ups), 2000):
        await session.execute(text("UPDATE ne_event SET direction = :d, facts = CAST(:facts AS jsonb) WHERE id = :id"), ups[i : i + 2000])
    # Rewrite the line of results events that now have a note.
    await session.execute(text(
        "UPDATE ne_event e SET line = s.symbol || ' · Results: ' || (e.facts->>'note') FROM symbols s "
        "WHERE s.id = e.symbol_id AND e.type = 'results' AND e.facts ? 'note' AND e.published_at >= :s"
    ), {"s": datetime.combine(since or date(2019, 1, 1), datetime.min.time(), tzinfo=IST)})
    await session.execute(text(
        "UPDATE ne_story st SET title = e.line, direction = e.direction FROM ne_event e "
        "WHERE e.story_id = st.id AND e.novelty AND e.type = 'results' AND e.facts ? 'note' AND e.published_at >= :s"
    ), {"s": datetime.combine(since or date(2019, 1, 1), datetime.min.time(), tzinfo=IST)})
    await session.commit()
    return len(ups)


# ---- base rates -------------------------------------------------------------------------


async def run_base_rates(session: AsyncSession) -> int:
    rows = (
        await session.execute(
            text(
                """
                SELECT e.type, e.direction, e.size_tier, e.published_at, coalesce(m.nse_mcap_cr, m.market_cap_cr) AS mcap,
                       r.ar0, r.ar1, r.ar5, r.ar20, r.ar60
                FROM ne_event e JOIN ne_reaction r ON r.event_id = e.id LEFT JOIN symbol_meta m ON m.symbol_id = e.symbol_id
                WHERE e.novelty
                """
            )
        )
    ).all()

    def cap(m) -> str:
        if m is None:
            return "unknown"
        m = float(m)
        return "large" if m >= 20000 else "mid" if m >= 5000 else "small" if m >= 500 else "micro"

    data = [
        R.ReactionRow(
            type=r.type, dir="+" if r.direction > 0 else "-" if r.direction < 0 else "0", size=r.size_tier or "none", cap=cap(r.mcap),
            window=filing_window(r.published_at), ar={0: r.ar0, 1: r.ar1, 5: r.ar5, 20: r.ar20, 60: r.ar60},
        )
        for r in rows
    ]
    rates = R.base_rates(data)
    await session.execute(text("DELETE FROM ne_base_rate"))
    stmt = text(
        'INSERT INTO ne_base_rate (type, dir, size, cap, "window", n, thin, stats) VALUES (:type, :dir, :size, :cap, :window, :n, :thin, CAST(:stats AS jsonb))'
    )
    payload = [{**{k: x[k] for k in ("type", "dir", "size", "cap", "window", "n", "thin")}, "stats": _json(x["stats"])} for x in rates]
    for i in range(0, len(payload), 2000):
        await session.execute(stmt, payload[i : i + 2000])
    await session.commit()
    return len(rates)


# ---- calendar ---------------------------------------------------------------------------


def monthly_expiries(start: date, end: date) -> list[date]:
    """NSE monthly F&O expiry: the last Tuesday of the month (holidays not applied)."""
    out = []
    y, m = start.year, start.month
    while date(y, m, 1) <= end:
        nxt = date(y + (m == 12), m % 12 + 1, 1)
        d = nxt - timedelta(days=1)
        while d.weekday() != 1:
            d -= timedelta(days=1)
        if start <= d <= end:
            out.append(d)
        y, m = nxt.year, nxt.month
    return out


async def run_calendar(session: AsyncSession, today: date | None = None, days: int = 120) -> int:
    today = today or datetime.now(IST).date()
    start, end = today - timedelta(days=10), today + timedelta(days=days)
    items: list[dict[str, Any]] = []
    for r in (await session.execute(text("SELECT symbol_id, meeting_date, purpose, announced_at FROM board_meetings WHERE meeting_date BETWEEN :a AND :b"), {"a": start, "b": end})).all():
        results = bool(r.purpose and re.search(r"result", r.purpose, re.I))
        items.append({"id": f"bm:{r.symbol_id}:{r.meeting_date}", "symbol_id": r.symbol_id, "day": r.meeting_date, "kind": "results" if results else "board_meeting", "title": (r.purpose or "Board meeting")[:300], "source": "nse_board", "meta": _json({"announced_at": r.announced_at})})
    for r in (await session.execute(text("SELECT symbol_id, ex_date, kind, raw_subject, cash_amount, ratio_num, ratio_den FROM corp_actions WHERE ex_date BETWEEN :a AND :b AND symbol_id IS NOT NULL"), {"a": start, "b": end})).all():
        label = {"dividend": "Ex-dividend", "bonus": "Ex-bonus", "split": "Ex-split", "rights": "Ex-rights", "demerger": "Demerger"}.get(r.kind, r.kind)
        extra = f" ₹{float(r.cash_amount):g}" if r.kind == "dividend" and r.cash_amount else f" {float(r.ratio_num):g}:{float(r.ratio_den):g}" if r.ratio_num and r.ratio_den and r.kind in ("bonus", "rights") else ""
        items.append({"id": f"ca:{r.symbol_id}:{r.ex_date}:{r.kind}", "symbol_id": r.symbol_id, "day": r.ex_date, "kind": f"ex_{r.kind}", "title": f"{label}{extra}", "source": "corp_actions", "meta": _json({"subject": r.raw_subject})})
    for d in monthly_expiries(start, end):
        items.append({"id": f"fno:{d}", "symbol_id": None, "day": d, "kind": "fno_expiry", "title": "Monthly F&O expiry (last Tuesday; check holidays)", "source": "rule", "meta": None})
    # IPO lock-in expiries (computed by SEBI rules from NSE's past-IPO list).
    try:
        import asyncio

        from news_engine.sources import IpoLockins

        ids = {r.symbol: r.id for r in (await session.execute(text("SELECT symbol, id FROM symbols"))).all()}
        for x in await asyncio.to_thread(IpoLockins().schedule):
            if start <= x["date"] <= end and x["symbol"] in ids:
                items.append({"id": f"lock:{x['symbol']}:{x['kind']}", "symbol_id": ids[x["symbol"]], "day": x["date"], "kind": "lockin_expiry", "title": f"{x['label']} (about; by SEBI rules)", "source": "ipo_lockin", "meta": _json({"listing": x["listing"], "kind": x["kind"]})})
    except Exception:
        log.exception("calendar: IPO lock-ins failed")
    # Index changes announced for a coming date.
    for r in (await session.execute(text(
        "SELECT symbol_id, facts, line FROM ne_event WHERE type = 'index_change' AND facts ? 'effective' AND (facts->>'effective')::date BETWEEN :a AND :b"
    ), {"a": start, "b": end})).all():
        items.append({"id": f"idx:{r.symbol_id}:{r.facts['effective']}:{r.facts.get('action')}", "symbol_id": r.symbol_id, "day": date.fromisoformat(r.facts["effective"]), "kind": "index_change", "title": r.line.split(" · ", 1)[-1][:300], "source": "nifty_idx", "meta": _json({"indices": r.facts.get("indices")})})
    latest = (await session.execute(text("SELECT max(trade_date) FROM fno_daily"))).scalar()
    if latest:
        for r in (await session.execute(text("SELECT symbol_id FROM fno_daily WHERE trade_date = :d AND in_ban"), {"d": latest})).all():
            items.append({"id": f"ban:{r.symbol_id}:{latest}", "symbol_id": r.symbol_id, "day": latest, "kind": "fno_ban", "title": "In the F&O ban list", "source": "fno_daily", "meta": None})
    await session.execute(text("DELETE FROM ne_calendar WHERE day BETWEEN :a AND :b"), {"a": start, "b": end})
    stmt = text("INSERT INTO ne_calendar (id, symbol_id, day, kind, title, source, meta) VALUES (:id, :symbol_id, :day, :kind, :title, :source, CAST(:meta AS jsonb)) ON CONFLICT (id) DO UPDATE SET day = EXCLUDED.day, kind = EXCLUDED.kind, title = EXCLUDED.title, meta = EXCLUDED.meta, updated_at = now()")
    for i in range(0, len(items), 2000):
        await session.execute(stmt, items[i : i + 2000])
    await session.commit()
    return len(items)


# ---- promises ---------------------------------------------------------------------------


async def run_promises(session: AsyncSession) -> int:
    rows = (
        await session.execute(
            text(
                "SELECT c.symbol_id, c.broadcast_at, c.nse_url, d.text FROM doc_highlights d JOIN corp_documents c ON c.id = d.doc_id "
                "WHERE c.symbol_id IS NOT NULL AND c.broadcast_at IS NOT NULL AND d.topic IN ('guidance', 'demand', 'margin', 'order_book', 'capacity')"
            )
        )
    ).all()
    by_sym: dict[uuid.UUID, list[P.Promise]] = defaultdict(list)
    seen = set()
    for r in rows:
        for p in P.extract(r.text, r.broadcast_at.astimezone(IST).date(), r.nse_url):
            key = (r.symbol_id, p.metric, p.period, p.said_on, p.low, p.high)
            if key in seen:
                continue
            seen.add(key)
            by_sym[r.symbol_id].append(p)
    if not by_sym:
        return 0
    years = await _years(session, list(by_sym))
    ytd = _ytd(_qrows((await session.execute(_Q, {"ids": list(by_sym)})).all()))
    today = datetime.now(IST).date()
    out = []
    for sid, ps in by_sym.items():
        for p in P.check(ps, years.get(sid, {}), today, ytd.get(sid, {})):
            pid = hashlib.blake2b(f"{sid}|{p.metric}|{p.period}|{p.said_on}|{p.sentence}".encode(), digest_size=16).hexdigest()
            out.append({"id": pid, "symbol_id": sid, "metric": p.metric, "unit": p.unit, "low": p.low, "high": p.high, "period": p.period, "said_on": p.said_on, "sentence": p.sentence, "source": p.source, "status": p.status, "actual": p.actual, "note": p.note})
    stmt = text(
        "INSERT INTO ne_promise (id, symbol_id, metric, unit, low, high, period, said_on, sentence, source, status, actual, note) "
        "VALUES (:id, :symbol_id, :metric, :unit, :low, :high, :period, :said_on, :sentence, :source, :status, :actual, :note) "
        "ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, actual = EXCLUDED.actual, note = EXCLUDED.note, checked_at = now()"
    )
    for i in range(0, len(out), 2000):
        await session.execute(stmt, out[i : i + 2000])
    await session.commit()
    return len(out)


def _ytd(qs: dict[uuid.UUID, list[dict]]) -> dict[uuid.UUID, dict[int, dict]]:
    """Per stock and fiscal year still running (1-3 quarters in): sums of the quarters
    reported and of the same quarters a year earlier."""
    out: dict[uuid.UUID, dict[int, dict]] = defaultdict(dict)
    for sid, quarters in qs.items():
        by_end = {q["period_end"]: q for q in quarters}
        by_fy: dict[int, list[dict]] = defaultdict(list)
        for q in quarters:
            by_fy[P.fiscal_year(q["period_end"])].append(q)
        for fy, qq in by_fy.items():
            if not 1 <= len(qq) <= 3:
                continue
            ly = [next((x for e, x in by_end.items() if 355 <= (q["period_end"] - e).days <= 375), None) for q in qq]
            if any(x is None for x in ly):
                continue

            def tot(rows, k):
                return sum(r[k] for r in rows) if all(r.get(k) is not None for r in rows) else None

            out[sid][fy] = {"quarters": len(qq), "sales": tot(qq, "sales"), "sales_ly": tot(ly, "sales"), "ebitda": tot(qq, "ebitda"), "pat": tot(qq, "pat"), "pat_ly": tot(ly, "pat")}
    return out


async def _years(session: AsyncSession, ids: list) -> dict[uuid.UUID, dict[int, dict[str, float | None]]]:
    """Fiscal-year figures: annual rows (period_end in March), else the sum of four quarters."""
    out: dict[uuid.UUID, dict[int, dict[str, float | None]]] = defaultdict(dict)
    rows = (
        await session.execute(
            text(
                "SELECT DISTINCT ON (symbol_id, period_end) symbol_id, period_end, sales_cr, ebitda_cr, pat_cr FROM fundamentals_period "
                "WHERE period_type = 'Y' AND symbol_id = ANY(:ids) AND extract(month from period_end) = 3 "
                "ORDER BY symbol_id, period_end, CASE source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END"
            ),
            {"ids": ids},
        )
    ).all()
    for r in rows:
        out[r.symbol_id][r.period_end.year] = {"sales": float(r.sales_cr) if r.sales_cr else None, "ebitda": float(r.ebitda_cr) if r.ebitda_cr is not None else None, "pat": float(r.pat_cr) if r.pat_cr is not None else None}
    qs = _qrows((await session.execute(_Q, {"ids": ids})).all())
    for sid, quarters in qs.items():
        by_fy: dict[int, list[dict]] = defaultdict(list)
        for q in quarters:
            by_fy[P.fiscal_year(q["period_end"])].append(q)
        for fy, qq in by_fy.items():
            if fy in out[sid] or len(qq) != 4:
                continue
            tot = lambda k: sum(q[k] for q in qq) if all(q.get(k) is not None for q in qq) else None  # noqa: E731
            out[sid][fy] = {"sales": tot("sales"), "ebitda": tot("ebitda"), "pat": tot("pat")}
    return out


# ---- links ------------------------------------------------------------------------------


async def run_links(session: AsyncSession, days: int = 730) -> int:
    since = datetime.now(IST) - timedelta(days=days)
    rows = (
        await session.execute(
            text("SELECT id, entity, type, published_at, rule FROM ne_event WHERE novelty AND symbol_id IS NOT NULL AND published_at >= :s AND type = ANY(:t)"),
            {"s": since, "t": list({a for a, *_ in L.RULES} | {b for _, b, *_ in L.RULES})},
        )
    ).all()
    found = L.link_events([{"id": r.id, "entity": r.entity, "type": r.type, "at": r.published_at, "rule": r.rule} for r in rows])
    stmt = text("INSERT INTO ne_link (src, dst, kind) VALUES (:src, :dst, :kind) ON CONFLICT DO NOTHING")
    payload = [{"src": a, "dst": b, "kind": k} for a, b, k in found]
    for i in range(0, len(payload), 2000):
        await session.execute(stmt, payload[i : i + 2000])
    await session.commit()
    return len(payload)


async def nightly(session: AsyncSession) -> dict[str, int]:
    out = {}
    for name, fn in (("results", run_results_direction), ("reactions", run_reactions), ("base_rates", run_base_rates), ("calendar", run_calendar), ("promises", run_promises), ("links", run_links)):
        try:
            out[name] = await fn(session)
        except Exception:
            await session.rollback()
            log.exception("news engine nightly %s failed", name)
            out[name] = -1
    return out


# ---- re-label with the current rules ---------------------------------------------------


async def run_reclassify(session: AsyncSession, since: date | None = None) -> int:
    """Run today's classifier over stored filings and headlines and update the events
    whose type or rule changed (after a rule fix). Structured data rows and events a
    PDF already decided are left alone. Month by month, to keep memory small."""
    from app.news_plugs.entities import AetherResolver
    from news_engine import classify as C
    from news_engine import extract, score, taxonomy
    from news_engine.model import Event, Item
    from news_engine.pipeline import Engine

    engine = Engine(await AetherResolver.load(session))
    start = since or (await session.execute(text("SELECT min(published_at)::date FROM ne_event"))).scalar() or date(2020, 1, 1)
    end = datetime.now(IST).date()
    changed = 0
    d = date(start.year, start.month, 1)
    while d <= end:
        nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
        rows = (
            await session.execute(
                text(
                    """
                    SELECT e.id AS event_id, e.entity, e.type AS ev_type, e.rule AS ev_rule, e.novelty, e.relevance, e.confirmed, e.story_id,
                           i.id, i.source, i.family, i.trust, i.kind, i.published_at, i.seen_at, i.title, i.body, i.category, i.url, i.data, i.hash
                    FROM ne_event e JOIN ne_item i ON i.id = e.item_id
                    WHERE e.published_at >= :a AND e.published_at < :b AND e.rule <> 'data' AND e.rule NOT LIKE '%+pdf' AND i.kind <> 'data'
                    """
                ),
                {"a": datetime.combine(d, datetime.min.time(), tzinfo=IST), "b": datetime.combine(nxt, datetime.min.time(), tzinfo=IST)},
            )
        ).mappings().all()
        ups = []
        for r in rows:
            item = Item(
                id=r["id"], source=r["source"], family=r["family"], trust=r["trust"], kind=r["kind"], published_at=r["published_at"],
                seen_at=r["seen_at"], title=r["title"], body=r["body"] or "", category=r["category"] or "", url=r["url"],
                data=dict(r["data"] or {}), hints={}, hash=r["hash"],
            )
            code, rule, dir_override = engine.classifier.classify(item)
            if code == r["ev_type"] and rule == r["ev_rule"]:
                continue
            t = taxonomy.get(code)
            facts = extract.facts_for(code, item.text, item.data)
            direction = dir_override if dir_override is not None else C.direction_for(code, item.text, t.direction)
            ev = Event(
                id=r["event_id"], item_id=r["id"], entity=r["entity"], type=code, group=t.group, direction=direction, facts=facts, rule=rule,
                published_at=r["published_at"], seen_at=r["seen_at"], trust=r["trust"], family=r["family"], relevance=r["relevance"],
                novelty=r["novelty"], confirmed=r["confirmed"], title=item.title, url=item.url, story_id=r["story_id"],
            )
            ent = engine.resolver.get(r["entity"]) if not r["entity"].startswith(("sector:", "market")) else None
            score.size(ev, ent)
            score.priority(ev, repeat=not r["novelty"])
            ev.line = engine.writer.line(ev, ent)
            ups.append({
                "id": ev.id, "type": code, "grp": t.group, "rule": rule[:120], "facts": _json(facts), "direction": direction,
                "size_tier": ev.size_tier, "size_pct": ev.size_pct, "size_base": ev.size_base, "priority": ev.priority,
                "score": _json(ev.score), "line": ev.line, "story_id": r["story_id"], "novelty": r["novelty"],
            })
        if ups:
            await session.execute(text(
                "UPDATE ne_event SET type = :type, grp = :grp, rule = :rule, facts = CAST(:facts AS jsonb), direction = :direction, "
                "size_tier = :size_tier, size_pct = :size_pct, size_base = :size_base, priority = :priority, score = CAST(:score AS jsonb), line = :line WHERE id = :id"
            ), ups)
            firsts = [u for u in ups if u["novelty"]]
            if firsts:
                await session.execute(text(
                    "UPDATE ne_story SET type = :type, title = :line, priority = :priority, direction = :direction WHERE id = :story_id"
                ), firsts)
            await session.commit()
            changed += len(ups)
        d = nxt
    log.info("news engine reclassify: %s events changed", changed)
    return changed
