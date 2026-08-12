#!/usr/bin/env python3
"""Seed the symbols table from EQUITY_L.csv on a fresh install. Safe to re-run
(no-ops if symbols already exist). Real prices come from the nightly EOD job
(or ingest_daily_prices.py) once the API is up — this script only bootstraps
the universe, no demo/fake data.

Sector/industry classification comes from Screener — run scripts/refresh_sectors.py after seed.
"""

import asyncio
import csv
import sys
import uuid
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.infrastructure.persistence.models import SymbolModel

CSV_PATH = Path(__file__).resolve().parents[2] / "data" / "raw" / "EQUITY_L.csv"


async def seed() -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        count = await session.scalar(select(func.count()).select_from(SymbolModel))
        if count and count > 0:
            print(f"Symbols already exist ({count}). Nothing to do.")
            return

        if not CSV_PATH.exists():
            print(f"CSV not found: {CSV_PATH}")
            sys.exit(1)

        with CSV_PATH.open(newline="", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            symbols = []
            for row in reader:
                sym = row.get("SYMBOL") or row.get("Symbol")
                if not sym:
                    continue
                symbols.append(
                    SymbolModel(
                        id=uuid.uuid4(),
                        symbol=sym.strip().upper(),
                        name=(row.get("NAME OF COMPANY") or row.get("Name") or sym).strip(),
                        isin=(row.get(" ISIN") or row.get("ISIN") or "").strip() or None,
                        series=(row.get(" SERIES") or row.get("Series") or "EQ").strip(),
                        is_active=True,
                    )
                )
        session.add_all(symbols)
        await session.commit()
        print(f"Seeded {len(symbols)} symbols")
        print("Next: run scripts/refresh_sectors.py (Screener sector/industry map),")
        print("then ingest_daily_prices.py / start the API for real EOD prices.")


if __name__ == "__main__":
    asyncio.run(seed())
