#!/usr/bin/env python3
"""Daily prices ingest with source selection.

  --source nse   Official NSE CM-UDiFF (primary production path)
  --source tej   TejHQ Hugging Face parquet (history / backup)
  --source auto  NSE first per weekday; Tej fills gaps (recommended)

Examples:
  python scripts/ingest_daily_prices.py --source auto --days 14
  python scripts/ingest_daily_prices.py --source nse --from 2026-08-01 --to 2026-08-07
  python scripts/ingest_daily_prices.py --source tej --from 2025-08-01 --to 2026-08-06
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.dual_eod_ingest_service import (
    DualEodIngestService,
    default_recent_window,
)
from app.application.services.nse_eod_ingest_service import NseEodIngestService
from app.application.services.tej_eod_ingest_service import TejEodIngestService
from app.core.config import settings
from app.infrastructure.nse.udiff import NseUdiffClient
from app.infrastructure.persistence.repositories import (
    SqlAlchemyDailyPriceRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)
from app.infrastructure.tej.client import TejMarketsClient


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Ingest EOD into daily_prices (NSE / Tej / auto)")
    p.add_argument(
        "--source",
        choices=("auto", "nse", "tej"),
        default="auto",
        help="auto = NSE primary + Tej fallback (default)",
    )
    p.add_argument("--from", dest="from_date", type=date.fromisoformat, default=None)
    p.add_argument("--to", dest="to_date", type=date.fromisoformat, default=None)
    p.add_argument(
        "--days",
        type=int,
        default=14,
        help="Calendar days lookback when --from/--to omitted (default 14)",
    )
    return p.parse_args()


def _window(args: argparse.Namespace) -> tuple[date, date]:
    if args.from_date and args.to_date:
        return args.from_date, args.to_date
    if args.from_date or args.to_date:
        print("Provide both --from and --to, or neither (use --days)")
        sys.exit(1)
    return default_recent_window(calendar_days=args.days)


async def run(args: argparse.Namespace) -> None:
    from_date, to_date = _window(args)
    if from_date > to_date:
        print("--from must be <= --to")
        sys.exit(1)

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        symbols = SqlAlchemySymbolRepository(session)
        prices = SqlAlchemyDailyPriceRepository(session)
        sync_runs = SqlAlchemySyncRunRepository(session)

        print(f"EOD ingest source={args.source}  {from_date} → {to_date}")

        if args.source == "nse":
            result = await NseEodIngestService(
                symbols, prices, sync_runs, session, client=NseUdiffClient()
            ).ingest_range(from_date, to_date)
            print(f"Sessions (NSE):     {result.sessions_found}")
            print(f"Candles upserted:   {result.candles_upserted}")
            print(f"Symbols matched:    {result.symbols_matched}")
            print(f"Unmatched bar rows: {result.unmatched_symbols}")
            return

        if args.source == "tej":
            result = await TejEodIngestService(
                symbols, prices, sync_runs, session, client=TejMarketsClient()
            ).ingest_range(from_date, to_date)
            print(f"Sessions (Tej):     {result.sessions_found}")
            print(f"Candles upserted:   {result.candles_upserted}")
            print(f"Symbols matched:    {result.symbols_matched}")
            print(f"Unmatched bar rows: {result.unmatched_symbols}")
            return

        result = await DualEodIngestService(
            symbols,
            prices,
            sync_runs,
            session,
            nse=NseUdiffClient(),
            tej=TejMarketsClient(),
        ).ingest_range(from_date, to_date)
        print(f"Sessions NSE:       {result.sessions_nse}")
        print(f"Sessions Tej fill:  {result.sessions_tej_fallback}")
        print(f"Weekdays missing:   {result.sessions_missing}")
        print(f"Candles upserted:   {result.candles_upserted}")
        print(f"Symbols matched:    {result.symbols_matched}")
        print(f"Unmatched bar rows: {result.unmatched_symbols}")
        if result.nse_errors:
            print("NSE errors (sample):")
            for line in result.nse_errors[:5]:
                print(f"  - {line}")
        if result.missing_dates:
            print(f"Missing sample: {', '.join(str(d) for d in result.missing_dates[:5])}")


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
