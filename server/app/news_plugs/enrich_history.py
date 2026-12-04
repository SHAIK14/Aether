"""Read the attached PDF of old credit-rating filings (their summary has no words, so
the direction is only in the PDF), in batches, until none are left. Then rebuild the
base rates. Safe to stop and restart: each filing is read once.

    python -m app.news_plugs.enrich_history          # ratings, all years
    python -m app.news_plugs.enrich_history orders   # also orders/deals without an amount
"""

from __future__ import annotations

import asyncio
import sys
import time

from app.core.database import SessionLocal
from app.news_plugs.entities import AetherResolver
from app.news_plugs.jobs import run_base_rates
from app.news_plugs.runner import NewsRunner
from news_engine.pipeline import Engine

BATCH = 50


async def main(ratings_only: bool = True) -> None:
    r = NewsRunner()
    async with SessionLocal() as session:
        r.resolver = await AetherResolver.load(session)
    r.engine = Engine(r.resolver)
    total, t0 = 0, time.monotonic()
    while True:
        n = await r._enrich(days=3650, limit=BATCH, ratings_only=ratings_only)
        total += n
        print(f"read {total} PDFs ({time.monotonic() - t0:.0f}s)", flush=True)
        if n == 0:
            break
        await asyncio.sleep(1)
    async with SessionLocal() as session:
        print("base rates:", await run_base_rates(session), flush=True)


if __name__ == "__main__":
    asyncio.run(main(ratings_only=not (len(sys.argv) > 1 and sys.argv[1] == "orders")))
