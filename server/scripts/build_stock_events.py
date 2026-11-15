#!/usr/bin/env python3
"""Build stock_events (bursts, gaps, new 52W highs) from daily_prices.

Examples:
  python scripts/build_stock_events.py                    # last 10 days
  python scripts/build_stock_events.py --from 2020-01-01  # full backfill
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.stock_events_service import StockEventsService
from app.core.config import settings
from app.infrastructure.persistence.repositories import SqlAlchemySyncRunRepository


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Build stock_events from daily_prices")
    p.add_argument("--from", dest="from_date", type=date.fromisoformat, default=None)
    p.add_argument("--to", dest="to_date", type=date.fromisoformat, default=None)
    return p.parse_args()


async def run(args: argparse.Namespace) -> None:
    to_date = args.to_date or date.today()
    from_date = args.from_date or to_date - timedelta(days=10)
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        result = await StockEventsService(session, SqlAlchemySyncRunRepository(session)).rebuild(
            from_date, to_date
        )
    await engine.dispose()
    print(f"stock_events {result.from_date} → {result.to_date}: {result.rows:,} rows")


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
