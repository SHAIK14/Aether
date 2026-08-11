#!/usr/bin/env python3
"""Pull Yahoo quarterly + annual statements into fundamentals_period.

Uses `{NSE_SYMBOL}.NS`. Money fields stored as ₹ Cr. Does not replace NSE/Tej prices.

Examples:
  python scripts/refresh_yahoo_statements.py --symbols RELIANCE,TCS,INFY
  python scripts/refresh_yahoo_statements.py --limit 20
  python scripts/refresh_yahoo_statements.py --resume --delay 0.5
  python scripts/refresh_yahoo_statements.py --limit 20 --parquet ../data/raw/yahoo/earnings.parquet
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.yahoo_statements_service import YahooStatementsService
from app.core.config import settings
from app.infrastructure.persistence.repositories import (
    SqlAlchemyFundamentalsPeriodRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Refresh Yahoo statements → fundamentals_period")
    p.add_argument("--limit", type=int, default=None, help="Max symbols (smoke tests)")
    p.add_argument("--offset", type=int, default=0, help="Skip first N active symbols")
    p.add_argument("--delay", type=float, default=0.5, help="Seconds between Yahoo calls")
    p.add_argument(
        "--symbols",
        type=str,
        default=None,
        help="Comma-separated NSE symbols (e.g. RELIANCE,TCS)",
    )
    p.add_argument(
        "--resume",
        action="store_true",
        help="Skip symbols that already have yahoo rows in fundamentals_period",
    )
    p.add_argument(
        "--parquet",
        type=Path,
        default=None,
        help="Also write this run's rows to a parquet file",
    )
    return p.parse_args()


async def run(args: argparse.Namespace) -> None:
    only = None
    if args.symbols:
        only = [s.strip() for s in args.symbols.split(",") if s.strip()]

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        service = YahooStatementsService(
            session=session,
            symbols=SqlAlchemySymbolRepository(session),
            periods=SqlAlchemyFundamentalsPeriodRepository(session),
            sync_runs=SqlAlchemySyncRunRepository(session),
            delay_s=args.delay,
            on_progress=print,
        )
        result = await service.refresh(
            limit=args.limit,
            offset=args.offset,
            only=only,
            resume=args.resume,
            parquet_path=args.parquet,
        )

    print("---")
    print(f"attempted: {result.attempted}")
    print(f"symbols ok: {result.symbols_ok}")
    print(f"periods:   {result.periods_upserted}")
    print(f"failed:    {result.failed}")


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
