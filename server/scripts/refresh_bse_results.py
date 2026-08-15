#!/usr/bin/env python3
"""Pull BSE's already-parsed results snapshot into fundamentals_period (source=bse).

No XBRL/PDF parsing -- BSE does that server-side and exposes clean JSON.
Only ever returns the current rolling ~2-quarter snapshot per company (same
ceiling as Yahoo) -- a going-forward source, not a historical backfill.

Examples:
  python scripts/refresh_bse_results.py --symbols RELIANCE,MODIRUBBER
  python scripts/refresh_bse_results.py --limit 20
  python scripts/refresh_bse_results.py --delay 0.4
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.bse_results_service import BseResultsService
from app.core.config import settings
from app.infrastructure.persistence.repositories import (
    SqlAlchemyFundamentalsPeriodRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Refresh BSE results snapshot → fundamentals_period")
    p.add_argument("--limit", type=int, default=None, help="Max symbols (smoke tests)")
    p.add_argument("--offset", type=int, default=0, help="Skip first N active symbols")
    p.add_argument("--delay", type=float, default=0.4, help="Seconds between BSE calls")
    p.add_argument("--symbols", type=str, default=None, help="Comma-separated NSE symbols")
    return p.parse_args()


async def run(args: argparse.Namespace) -> None:
    only = None
    if args.symbols:
        only = [s.strip() for s in args.symbols.split(",") if s.strip()]

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        service = BseResultsService(
            session=session,
            symbols=SqlAlchemySymbolRepository(session),
            periods=SqlAlchemyFundamentalsPeriodRepository(session),
            sync_runs=SqlAlchemySyncRunRepository(session),
            delay_s=args.delay,
            on_progress=print,
        )
        result = await service.refresh(limit=args.limit, offset=args.offset, only=only)

    print("---")
    print(f"attempted:  {result.attempted}")
    print(f"symbols ok: {result.symbols_ok}")
    print(f"periods:    {result.periods_upserted}")
    print(f"not_found:  {result.not_found}")
    print(f"failed:     {result.failed}")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
