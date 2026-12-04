"""Replay Aether's stored history through the news engine, month by month, so base
rates and timelines exist from day one. Safe to re-run: stored items are skipped.

    python -m app.news_plugs.backfill            # 2020 to today, then the nightly jobs
    python -m app.news_plugs.backfill 2026-01-01 # from a date
"""

from __future__ import annotations

import asyncio
import logging
import sys
import time
from datetime import date, datetime, timedelta

from app.core.database import SessionLocal
from app.news_plugs import store
from app.news_plugs.entities import AetherResolver
from app.news_plugs.jobs import nightly
from app.news_plugs.sources import history_sources
from news_engine.clock import IST
from news_engine.pipeline import Engine, StoryIndex

log = logging.getLogger("news_backfill")


def _months(start: date, end: date):
    d = date(start.year, start.month, 1)
    while d <= end:
        nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
        yield max(d, start), min(nxt - timedelta(days=1), end)
        d = nxt


async def backfill(start: date, end: date | None = None, *, run_nightly: bool = True) -> dict[str, int]:
    end = end or datetime.now(IST).date()
    totals = {"raw": 0, "items": 0, "events": 0, "stories": 0, "skipped": 0}
    async with SessionLocal() as session:
        resolver = await AetherResolver.load(session)
        engine = Engine(resolver)
        index = StoryIndex(await store.recent_stories(session, datetime.combine(start, datetime.min.time(), tzinfo=IST) - timedelta(days=31)))
        for a, b in _months(start, end):
            t0 = time.monotonic()
            lo = datetime.combine(a, datetime.min.time(), tzinfo=IST)
            hi = datetime.combine(b, datetime.max.time(), tzinfo=IST)
            raws = []
            for src in history_sources():
                raws.extend(await src.fetch(session, lo, hi, backfilled=True))
            if not raws:
                continue
            hashes = [engine.normalise(r).hash for r in raws]
            known = await store.known(session, [r.id for r in raws], hashes)
            batch = engine.process(raws, index, known)
            await store.save(session, batch)
            index.prune(hi - timedelta(days=31))
            for k, v in (("raw", len(raws)), ("items", len(batch.items)), ("events", len(batch.events)), ("stories", len(batch.stories)), ("skipped", batch.skipped)):
                totals[k] += v
            print(f"{a:%Y-%m}: raw {len(raws):6d}  new {len(batch.items):6d}  events {len(batch.events):6d}  stories {len(batch.stories):6d}  ({time.monotonic() - t0:.1f}s)", flush=True)
        # Free web history: index changes (press-release PDFs) and IPO lock-in expiries.
        from news_engine.sources import IpoLockins, NiftyIndexChanges

        for src, call in ((NiftyIndexChanges(), lambda s: s.poll(None, history_from=start)), (IpoLockins(), lambda s: s.poll(None))):
            try:
                raws = await asyncio.to_thread(call, src)
            except Exception as e:  # noqa: BLE001 -- the site may be down; the live worker retries
                print(f"{src.name}: failed ({e})", flush=True)
                continue
            for r in raws:
                r.backfilled = True
                r.seen_at = r.published_at
            known = await store.known(session, [r.id for r in raws], [engine.normalise(r).hash for r in raws])
            batch = engine.process(raws, StoryIndex(), known)
            await store.save(session, batch)
            print(f"{src.name}: raw {len(raws)} new {len(batch.items)} events {len(batch.events)}", flush=True)
        if run_nightly:
            print("nightly jobs:", await nightly(session), flush=True)
    return totals


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    start = date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else date(2020, 1, 1)
    print(asyncio.run(backfill(start)))


if __name__ == "__main__":
    main()
