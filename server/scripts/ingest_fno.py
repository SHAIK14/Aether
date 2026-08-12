#!/usr/bin/env python3
"""Ingest NSE F&O UDiFF open interest by underlying.

  python scripts/ingest_fno.py --days 5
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
    p = argparse.ArgumentParser(description="NSE F&O OI ingest")
    p.add_argument("--days", type=int, default=5)
    return p.parse_args()


async def main() -> None:
    args = _parse()
    to_date = date.today()
    from_date = to_date - timedelta(days=max(args.days, 1))
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        from app.application.services.fno_ingest_service import FnoIngestService

        r = await FnoIngestService(
            session,
            SqlAlchemySymbolRepository(session),
            SqlAlchemySyncRunRepository(session),
        ).ingest_range(from_date, to_date)
        print(f"fno {from_date}→{to_date} sessions={r.sessions} rows={r.rows}")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
