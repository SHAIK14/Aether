#!/usr/bin/env python3
"""Ingest NSE EOD from official CM-UDiFF Common Bhavcopy into daily_prices.

Primary free path (exchange archives). Legacy CSV bhavcopy is discontinued.

Examples:
  python scripts/ingest_nse_eod.py --days 7
  python scripts/ingest_nse_eod.py --from 2026-08-01 --to 2026-08-07
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.nse_eod_ingest_service import (
    NseEodIngestService,
    default_recent_window,
)
from app.core.config import settings
from app.infrastructure.nse.udiff import NseUdiffClient
from app.infrastructure.persistence.repositories import (
    SqlAlchemyDailyPriceRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Ingest NSE CM-UDiFF EOD into daily_prices")
    p.add_argument("--from", dest="from_date", type=date.fromisoformat, default=None)
    p.add_argument("--to", dest="to_date", type=date.fromisoformat, default=None)
    p.add_argument(
        "--days",
        type=int,
        default=7,
        help="Calendar days lookback when --from/--to omitted (default 7)",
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
        service = NseEodIngestService(
            symbols=SqlAlchemySymbolRepository(session),
            prices=SqlAlchemyDailyPriceRepository(session),
            sync_runs=SqlAlchemySyncRunRepository(session),
            session=session,
            client=NseUdiffClient(),
        )
        print(f"NSE UDiFF ingest {from_date} → {to_date}")
        result = await service.ingest_range(from_date, to_date)

    print(f"Source:             {result.source}")
    print(f"Sessions found:     {result.sessions_found}")
    print(f"Candles upserted:   {result.candles_upserted}")
    print(f"Symbols matched:    {result.symbols_matched}")
    print(f"Unmatched bar rows: {result.unmatched_symbols} (not in our symbols table)")


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
