#!/usr/bin/env python3
"""Stamp DELIV_QTY / DELIV_PER from NSE sec_bhavdata_full onto daily_prices.

  python scripts/ingest_nse_delivery.py --days 5
  python scripts/ingest_nse_delivery.py --from 2026-08-01 --to 2026-08-11
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.infrastructure.persistence.repositories import (
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="NSE delivery % ingest")
    p.add_argument("--days", type=int, default=5)
    p.add_argument("--from", dest="from_date", type=date.fromisoformat, default=None)
    p.add_argument("--to", dest="to_date", type=date.fromisoformat, default=None)
    return p.parse_args()


async def main() -> None:
    args = _parse()
    to_date = args.to_date or date.today()
    from_date = args.from_date or (to_date - timedelta(days=max(args.days, 1)))
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        from app.application.services.delivery_ingest_service import DeliveryIngestService

        r = await DeliveryIngestService(
            session,
            SqlAlchemySymbolRepository(session),
            SqlAlchemySyncRunRepository(session),
        ).ingest_range(from_date, to_date)
        print(f"delivery {from_date}→{to_date} sessions={r.sessions} rows={r.rows}")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
