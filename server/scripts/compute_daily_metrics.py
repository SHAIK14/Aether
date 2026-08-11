#!/usr/bin/env python3
"""Compute RS Rating + EMA/SMA into daily_metrics (nightly batch).

Does not wait on Tej backfill — uses whatever is already in daily_prices.

Examples:
  python scripts/compute_daily_metrics.py
  python scripts/compute_daily_metrics.py --asof 2026-08-07
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.daily_metrics_service import DailyMetricsComputeService
from app.core.config import settings
from app.infrastructure.persistence.repositories import SqlAlchemySyncRunRepository


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Compute RS + MA daily_metrics snapshot")
    p.add_argument("--asof", type=date.fromisoformat, default=None, help="As-of trading date")
    return p.parse_args()


async def run(args: argparse.Namespace) -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        service = DailyMetricsComputeService(
            session=session,
            sync_runs=SqlAlchemySyncRunRepository(session),
            on_progress=print,
        )
        print("Computing daily_metrics (RS + MAs) …")
        result = await service.compute(args.asof)

    print(f"asof:            {result.asof_date}")
    print(f"symbols scored:  {result.symbols_scored}")
    print(f"with RS rating:  {result.symbols_with_rs}")
    print(f"rows upserted:   {result.rows_upserted}")


if __name__ == "__main__":
    asyncio.run(run(_parse_args()))
