#!/usr/bin/env python3
"""Ingest NSE quarterly result XBRLs into fundamentals_period (source=nse).

Polls the exchange *list* (who filed), then downloads only new XBRLs.
Filter is broadcast date — results day, not quarter-end.

Examples:
  python scripts/ingest_nse_results.py --days 7 --limit 5
  python scripts/ingest_nse_results.py --days 3
  python scripts/ingest_nse_results.py --watch --interval 120 --days 2
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.nse_results_service import NseResultsService
from app.core.config import settings
from app.infrastructure.persistence.repositories import (
    SqlAlchemyFundamentalsPeriodRepository,
    SqlAlchemyNseFilingRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Ingest NSE result XBRLs → fundamentals_period")
    p.add_argument("--days", type=int, default=3, help="Broadcast lookback (IST calendar days)")
    p.add_argument("--limit", type=int, default=None, help="Max new filings this run")
    p.add_argument("--delay", type=float, default=0.4, help="Pause between XBRL downloads")
    p.add_argument("--force", action="store_true", help="Re-download URLs already in nse_filings")
    p.add_argument("--watch", action="store_true", help="Loop until Ctrl-C")
    p.add_argument("--interval", type=int, default=120, help="Watch sleep seconds")
    p.add_argument(
        "--raw-dir",
        type=Path,
        default=Path("../data/raw/nse/xbrl"),
        help="Save raw XBRL files here",
    )
    return p.parse_args()


async def _once(args: argparse.Namespace) -> None:
    since = date.today() - timedelta(days=max(args.days, 0))
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        service = NseResultsService(
            session=session,
            symbols=SqlAlchemySymbolRepository(session),
            periods=SqlAlchemyFundamentalsPeriodRepository(session),
            filings=SqlAlchemyNseFilingRepository(session),
            sync_runs=SqlAlchemySyncRunRepository(session),
            delay_s=args.delay,
            on_progress=print,
            raw_dir=args.raw_dir,
        )
        result = await service.ingest(since=since, limit=args.limit, force=args.force)
    print("---")
    print(f"listed:    {result.listed}")
    print(f"new:       {result.new_filings}")
    print(f"upserted:  {result.upserted}")
    print(f"unknown:   {result.skipped_unknown}")
    print(f"failed:    {result.failed}")
    await engine.dispose()


async def run(args: argparse.Namespace) -> None:
    if not args.watch:
        await _once(args)
        return
    print(f"watch every {args.interval}s (broadcast last {args.days}d). Ctrl-C to stop.")
    while True:
        await _once(args)
        await asyncio.sleep(args.interval)


if __name__ == "__main__":
    try:
        asyncio.run(run(_parse_args()))
    except KeyboardInterrupt:
        print("stopped")
