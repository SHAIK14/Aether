#!/usr/bin/env python3
"""Pull Yahoo Finance fundamentals into symbol_meta (mcap, shares, PE, …).

Uses `{NSE_SYMBOL}.NS`. Does not replace Screener sector/industry or NSE/Tej prices.

Examples:
  python scripts/refresh_yahoo_fundamentals.py --limit 10
  python scripts/refresh_yahoo_fundamentals.py --symbols RELIANCE,TCS,INFY
  python scripts/refresh_yahoo_fundamentals.py --delay 0.4
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.yahoo_fundamentals_service import YahooFundamentalsService
from app.core.config import settings
from app.infrastructure.persistence.repositories import (
    SqlAlchemySymbolMetaRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Refresh Yahoo fundamentals → symbol_meta")
    p.add_argument("--limit", type=int, default=None, help="Max symbols (smoke tests)")
    p.add_argument("--offset", type=int, default=0, help="Skip first N active symbols")
    p.add_argument("--delay", type=float, default=0.35, help="Seconds between Yahoo calls")
    p.add_argument(
        "--symbols",
        type=str,
        default=None,
        help="Comma-separated NSE symbols (e.g. RELIANCE,TCS)",
    )
    p.add_argument(
        "--resume",
        action="store_true",
        help="Skip symbols that already have fundamentals_asof from yahoo",
    )
    return p.parse_args()


async def run(args: argparse.Namespace) -> None:
    only = None
    if args.symbols:
        only = [s.strip() for s in args.symbols.split(",") if s.strip()]

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        service = YahooFundamentalsService(
            session=session,
            symbols=SqlAlchemySymbolRepository(session),
            meta=SqlAlchemySymbolMetaRepository(session),
            sync_runs=SqlAlchemySyncRunRepository(session),
            delay_s=args.delay,
            on_progress=print,
        )
        result = await service.refresh(
            limit=args.limit,
            offset=args.offset,
            only=only,
            resume=args.resume,
        )

    print("---")
    print(f"attempted: {result.attempted}")
    print(f"upserted:  {result.upserted}")
    print(f"with mcap: {result.with_mcap}")
    print(f"failed:    {result.failed}")


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
