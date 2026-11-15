#!/usr/bin/env python3
"""Backfill catalysts from NSE announcements, one week per request.

Safe to stop and rerun: rows are keyed by NSE's own id. A failed week is
reported and skipped, not fatal.

  python scripts/backfill_catalysts.py --from 2020-01-01
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.catalysts import CatalystIngestService
from app.core.config import settings


async def run(args: argparse.Namespace) -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    start, end = args.from_date, args.to_date or date.today()
    total = failed = 0
    async with Session() as session:
        svc = CatalystIngestService(session)
        cur = end
        while cur >= start:
            lo = max(start, cur - timedelta(days=6))
            try:
                r = await svc.ingest(lo, cur)
                total += r.kept
                print(f"{lo} → {cur}: {r.listed} listed, {r.kept} kept (total {total:,})", flush=True)
            except Exception as exc:  # noqa: BLE001 -- keep going
                failed += 1
                print(f"{lo} → {cur}: FAILED {str(exc)[:120]}", flush=True)
            cur = lo - timedelta(days=1)
            await asyncio.sleep(args.delay)
    await engine.dispose()
    print(f"done: {total:,} catalysts, {failed} failed weeks")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="from_date", type=date.fromisoformat, required=True)
    ap.add_argument("--to", dest="to_date", type=date.fromisoformat, default=None)
    ap.add_argument("--delay", type=float, default=1.5)
    asyncio.run(run(ap.parse_args()))
