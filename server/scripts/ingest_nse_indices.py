#!/usr/bin/env python3
"""Ingest NSE index closes + constituent lists.

Examples:
  python scripts/ingest_nse_indices.py --days 30
  python scripts/ingest_nse_indices.py --from 2026-07-01 --to 2026-08-10
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.index_ingest_service import (
    IndexIngestService,
    default_index_window,
)
from app.core.config import settings
from app.infrastructure.nse.indices import NseIndexClient
from app.infrastructure.persistence.repositories import (
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Ingest NSE index EOD + membership")
    p.add_argument("--from", dest="from_date", type=date.fromisoformat, default=None)
    p.add_argument("--to", dest="to_date", type=date.fromisoformat, default=None)
    p.add_argument("--days", type=int, default=30, help="Calendar lookback when --from/--to omitted")
    p.add_argument("--no-members", action="store_true", help="Skip constituent lists")
    return p.parse_args()


async def run(args: argparse.Namespace) -> None:
    if args.from_date and args.to_date:
        from_date, to_date = args.from_date, args.to_date
    elif args.from_date or args.to_date:
        print("Provide both --from and --to, or neither (use --days)")
        sys.exit(1)
    else:
        from_date, to_date = default_index_window(calendar_days=args.days)

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        result = await IndexIngestService(
            session,
            SqlAlchemySymbolRepository(session),
            SqlAlchemySyncRunRepository(session),
            NseIndexClient(),
        ).ingest(from_date, to_date, members=not args.no_members)
    print(f"Sessions:  {result.sessions}")
    print(f"Closes:    {result.closes}")
    print(f"Members:   {result.members}")
    print(f"Unmatched: {result.unmatched}")


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
