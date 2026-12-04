"""The news engine's worker inside Aether: polls every source on its own timer (NSE
about every 12 s and BSE every 25 s in market hours), runs the pipeline, saves, sends
one alert per story, reads the PDF of rating and order filings that state nothing in
their summary, and runs the nightly jobs after the close.

Started from the API lifespan next to the desk scheduler (app/main.py). Remove that
line and the engine stops; nothing else in Aether depends on it running."""

from __future__ import annotations

import asyncio
import logging
import time as _time
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import SessionLocal
from app.news_plugs import store
from app.news_plugs.entities import AetherResolver
from app.news_plugs.sources import DbSource, db_sources
from news_engine import alerts as A
from news_engine import taxonomy
from news_engine.clock import IST, SystemClock
from news_engine.model import Item, RawItem
from news_engine.pipeline import Engine, StoryIndex
from news_engine.poller import Poller
from news_engine.sources import BingNews, BseAnnouncements, GoogleNews, GovReleases, IpoLockins, NiftyIndexChanges, NseAnnouncements, NseSurveillance, PublisherNews, SebiOrders

log = logging.getLogger("uvicorn.error")

SUBS_KEY = "news.subscriptions"
WATCHLISTS_KEY = "chart.watchlists"
INDEX_DAYS = 8
ENRICH_PER_TICK = 4
NIGHTLY_AFTER = (20, 30)
DIGEST_AT = (18, 30)


