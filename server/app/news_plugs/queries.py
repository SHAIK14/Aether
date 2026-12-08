"""Read side of the news engine for Aether: what the REST routes, the chart layer
and the MCP tools return. Reads only what the worker stored."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from news_engine import earnings as E
from news_engine import links as L
from news_engine import promises as P
from news_engine import reactions as R
from news_engine import taxonomy
from news_engine.clock import IST, filing_window

EVENT_COLS = """
    e.id, e.story_id, e.type, e.grp, e.direction, e.facts, e.rule, e.published_at, e.seen_at, e.trust, e.family,
    e.relevance, e.size_tier, e.size_pct, e.size_base, e.priority, e.score, e.novelty, e.confirmed, e.line, e.title, e.url,
    e.entity, s.symbol, s.name, m.sector, coalesce(m.nse_mcap_cr, m.market_cap_cr) AS mcap,
    st.n_items, st.sources AS story_sources, st.confirmed AS story_confirmed, st.title AS story_title,
    r.r0, r.r1, r.r5, r.r20, r.r60, r.ar0, r.ar1, r.ar5, r.ar20, r.ar60, r.as1, r.as5, r.as20, r.vol_ratio, r.reaction_date
"""
EVENT_FROM = """
    FROM ne_event e
    LEFT JOIN symbols s ON s.id = e.symbol_id
    LEFT JOIN symbol_meta m ON m.symbol_id = e.symbol_id
    LEFT JOIN ne_story st ON st.id = e.story_id
    LEFT JOIN ne_reaction r ON r.event_id = e.id
