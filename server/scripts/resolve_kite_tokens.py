#!/usr/bin/env python3
"""Resolve kite_instrument_token for all active symbols from public Kite dump."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.eod_ingest_service import UniverseEnrichmentService
from app.core.config import settings
from app.infrastructure.kite.instruments import KiteInstrumentsClient
from app.infrastructure.persistence.repositories import (
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)


async def main() -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        service = UniverseEnrichmentService(
            symbols=SqlAlchemySymbolRepository(session),
            instruments=KiteInstrumentsClient(),
            sync_runs=SqlAlchemySyncRunRepository(session),
        )
        result = await service.resolve_tokens()
        await session.commit()

    print(f"Updated kite tokens: {result.matched}")
    print(f"Active symbols still missing token: {result.missing}")


if __name__ == "__main__":
    asyncio.run(main())