class NewsRunner:
    def __init__(self) -> None:
        self.clock = SystemClock()
        self._gnews: list[tuple[str, str]] = []
        self.http_sources = [
            NseAnnouncements(), BseAnnouncements(), PublisherNews(), GoogleNews(lambda: list(self._gnews)), BingNews(lambda: list(self._gnews)),
            GovReleases(), SebiOrders(), NseSurveillance(), NiftyIndexChanges(), IpoLockins(),
        ]
        self.poller = Poller(self.http_sources + db_sources(), backups={"nse_ann": ["bse_ann"], "news_rss": ["google_news", "bing_news"], "google_news": ["bing_news"]})
        self.resolver: AetherResolver | None = None
        self._resolver_t = 0.0
        self.engine: Engine | None = None
        self.index: StoryIndex | None = None
        self._first: set[str] = {s.name for s in self.poller.sources.values()}
        self._nightly_day: date | None = None
        self._digest_day: date | None = None
        self._stop = asyncio.Event()
        self._busy = asyncio.Lock()
        self.last_batch: dict[str, Any] = {}

    def stop(self) -> None:
        self._stop.set()

    async def run_forever(self) -> None:
        await asyncio.sleep(20)
        log.info("news engine on: %s sources", len(self.poller.sources))
        while not self._stop.is_set():
            try:
                await self.tick()
            except Exception:
                log.exception("news engine tick failed")
            try:
                await asyncio.wait_for(self._stop.wait(), timeout=4)
            except TimeoutError:
                pass

    async def _ready(self, session: AsyncSession, now: datetime) -> None:
        if self.resolver is None or _time.monotonic() - self._resolver_t > 6 * 3600:
            self.resolver = await AetherResolver.load(session)
            self._resolver_t = _time.monotonic()
            self.engine = Engine(self.resolver)
        if self.index is None:
            self.index = StoryIndex(await store.recent_stories(session, now - timedelta(days=INDEX_DAYS)))
        if self.index is not None and now.minute == 0 and now.second < 5:
            self.index.prune(now - timedelta(days=INDEX_DAYS))

    async def tick(self) -> None:
        if self._busy.locked():
            return
        async with self._busy:
            now = datetime.now(IST)
            due = self.poller.due(now, self.clock.market_hours(now))
            if due:
                async with SessionLocal() as session:
                    await self._ready(session, now)
                    await self._refresh_queries(session)
                    await self._poll(session, due, now)
            await self._enrich()
            await self._maybe_digest(now)
            await self._maybe_nightly(now)

    async def _poll(self, session: AsyncSession, due: list, now: datetime) -> None:
        raws: list[RawItem] = []
        for src in due:
            try:
                if isinstance(src, DbSource):
                    items = await src.fetch(session, now - src.lookback)
                else:
                    items = await asyncio.to_thread(src.poll, self.poller.cursor.get(src.name))
            except Exception as e:  # noqa: BLE001 -- one source failing must not stop the others
                await session.rollback()
                self.poller.record_fail(src.name, datetime.now(IST), f"{type(e).__name__}: {e}")
                continue
            first = src.name in self._first
            if first:
                # The first poll after a start returns what was already there: store it,
                # but don't alert on it or count it as live latency.
                snapshot = getattr(src, "snapshot_first", False)
                for it in items:
                    if snapshot:
                        it.data = {**it.data, "type": "routine"}
                    it.backfilled = True
                    it.seen_at = min(it.seen_at, max(it.published_at, now - timedelta(hours=6)))
                self._first.discard(src.name)
            self.poller.record_ok(src.name, datetime.now(IST), items)
            raws.extend(items)
        if raws:
            assert self.engine is not None and self.index is not None
            hashes = [self.engine.normalise(r).hash for r in raws]
            known = await store.known(session, [r.id for r in raws], hashes)
            batch = self.engine.process(raws, self.index, known)
            self.poller.record_new(batch.items)
            if batch.items:
                await store.save(session, batch)
                await self._alerts(session, batch, now)
            self.last_batch = {"at": now, "raw": len(raws), "new_items": len(batch.items), "events": len(batch.events), "stories": len(batch.stories)}
        await store.save_health(session, self.poller.status())

    async def _refresh_queries(self, session: AsyncSession) -> None:
        if self.resolver is None:
            return
        syms: list[str] = []
        for uid in settings.admin_user_id_set:
            from app.application.services.user_store_service import UserStoreService

            for w in await UserStoreService(session).get(uid, WATCHLISTS_KEY) or []:
                syms.extend(w.get("symbols") or [])
        if len(syms) < 100:
            # Few or no watchlists: also search the companies with important stories lately.
            rows = (await session.execute(text(
                "SELECT s.symbol FROM ne_event e JOIN symbols s ON s.id = e.symbol_id WHERE e.novelty AND e.priority >= 50 "
                "AND e.published_at >= now() - interval '2 days' GROUP BY s.symbol ORDER BY max(e.priority) DESC LIMIT 100"
            ))).scalars().all()
            syms.extend(rows)
        out = []
        for s in dict.fromkeys(syms):
            eid = self.resolver.id_for_symbol(s)
            phrase = self.resolver.search_phrase(eid) if eid else None
            if phrase:
                out.append((s, phrase))
        self._gnews = out[:200]

    # ---- alerts --------------------------------------------------------------------

    async def _users(self, session: AsyncSession) -> tuple[dict[str, list[dict]], dict[str, set[str]]]:
        rows = (await session.execute(text("SELECT user_id, key, value FROM user_store WHERE key = ANY(:k)"), {"k": [SUBS_KEY, WATCHLISTS_KEY]})).all()
        subs: dict[str, list[dict]] = {}
        watch: dict[str, set[str]] = {}
        for r in rows:
            if r.key == SUBS_KEY:
                subs[r.user_id] = list(r.value or [])
            else:
                watch[r.user_id] = {s for w in (r.value or []) for s in (w.get("symbols") or [])}
        for uid in settings.admin_user_id_set:
            subs.setdefault(uid, [dict(x) for x in A.DEFAULT_SUBS])
        return subs, watch

    async def _alerts(self, session: AsyncSession, batch, now: datetime) -> None:
        live = [s for s in batch.stories if s.changed]
        if not live or self.resolver is None:
            return
        subs, watch = await self._users(session)
        if not subs:
            return
        ids = [s.id for s in live]
        sent = {(r.user_id, r.story_id) for r in (await session.execute(text("SELECT user_id, story_id FROM ne_alert WHERE story_id = ANY(:ids) AND kind = 'new'"), {"ids": ids})).all()}
        out = A.plan(live, batch.events, subs, self.resolver.lookup(), watch, sent, now)
        if not out:
            return
        from app.application.services.alert_service import append_log, push_message

        await session.execute(text(
            "INSERT INTO ne_alert (user_id, story_id, event_id, kind, text, priority, published_at, seen_at, alerted_at, pushed) "
            "VALUES (:user, :story_id, :event_id, :kind, :text, :priority, :published_at, :seen_at, :alerted_at, :push) ON CONFLICT DO NOTHING"
        ), out)
        await session.commit()
        by_user: dict[str, list[dict]] = {}
        for a in out:
            by_user.setdefault(a["user"], []).append(a)
        ms = int(now.timestamp() * 1000)
        for uid, items in by_user.items():
            await append_log(session, uid, [{"time": ms, "symbol": a["symbol"], "text": a["text"], "source": "news", "note": f"priority {a['priority']}"} for a in items])
            await session.commit()
            pushes = [a for a in items if a["push"]]
            if pushes:
                title = pushes[0]["text"][:80] if len(pushes) == 1 else f"Aether news: {len(pushes)} new"
                body = "\n".join(a["text"] for a in pushes[:5])
                try:
                    await push_message(session, uid, title, body, f"/news?story={pushes[0]['story_id']}")
                except Exception:  # noqa: BLE001
                    log.exception("news push failed")

    # ---- PDF enrichment ------------------------------------------------------------

    async def _enrich(self, days: int = 3, limit: int = ENRICH_PER_TICK, ratings_only: bool = False) -> int:
        if self.engine is None:
            return 0
        async with SessionLocal() as session:
            rows = (
                await session.execute(
                    text(
                        """
                        SELECT e.id AS event_id, e.entity, e.facts AS ev_facts, e.type AS ev_type, e.rule AS ev_rule, e.direction AS ev_direction, i.id AS item_id, i.source, i.family, i.trust, i.kind,
                               i.published_at, i.seen_at, i.title, i.body, i.category, i.url, i.data, i.hash
                        FROM ne_event e JOIN ne_item i ON i.id = e.item_id
                        WHERE NOT e.enriched AND e.novelty AND e.published_at >= now() - make_interval(days => :days)
                          AND i.url ILIKE '%.pdf' AND (
                              e.type = 'rating_action'
                              OR (NOT :ratings AND e.type IN ('order_win', 'acquisition', 'fund_raise', 'capex', 'penalty') AND NOT (e.facts ? 'amount_cr'))
                          )
                        ORDER BY e.published_at DESC LIMIT :n
                        """
                    ),
                    {"n": limit, "days": days, "ratings": ratings_only},
                )
            ).mappings().all()
            for r in rows:
                pdf = ""
                try:
                    pdf = await asyncio.to_thread(_pdf_text, r["url"])
                except Exception:  # noqa: BLE001 -- unreadable file: mark it read and move on
                    pass
                fields: dict[str, Any] = {"enriched": True}
                if pdf.strip():
                    item = Item(
                        id=r["item_id"], source=r["source"], family=r["family"], trust=r["trust"], kind=r["kind"],
                        published_at=r["published_at"], seen_at=r["seen_at"], title=r["title"], body=r["body"] or "",
                        category=r["category"] or "", url=r["url"], data=dict(r["data"] or {}), hints={}, hash=r["hash"],
                    )
                    code, rule, facts, direction = self.engine.reclassify(item, pdf)
                    if r["ev_type"] == "rating_action":
                        # A rating letter only decides the rating's direction.
                        if code.startswith("rating") and code != "rating_action":
                            fields.update(await self._rescore(session, r["event_id"], r["entity"], code, rule, {**(r["ev_facts"] or {}), **facts}, direction))
                    else:
                        # Other filings keep their type (a PDF's boilerplate can mislead the
                        # rules); the PDF only fills facts the summary left out.
                        from news_engine.extract import facts_for

                        extra = {k: v for k, v in facts_for(r["ev_type"], item.text + " " + pdf, item.data).items() if k not in (r["ev_facts"] or {})}
                        if extra:
                            fields.update(await self._rescore(session, r["event_id"], r["entity"], r["ev_type"], r["ev_rule"] + "+pdf", {**(r["ev_facts"] or {}), **extra}, r["ev_direction"]))
                await store.update_event(session, r["event_id"], **fields)
            if rows:
                await session.commit()
            return len(rows)

    async def _rescore(self, session: AsyncSession, event_id: str, entity: str, code: str, rule: str, facts: dict, direction: int) -> dict[str, Any]:
        from news_engine import score
        from news_engine.model import Event

        row = (await session.execute(text("SELECT * FROM ne_event WHERE id = :id"), {"id": event_id})).mappings().one()
        t = taxonomy.get(code)
        ev = Event(
            id=event_id, item_id=row["item_id"], entity=entity, type=code, group=t.group, direction=direction, facts=facts, rule=rule,
            published_at=row["published_at"], seen_at=row["seen_at"], trust=row["trust"], family=row["family"], relevance=row["relevance"],
            novelty=row["novelty"], confirmed=row["confirmed"], title=row["title"] or "", url=row["url"], story_id=row["story_id"],
        )
        ent = self.resolver.get(entity) if self.resolver else None
        score.size(ev, ent)
        score.priority(ev, repeat=not row["novelty"])
        ev.line = self.engine.writer.line(ev, ent)  # type: ignore[union-attr]
        await session.execute(text("UPDATE ne_story SET type = :t, title = :l, priority = greatest(priority, :p), direction = :d, amount_cr = coalesce(amount_cr, :a) WHERE id = :s"), {"t": code, "l": ev.line, "p": ev.priority, "d": direction, "a": facts.get("amount_cr"), "s": row["story_id"]})
        return {"type": code, "grp": t.group, "rule": rule[:120], "facts": facts, "direction": direction, "size_tier": ev.size_tier, "size_pct": ev.size_pct, "size_base": ev.size_base, "priority": ev.priority, "score": ev.score, "line": ev.line}

    # ---- digest and nightly ----------------------------------------------------------

    async def _maybe_digest(self, now: datetime) -> None:
        if now.weekday() >= 5 or (now.hour, now.minute) < DIGEST_AT or self._digest_day == now.date():
            return
        self._digest_day = now.date()
        try:
            from app.news_plugs.queries import send_digests

            async with SessionLocal() as session:
                await send_digests(session, now)
        except Exception:
            log.exception("news digest failed")

    async def _maybe_nightly(self, now: datetime) -> None:
        if (now.hour, now.minute) < NIGHTLY_AFTER or self._nightly_day == now.date():
            return
        self._nightly_day = now.date()

        async def go() -> None:
            from app.news_plugs.jobs import nightly

            async with SessionLocal() as session:
                out = await nightly(session)
            # History: old rating filings carry no words, only a PDF. Read a few hundred a night.
            try:
                out["rating_pdfs"] = await self._enrich(days=3650, limit=300, ratings_only=True)
            except Exception:
                log.exception("news engine rating backfill failed")
            log.info("news engine nightly: %s", out)

        asyncio.create_task(go(), name="news-nightly")


def _pdf_text(url: str) -> str:
    from app.application.services.catalysts import pdf_text

    if "bseindia.com" in url:
        from news_engine.sources.base import client

        with client("https://www.bseindia.com/", accept="*/*") as c:
            r = c.get(url)
            r.raise_for_status()
            blob = r.content
    else:
        from app.infrastructure.nse.filings import NseFilingsClient

        blob = NseFilingsClient().download_bytes(url)
    return pdf_text(blob)


_runner: NewsRunner | None = None


def runner() -> NewsRunner | None:
    return _runner


def start() -> NewsRunner:
    global _runner
    _runner = NewsRunner()
    return _runner
