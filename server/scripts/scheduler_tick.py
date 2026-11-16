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
    """Reasons the data is behind. Any reason fails this run, which makes the
    GitHub Actions job red and emails the repository owner the same day."""
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    from app.core.config import settings

    ist = timezone(timedelta(hours=5, minutes=30))
    now = datetime.now(ist)
    # The last session that should be fully loaded: today after 21:30 IST on a
    # weekday, otherwise the previous weekday. (Exchange holidays can raise a
    # false alarm; three calendar days of slack absorbs single holidays.)
    expected = now.date() if now.weekday() < 5 and (now.hour, now.minute) >= (21, 30) else now.date() - timedelta(days=1)
    while expected.weekday() >= 5:
        expected -= timedelta(days=1)
    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as conn:
            prices = (await conn.execute(text("SELECT max(trading_date) FROM daily_prices"))).scalar()
            metrics = (await conn.execute(text("SELECT max(asof_date) FROM daily_metrics"))).scalar()
            filings = (
                await conn.execute(
                    text(
                        "SELECT max(finished_at) FROM sync_runs "
                        "WHERE job_type = 'nse_results' AND status = 'success'"
                    )
                )
            ).scalar()
            # Results filed more than 10 days ago whose numbers never arrived.
            unread = (
                await conn.execute(
                    text(
                        """
                        SELECT count(DISTINCT f.symbol) FROM nse_filings f
                        JOIN symbols s ON s.symbol = f.symbol AND s.is_active
                        WHERE f.broadcast_at BETWEEN now() - interval '45 days' AND now() - interval '10 days'
                          AND f.period_end IS NOT NULL
                          AND NOT EXISTS (
                              SELECT 1 FROM fundamentals_period p
                              WHERE p.symbol_id = s.id AND p.period_type = 'Q'
                                AND p.period_end >= f.period_end AND p.sales_cr IS NOT NULL
                          )
                        """
                    )
                )
            ).scalar()
    finally:
        await engine.dispose()
    out: list[str] = []
    if unread and unread > 300:
        out.append(f"{unread} companies filed results over 10 days ago but their numbers are not loaded")
    if prices is None or (expected - prices).days > 3:
        out.append(f"prices last loaded for {prices}, expected {expected}")
    if prices is not None and metrics is not None and metrics < prices:
        out.append(f"metrics are for {metrics} but prices go to {prices}")
    if filings is None or now - filings.astimezone(ist) > timedelta(days=4):
        out.append(f"filings poll last succeeded {filings}")
    return out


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
