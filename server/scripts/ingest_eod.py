#!/usr/bin/env python3
"""Ingest EOD day candles from Kite Connect into daily_prices.

Requires KITE_API_KEY + KITE_ACCESS_TOKEN in .env
Run after 4:30 PM IST on trading days.

Examples:
  python scripts/resolve_kite_tokens.py
  python scripts/ingest_eod.py --limit 50
  python scripts/ingest_eod.py --from 2026-03-01 --to 2026-03-09
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.eod_ingest_service import EodIngestService, default_lookback_window
from app.core.config import settings
from app.infrastructure.kite.historical import KiteHistoricalClient
from app.infrastructure.persistence.repositories import (
    SqlAlchemyDailyPriceRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Ingest Kite EOD prices into daily_prices")
    parser.add_argument("--from", dest="from_date", type=date.fromisoformat, default=None)
    parser.add_argument("--to", dest="to_date", type=date.fromisoformat, default=None)
    parser.add_argument("--limit", type=int, default=None, help="Max symbols (smoke tests)")
    parser.add_argument(
        "--lookback-days",
        type=int,
        default=10,
        help="Days before today when --from/--to omitted (for prev_close)",
    )
    return parser.parse_args()


async def run(args: argparse.Namespace) -> None:
    if not settings.kite_configured:
        print("Missing KITE_API_KEY / KITE_ACCESS_TOKEN in .env")
        print("Create a Kite Connect app at https://developers.kite.trade/")
        print("Then set both vars and re-run.")
        sys.exit(1)

    if args.from_date and args.to_date:
        from_date, to_date = args.from_date, args.to_date
    else:
        from_date, to_date = default_lookback_window(days=args.lookback_days)

    if from_date > to_date:
        print("--from must be <= --to")
        sys.exit(1)

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        service = EodIngestService(
            symbols=SqlAlchemySymbolRepository(session),
            prices=SqlAlchemyDailyPriceRepository(session),
            historical=KiteHistoricalClient(settings.kite_api_key, settings.kite_access_token),
            sync_runs=SqlAlchemySyncRunRepository(session),
        )
        print(f"Ingesting {from_date} → {to_date} (limit={args.limit or 'all'})")
        result = await service.ingest(from_date, to_date, limit=args.limit)
        await session.commit()

    print(f"Symbols attempted: {result.symbols_attempted}")
    print(f"Candles upserted:  {result.candles_upserted}")
    print(f"Failures:          {result.failures}")
    print(f"Trading dates:     {', '.join(d.isoformat() for d in result.trading_dates) or '(none)'}")


def main() -> None:
    asyncio.run(run(_parse_args()))


if __name__ == "__main__":
    main()