"""


def cap_band(m) -> str:
    if m is None:
        return "unknown"
    m = float(m)
    return "large" if m >= 20000 else "mid" if m >= 5000 else "small" if m >= 500 else "micro"


def _num(v):
    return float(v) if v is not None else None


def event_json(r) -> dict[str, Any]:
    t = taxonomy.get(r["type"])
    out = {
        "id": r["id"], "story_id": r["story_id"], "type": r["type"], "type_label": t.label, "group": r["grp"], "mark": t.mark,
        "direction": r["direction"], "facts": r["facts"] or {}, "rule": r["rule"], "published_at": r["published_at"], "seen_at": r["seen_at"],
        "trust": r["trust"], "family": r["family"], "relevance": r["relevance"], "size_tier": r["size_tier"], "size_pct": _num(r["size_pct"]),
        "size_base": r["size_base"], "priority": r["priority"], "score": r["score"] or {}, "novelty": r["novelty"], "confirmed": r["confirmed"],
        "line": r["line"], "title": r["title"], "url": r["url"], "entity": r["entity"], "symbol": r["symbol"], "name": r["name"], "sector": r["sector"],
        "cap": cap_band(r["mcap"]), "window": filing_window(r["published_at"]),
        "story": {"items": r["n_items"], "sources": r["story_sources"] or [], "confirmed": r["story_confirmed"], "title": r["story_title"]},
        "latency_s": max(0, round((r["seen_at"] - r["published_at"]).total_seconds())) if r["seen_at"] and r["published_at"] else None,
    }
    if r["reaction_date"] is not None:
        out["reaction"] = {k: r[k] for k in ("r0", "r1", "r5", "r20", "r60", "ar0", "ar1", "ar5", "ar20", "ar60", "as1", "as5", "as20", "vol_ratio")}
        out["reaction"]["date"] = r["reaction_date"]
    return out


async def _rates_for(session: AsyncSession, events: list[dict[str, Any]]) -> None:
    """Adds 'base_rate' to each event: the most specific group with enough history."""
    types = list({e["type"] for e in events})
    if not types:
        return
    rows = (await session.execute(text("SELECT * FROM ne_base_rate WHERE type = ANY(:t)"), {"t": types})).mappings().all()
    idx = {(r["type"], r["dir"], r["size"], r["cap"], r["window"]): r for r in rows}
    for e in events:
        d = "+" if e["direction"] > 0 else "-" if e["direction"] < 0 else "0"
        size = e["size_tier"] or "none"
        for key in ((e["type"], "*", size, e["cap"], "*"), (e["type"], "*", size, "*", "*"), (e["type"], d, "*", e["cap"], "*"), (e["type"], d, "*", "*", "*"), (e["type"], "*", "*", "*", "*")):
            r = idx.get(key)
            if r and not r["thin"]:
                e["base_rate"] = {"key": dict(zip(("type", "dir", "size", "cap", "window"), key)), "n": r["n"], "stats": r["stats"], "text": R.describe(dict(r), taxonomy.get(e["type"]).label)}
                break


async def feed(
    session: AsyncSession, *, symbols: list[str] | None = None, types: list[str] | None = None, groups: list[str] | None = None,
    min_priority: int = 0, since: datetime | None = None, before: datetime | None = None, limit: int = 100,
    include_routine: bool = False, stories_only: bool = True, family: str | None = None, sector: str | None = None,
) -> list[dict[str, Any]]:
    where = ["e.priority >= :mp"]
    p: dict[str, Any] = {"mp": min_priority, "lim": min(limit, 3000)}
    if stories_only:
        where.append("e.novelty")
    if not include_routine:
        where.append("e.type NOT IN ('routine')")
    if symbols:
        where.append("s.symbol = ANY(:syms)")
        p["syms"] = [x.upper() for x in symbols]
    if types:
        where.append("e.type = ANY(:types)")
        p["types"] = types
    if groups:
        where.append("e.grp = ANY(:groups)")
        p["groups"] = groups
    if since:
        where.append("e.published_at >= :since")
        p["since"] = since
    if before:
        where.append("e.published_at < :before")
        p["before"] = before
    if family:
        where.append("e.family = :fam")
        p["fam"] = family
    if sector:
        where.append("(m.sector = :sec OR e.entity = :sec_ent)")
        p["sec"], p["sec_ent"] = sector, f"sector:{sector}"
    rows = (await session.execute(text(f"SELECT {EVENT_COLS} {EVENT_FROM} WHERE {' AND '.join(where)} ORDER BY e.published_at DESC LIMIT :lim"), p)).mappings().all()
    out = [event_json(r) for r in rows]
    await _rates_for(session, out)
    return out


async def story(session: AsyncSession, story_id: str) -> dict[str, Any] | None:
    st = (await session.execute(text("SELECT * FROM ne_story WHERE id = :id"), {"id": story_id})).mappings().first()
    if st is None:
        return None
    evs = [event_json(r) for r in (await session.execute(text(f"SELECT {EVENT_COLS} {EVENT_FROM} WHERE e.story_id = :id ORDER BY e.published_at"), {"id": story_id})).mappings().all()]
    await _rates_for(session, evs)
    items = (await session.execute(text(
        "SELECT i.id, i.source, i.family, i.trust, i.kind, i.published_at, i.seen_at, i.title, i.category, i.url FROM ne_item i "
        "JOIN ne_story_item x ON x.item_id = i.id WHERE x.story_id = :id ORDER BY i.published_at"
    ), {"id": story_id})).mappings().all()
    ids = [e["id"] for e in evs]
    links = (await session.execute(text(
        "SELECT l.kind, l.src, l.dst, a.line AS src_line, a.published_at AS src_at, b.line AS dst_line, b.published_at AS dst_at "
        "FROM ne_link l JOIN ne_event a ON a.id = l.src JOIN ne_event b ON b.id = l.dst WHERE l.src = ANY(:ids) OR l.dst = ANY(:ids)"
    ), {"ids": ids})).mappings().all()
    return {
        "story": {k: st[k] for k in ("id", "entity", "type", "first_seen", "last_seen", "first_source", "families", "sources", "n_items", "confirmed", "title", "priority", "direction")}
        | {"amount_cr": _num(st["amount_cr"]), "type_label": taxonomy.get(st["type"]).label},
        "events": evs,
        "items": [dict(i) for i in items],
        "links": [dict(x) for x in links],
    }


async def timeline(session: AsyncSession, symbol: str, days: int = 730, min_priority: int = 15) -> dict[str, Any]:
    since = datetime.now(IST) - timedelta(days=days)
    evs = await feed(session, symbols=[symbol], since=since, min_priority=min_priority, limit=500)
    sid = (await session.execute(text("SELECT id FROM symbols WHERE symbol = :s"), {"s": symbol.upper()})).scalar()
    upcoming = await calendar(session, symbols=[symbol], start=datetime.now(IST).date(), end=datetime.now(IST).date() + timedelta(days=90)) if sid else []
    return {"symbol": symbol.upper(), "events": evs, "upcoming": upcoming}


async def calendar(session: AsyncSession, *, symbols: list[str] | None = None, start: date | None = None, end: date | None = None, kinds: list[str] | None = None, limit: int = 1000) -> list[dict[str, Any]]:
    start = start or datetime.now(IST).date()
    end = end or start + timedelta(days=30)
    where = ["c.day BETWEEN :a AND :b"]
    p: dict[str, Any] = {"a": start, "b": end, "lim": limit}
    if symbols:
        where.append("(s.symbol = ANY(:syms) OR c.symbol_id IS NULL)")
        p["syms"] = [x.upper() for x in symbols]
    if kinds:
        where.append("c.kind = ANY(:kinds)")
        p["kinds"] = kinds
    rows = (await session.execute(text(
        f"SELECT c.*, s.symbol, s.name FROM ne_calendar c LEFT JOIN symbols s ON s.id = c.symbol_id WHERE {' AND '.join(where)} ORDER BY c.day, s.symbol LIMIT :lim"
    ), p)).mappings().all()
    out = [{k: r[k] for k in ("id", "day", "kind", "title", "source", "symbol", "name", "meta")} for r in rows]
    # Past reactions to the same kind of event for that stock: "last 4 results: +6%, -3% ..."
    res_syms = [r["symbol_id"] for r in rows if r["kind"] == "results" and r["symbol_id"] is not None]
    if res_syms:
        past = (await session.execute(text(
            """
            SELECT e.symbol_id, e.published_at, r.r1, r.ar1 FROM ne_event e JOIN ne_reaction r ON r.event_id = e.id
            WHERE e.type = 'results' AND e.novelty AND e.symbol_id = ANY(:ids) ORDER BY e.published_at DESC
            """
        ), {"ids": res_syms})).all()
        by: dict[Any, list] = defaultdict(list)
        for x in past:
            if len(by[x.symbol_id]) < 4:
                by[x.symbol_id].append({"date": x.published_at.astimezone(IST).date(), "r1": x.r1, "ar1": x.ar1})
        for o, r in zip(out, rows):
            if r["kind"] == "results" and r["symbol_id"] in by:
                o["past_reactions"] = by[r["symbol_id"]]
    return out


async def promises(session: AsyncSession, symbol: str) -> dict[str, Any]:
    rows = (await session.execute(text(
        "SELECT p.* FROM ne_promise p JOIN symbols s ON s.id = p.symbol_id WHERE s.symbol = :s ORDER BY p.said_on DESC"
    ), {"s": symbol.upper()})).mappings().all()
    ps = [P.Promise(r["metric"], r["unit"], r["low"], r["high"], r["period"], r["said_on"], r["sentence"], r["source"], r["status"], r["actual"], r["note"]) for r in rows]
    return {
        "symbol": symbol.upper(),
        "credibility": P.credibility(ps),
        "promises": [{**{k: r[k] for k in ("metric", "unit", "low", "high", "period", "said_on", "sentence", "source", "status", "actual", "note")}, "range": P.fmt_range(p)} for r, p in zip(rows, ps)],
    }


async def base_rates(session: AsyncSession, *, type: str | None = None, size: str | None = None, cap: str | None = None, dir: str | None = None, window: str | None = None, min_n: int = 0) -> list[dict[str, Any]]:
    where, p = ["n >= :n"], {"n": min_n}
    for k, v in (("type", type), ("size", size), ("cap", cap), ("dir", dir), ("window", window)):
        if v is not None:
            where.append(f'"{k}" = :{k}')
            p[k] = v
    rows = (await session.execute(text(f"SELECT * FROM ne_base_rate WHERE {' AND '.join(where)} ORDER BY type, n DESC"), p)).mappings().all()
    return [{**dict(r), "label": taxonomy.get(r["type"]).label, "group": taxonomy.get(r["type"]).group, "text": R.describe(dict(r), taxonomy.get(r["type"]).label)} for r in rows]


async def cockpit(session: AsyncSession, symbol: str, event_id: str | None = None) -> dict[str, Any] | None:
    """The earnings chain for one results event (the latest when none is given)."""
    sym = symbol.upper()
    q = f"SELECT {EVENT_COLS} {EVENT_FROM} WHERE s.symbol = :s AND e.type = 'results' AND e.novelty" + (" AND e.id = :id" if event_id else "") + " ORDER BY e.published_at DESC LIMIT 1"
    r = (await session.execute(text(q), {"s": sym, "id": event_id})).mappings().first()
    if r is None:
        return None
    ev = event_json(r)
    sid = (await session.execute(text("SELECT id FROM symbols WHERE symbol = :s"), {"s": sym})).scalar()
    from app.news_plugs.jobs import _Q, _qrows

    quarters = _qrows((await session.execute(_Q, {"ids": [sid]})).all()).get(sid, [])
    filed = ev["published_at"].astimezone(IST)
    i = E.quarter_for(quarters, filed.date())
    g = E.growth(quarters, i) if i is not None else None
    annual = (await session.execute(text(
        "SELECT DISTINCT ON (period_end) period_end, sales_cr, pat_cr, cfo_cr, total_debt_cr FROM fundamentals_period "
        "WHERE symbol_id = :id AND period_type = 'Y' ORDER BY period_end DESC, CASE source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END LIMIT 2"
    ), {"id": sid})).all()
    ann = None
    if annual:
        a0 = annual[0]
        a1 = annual[1] if len(annual) > 1 else None
        ann = {
            "cfo": _num(a0.cfo_cr), "pat": _num(a0.pat_cr), "debt": _num(a0.total_debt_cr), "sales": _num(a0.sales_cr),
            "debt_growth": E._g(_num(a0.total_debt_cr), _num(a1.total_debt_cr)) if a1 else None,
            "sales_growth": E._g(_num(a0.sales_cr), _num(a1.sales_cr)) if a1 else None,
        }
    quality = E.quality(g, ann) if g else {"grade": "unknown", "flags": [], "points": 0}
    surprise = {"sales": E.surprise(quarters, i, "sales"), "pat": E.surprise(quarters, i, "pat")} if i is not None else {}
    past = (await session.execute(text(
        "SELECT e.published_at, r.r1, r.ar1, r.ar5, r.ar20 FROM ne_event e LEFT JOIN ne_reaction r ON r.event_id = e.id "
        "WHERE e.symbol_id = :id AND e.type = 'results' AND e.novelty AND e.published_at < :t ORDER BY e.published_at DESC LIMIT 8"
    ), {"id": sid, "t": ev["published_at"]})).all()
    timing = E.filing_time(ev["published_at"], [x.published_at for x in past])
    runup = await _runup(session, sid, filed.date())
    prom = await promises(session, sym)
    reaction = ev.get("reaction") or {}
    readings = {"quality": quality["grade"], "surprise_pct": (surprise.get("sales") or {}).get("surprise_pct"), "credibility": prom["credibility"]["pct"], "runup_pct": runup, "ar1": reaction.get("ar1"), "ar20": reaction.get("ar20")}
    return {
        "symbol": sym, "event": ev,
        "before": {"runup_20d_vs_market": runup, "past_reactions": [{"date": x.published_at.astimezone(IST).date(), "r1": x.r1, "ar1": x.ar1, "ar5": x.ar5, "ar20": x.ar20} for x in past[:4]]},
        "quality": {"growth": g, **quality},
        "surprise": surprise,
        "guidance": {"credibility": prom["credibility"], "open": [p for p in prom["promises"] if p["status"] in ("open", "raised", "cut", "on_track", "behind")][:6]},
        "reaction": reaction,
        "timing": timing,
        "disagreement": E.disagreement(readings),
        "labels": {"surprise": "Against the company's own trend (same quarter last year grown at its recent pace), not analyst consensus."},
    }


async def _runup(session: AsyncSession, sid, d: date) -> float | None:
    rows = (await session.execute(text(
        "SELECT trading_date, close * adj_factor AS c FROM daily_prices WHERE symbol_id = :id AND trading_date < :d ORDER BY trading_date DESC LIMIT 21"
    ), {"id": sid, "d": d})).all()
    if len(rows) < 21:
        return None
    a, b = float(rows[-1].c), float(rows[0].c)
    m = (await session.execute(text(
        "SELECT (SELECT close FROM index_prices WHERE code = 'NIFTY500' AND trading_date <= :b ORDER BY trading_date DESC LIMIT 1) / "
        "NULLIF((SELECT close FROM index_prices WHERE code = 'NIFTY500' AND trading_date <= :a ORDER BY trading_date DESC LIMIT 1), 0)"
    ), {"a": rows[-1].trading_date, "b": rows[0].trading_date})).scalar()
    stock = b / a - 1
    return round((stock - (float(m) - 1 if m else 0)) * 100, 1)


async def clusters(session: AsyncSession, days: int = 10) -> list[dict[str, Any]]:
    since = datetime.now(IST) - timedelta(days=days)
    rows = (await session.execute(text(
        "SELECT e.id, e.entity, e.type, e.published_at, m.sector, s.symbol FROM ne_event e JOIN symbols s ON s.id = e.symbol_id "
        "LEFT JOIN symbol_meta m ON m.symbol_id = e.symbol_id WHERE e.novelty AND e.published_at >= :s AND e.priority >= 30"
    ), {"s": since})).all()
    sym = {r.entity: r.symbol for r in rows}
    out = L.sector_clusters([{"id": r.id, "entity": r.entity, "type": r.type, "at": r.published_at} for r in rows], {r.entity: r.sector for r in rows})
    for c in out:
        c["symbols"] = [sym[e] for e in c["entities"]]
        c["label"] = f"{len(c['symbols'])} {c['sector']} companies: {taxonomy.get(c['type']).label.lower()} in {max(1, (c['to'] - c['from']).days + 1)} days"
    return sorted(out, key=lambda c: c["to"], reverse=True)


async def health(session: AsyncSession) -> dict[str, Any]:
    src = [dict(r.data) | {"updated_at": r.updated_at} for r in (await session.execute(text("SELECT data, updated_at FROM ne_source_health ORDER BY name"))).all()]
    today = datetime.now(IST).replace(hour=0, minute=0, second=0, microsecond=0)
    counts = (await session.execute(text(
        """
        SELECT count(*) AS events, count(*) FILTER (WHERE novelty) AS stories,
               count(*) FILTER (WHERE novelty AND priority >= 50) AS important,
               count(*) FILTER (WHERE NOT novelty) AS repeats,
               count(*) FILTER (WHERE type = 'routine' OR priority < 20) AS noise,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM seen_at - published_at))
                   FILTER (WHERE NOT backfilled AND family IN ('nse', 'bse') AND seen_at >= published_at) AS filing_latency_s
        FROM ne_event WHERE published_at >= :t
        """
    ), {"t": today})).mappings().one()
    alerts = (await session.execute(text(
        "SELECT count(*) AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM alerted_at - published_at)) AS p50 FROM ne_alert WHERE alerted_at >= :t AND kind <> 'digest'"
    ), {"t": today})).mappings().one()
    totals = (await session.execute(text("SELECT (SELECT count(*) FROM ne_item) AS items, (SELECT count(*) FROM ne_story) AS stories, (SELECT count(*) FROM ne_reaction) AS reactions, (SELECT count(*) FROM ne_base_rate) AS base_rates, (SELECT count(*) FROM ne_promise) AS promises, (SELECT max(published_at) FROM ne_event) AS latest"))).mappings().one()
    return {"sources": src, "today": dict(counts) | {"alerts": alerts["n"], "alert_latency_s": alerts["p50"]}, "totals": dict(totals)}


async def digest(session: AsyncSession, user_id: str, now: datetime | None = None) -> dict[str, Any]:
    from news_engine.alerts import digest as build

    now = now or datetime.now(IST)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    lists = (await session.execute(text("SELECT value FROM user_store WHERE user_id = :u AND key = 'chart.watchlists'"), {"u": user_id})).scalar() or []
    watch = {s for w in lists for s in (w.get("symbols") or [])}
    evs = await feed(session, since=start, min_priority=40, limit=300)
    tomorrow = now.date() + timedelta(days=1)
    while tomorrow.weekday() >= 5:
        tomorrow += timedelta(days=1)
    up = await calendar(session, symbols=sorted(watch) or None, start=tomorrow, end=tomorrow)
    return build(evs, up, watch)


async def send_digests(session: AsyncSession, now: datetime) -> int:
    from app.application.services.alert_service import append_log, push_message
    from app.core.config import settings

    users = set(settings.admin_user_id_set) | {r.user_id for r in (await session.execute(text("SELECT user_id FROM user_store WHERE key = 'news.subscriptions'"))).all()}
    n = 0
    for uid in users:
        d = await digest(session, uid, now)
        if not d["top"] and not d["watchlist"] and not d["tomorrow"]:
            continue
        lines = [e["line"] for e in (d["watchlist"] or d["top"])[:5]]
        body = "\n".join(lines) + (f"\nTomorrow: {len(d['tomorrow'])} events on your watchlist" if d["tomorrow"] else "")
        await append_log(session, uid, [{"time": int(now.timestamp() * 1000), "symbol": None, "text": f"News digest: {d['counts']['events']} events today, {d['counts']['watchlist']} on your watchlist", "source": "news", "note": body[:500]}])
        await session.execute(text(
            "INSERT INTO ne_alert (user_id, story_id, event_id, kind, text, priority, published_at, seen_at, alerted_at, pushed) "
            "VALUES (:u, :s, '', 'digest', :t, 0, :n, :n, :n, true) ON CONFLICT DO NOTHING"
        ), {"u": uid, "s": f"d{now.date().isoformat()}", "t": body[:2000], "n": now})
        await session.commit()
        try:
            await push_message(session, uid, "Aether news digest", body[:600], "/news")
        except Exception:  # noqa: BLE001
            pass
        n += 1
    return n


async def stories_for_symbols(session: AsyncSession, symbols: list[str], *, days: int = 30, min_priority: int = 35) -> dict[str, dict[str, Any]]:
    """Each stock's most important story (news engine) in the last `days`, with what
    that kind of event usually does. For the dashboard's "why" lines."""
    if not symbols:
        return {}
    since = datetime.now(IST) - timedelta(days=days)
    rows = (await session.execute(text(
        f"SELECT DISTINCT ON (s.symbol) {EVENT_COLS} {EVENT_FROM} "
        "WHERE s.symbol = ANY(:syms) AND e.novelty AND e.priority >= :mp AND e.published_at >= :since AND e.type <> 'routine' "
        "ORDER BY s.symbol, e.priority DESC, e.published_at DESC"
    ), {"syms": [x.upper() for x in symbols], "mp": min_priority, "since": since})).mappings().all()
    evs = [event_json(r) for r in rows]
    await _rates_for(session, evs)
    out: dict[str, dict[str, Any]] = {}
    for e in evs:
        br = e.get("base_rate") or {}
        h20 = (br.get("stats") or {}).get("h20") or {}
        line = e["story"]["title"] or e["line"]
        if e["symbol"] and line.startswith(f"{e['symbol']} · "):
            line = line[len(e["symbol"]) + 3 :]
        line = line.replace(" · unconfirmed, news only", "").replace("unconfirmed, news only: ", "").replace("unconfirmed, news only", "").strip(" ·:")
        for lead in (f"{e['type_label']}: ", f"{e['type_label']} · ", e["type_label"]):
            if line.startswith(lead):  # the label is shown on its own; don't repeat it
                line = line[len(lead):].lstrip(" ·:")
                break
        if not line:  # nothing beyond the type: show the headline or filing subject
            line = (e["title"] or e["type_label"])[:200]
        out[e["symbol"]] = {
            "story_id": e["story_id"], "type": e["type"], "label": e["type_label"], "line": line, "priority": e["priority"],
            "direction": e["direction"], "url": e["url"], "published_at": e["published_at"], "confirmed": e["story"]["confirmed"],
            "sources": len(e["story"]["sources"]), "base_rate": br.get("text"), "usual_20d": h20.get("mean"), "usual_n": h20.get("n"),
        }
    return out
