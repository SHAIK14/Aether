#!/usr/bin/env python3
"""Ingest Tej bonus/split actions and stamp daily_prices.adj_factor.

  python scripts/ingest_corp_actions.py
  python scripts/ingest_corp_actions.py --from-year 2018
  python scripts/ingest_corp_actions.py --apply-only
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.infrastructure.persistence.repositories import (
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


def _parse() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Tej corp actions → adj_factor")
    p.add_argument("--from-year", type=int, default=2015)
    p.add_argument("--apply-only", action="store_true", help="Re-stamp factors from DB only")
    return p.parse_args()


async def main() -> None:
    args = _parse()
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        from app.application.services.corp_actions_service import CorpActionsService

        svc = CorpActionsService(
            session,
            SqlAlchemySymbolRepository(session),
            SqlAlchemySyncRunRepository(session),
        )
        if args.apply_only:
            touched, updated = await svc.apply_factors()
            print(f"apply_only symbols={touched} rows={updated}")
        else:
            r = await svc.ingest(from_year=args.from_year)
            print(
                f"actions={r.actions} symbols_touched={r.symbols_touched} rows_updated={r.rows_updated}"
            )
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
