#!/usr/bin/env python3
"""Recompute the Shariah screen for every active stock.

  python scripts/build_shariah_screen.py
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.shariah_screen_service import ShariahScreenService
from app.core.config import settings


async def run() -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        result = await ShariahScreenService(session).rebuild()
    await engine.dispose()
    print(
        f"shariah_screen: {result.total} stocks · TASIS compliant {result.tasis_compliant} · "
        f"AAOIFI compliant {result.aaoifi_compliant}"
    )


if __name__ == "__main__":
    asyncio.run(run())
