#!/usr/bin/env python3
"""Ingest NSE EOD from TejHQ Hugging Face (tejhq/indian-markets) into daily_prices.

Uses yearly files: nse/year=YYYY/nse_YYYY.parquet (HF README day-partitions are outdated).

Examples:
  python scripts/ingest_tej_eod.py --days 14
  python scripts/ingest_tej_eod.py --from 2025-08-01 --to 2026-08-06
  python scripts/ingest_tej_eod.py --from 2025-01-01 --to 2026-08-06   # ~1y for 52w
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.tej_eod_ingest_service import (
    TejEodIngestService,
    default_recent_window,
)
from app.core.config import settings
from app.infrastructure.persistence.repositories import (
    SqlAlchemyDailyPriceRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)
from app.infrastructure.tej.client import TejMarketsClient


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Ingest TejHQ NSE EOD parquet into daily_prices")
    p.add_argument("--from", dest="from_date", type=date.fromisoformat, default=None)
    p.add_argument("--to", dest="to_date", type=date.fromisoformat, default=None)
    p.add_argument(
        "--days",
        type=int,
        default=14,
        help="Calendar days lookback when --from/--to omitted (default 14)",
    )
    return p.parse_args()


async def run(args: argparse.Namespace) -> None:
    if args.from_date and args.to_date:
        from_date, to_date = args.from_date, args.to_date
    elif args.from_date or args.to_date:
        print("Provide both --from and --to, or neither (use --days)")
        sys.exit(1)
    else:
        from_date, to_date = default_recent_window(calendar_days=args.days)

    if from_date > to_date:
        print("--from must be <= --to")
        sys.exit(1)

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        service = TejEodIngestService(
            symbols=SqlAlchemySymbolRepository(session),
            prices=SqlAlchemyDailyPriceRepository(session),
            sync_runs=SqlAlchemySyncRunRepository(session),
            session=session,
            client=TejMarketsClient(),
            on_progress=print,
        )
        print(f"Tej ingest {from_date} → {to_date}")
        print("(year-by-year; safe to Ctrl+C — finished years stay in DB)")
        result = await service.ingest_range(from_date, to_date)

    print(f"Sessions found:     {result.sessions_found}")
    print(f"Candles upserted:   {result.candles_upserted}")
    print(f"Symbols matched:    {result.symbols_matched}")
    print(f"Unmatched bar rows: {result.unmatched_symbols} (not in our symbols table)")


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
