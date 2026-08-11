#!/usr/bin/env python3
"""Pull NSE bulk/block, FII/DII, and concall/PPT announcements.

  python scripts/ingest_nse_tape.py --deals --fii
  python scripts/ingest_nse_tape.py --docs --days 7
  python scripts/ingest_nse_tape.py --all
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
    p = argparse.ArgumentParser(description="Ingest NSE deals / FII / documents")
    p.add_argument("--deals", action="store_true")
    p.add_argument("--fii", action="store_true")
    p.add_argument("--docs", action="store_true")
    p.add_argument("--all", action="store_true")
    p.add_argument("--days", type=int, default=7, help="Announcement lookback for --docs")
    return p.parse_args()


async def main() -> None:
    args = _parse()
    do_deals = args.all or args.deals
    do_fii = args.all or args.fii
    do_docs = args.all or args.docs
    if not (do_deals or do_fii or do_docs):
        do_deals = do_fii = do_docs = True

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        symbols = SqlAlchemySymbolRepository(session)
        sync = SqlAlchemySyncRunRepository(session)
        if do_deals:
            from app.application.services.nse_deals_service import NseDealsService

            r = await NseDealsService(session, symbols, sync).ingest()
            print(f"deals upserted={r.upserted} asof={r.asof}")
        if do_fii:
            from app.application.services.fii_flow_service import FiiFlowService

            r = await FiiFlowService(session, sync).ingest()
            print(f"fii upserted={r.upserted} asof={r.asof}")
        if do_docs:
            from app.application.services.nse_documents_service import NseDocumentsService

            since = date.today() - timedelta(days=max(args.days, 1))
            r = await NseDocumentsService(session, symbols, sync).ingest(since=since)
            print(f"docs listed={r.listed} upserted={r.upserted} joins={r.joins}")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
