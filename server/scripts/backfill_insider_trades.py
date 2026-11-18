#!/usr/bin/env python3
"""Backfill insider trades from NSE's filings list (data from 3 May 2026).

Resumable: filings already stored are skipped.

  python scripts/backfill_insider_trades.py
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.insider_trading_service import InsiderTradingIngestService
from app.core.config import settings
from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository, SqlAlchemySyncRunRepository


async def run() -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    total = 0
    async with Session() as session:
        while True:
            svc = InsiderTradingIngestService(
                session, SqlAlchemySymbolRepository(session), SqlAlchemySyncRunRepository(session), max_files=100
            )
            r = await svc.ingest(None, None)
            total += r.upserted
            print(f"  listed {svc.listed:,} · stored {total:,} trades · {svc.pending:,} filings left", flush=True)
            if svc.pending == 0:
                break
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(run())
