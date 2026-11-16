"""Run one DeskScheduler tick and wait for every job it starts.

Used by GitHub Actions (.github/workflows/ingest.yml) in deployment, where the
API runs with SCHEDULER_ENABLED=false because Render Free sleeps when idle.
The scheduler's own gates (time windows + last sync_runs row per job) decide
what is due, so calling this more often than needed is safe: jobs that already
ran or aren't due yet are skipped.
"""

from __future__ import annotations

import asyncio
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.scheduler import DeskScheduler  # noqa: E402

log = logging.getLogger("scheduler_tick")


async def stale_reasons() -> list[str]:
    """Reasons the data is behind (data_health.py). Any reason fails this run,
    which makes the GitHub Actions job red and emails the repository owner."""
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

    from app.application.services.data_health import data_health
    from app.core.config import settings

    engine = create_async_engine(settings.database_url)
    try:
        async with async_sessionmaker(engine, class_=AsyncSession)() as session:
            report = await data_health(session)
    finally:
        await engine.dispose()
    return [f"{p['label']}: {p['message']}" for p in report["problems"]]


async def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    before = asyncio.all_tasks()
    await DeskScheduler().tick()
    jobs = [t for t in asyncio.all_tasks() - before if t is not asyncio.current_task()]
    if not jobs:
        log.info("nothing due")
        return 0
    log.info("running: %s", ", ".join(sorted(t.get_name() for t in jobs)))
    results = await asyncio.gather(*jobs, return_exceptions=True)
    failed = [(t.get_name(), r) for t, r in zip(jobs, results) if isinstance(r, BaseException)]
    for name, err in failed:
        log.error("%s failed: %r", name, err)
    stale = await stale_reasons()
    for reason in stale:
        log.error("STALE: %s", reason)
    return 1 if failed or stale else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
