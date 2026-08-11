#!/usr/bin/env python3
"""Seed universe from EQUITY_L.csv + demo prices. Safe to re-run.

Sector/industry classification comes from Screener — run scripts/refresh_sectors.py after seed.
"""

import asyncio
import csv
import random
import sys
import uuid
from datetime import date
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.domain.entities import SyncJobStatus
from app.infrastructure.persistence.models import DailyPriceModel, SymbolModel, SyncRunModel

CSV_PATH = Path(__file__).resolve().parents[2] / "data" / "raw" / "EQUITY_L.csv"
TRADING_DATE = date(2026, 3, 9)
DEMO_PRICE_LIMIT = 400


async def seed() -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        count = await session.scalar(select(func.count()).select_from(SymbolModel))
        if count and count > 0:
            print(f"Symbols already exist ({count}). Skipping universe insert.")
            result = await session.execute(
                select(SymbolModel)
                .where(SymbolModel.is_active.is_(True))
                .order_by(SymbolModel.symbol)
                .limit(DEMO_PRICE_LIMIT)
            )
            symbols = list(result.scalars().all())
        else:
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
            await session.flush()
            print(f"Seeded {len(symbols)} symbols")
            symbols = symbols[:DEMO_PRICE_LIMIT]

        price_count = await session.scalar(
            select(func.count())
            .select_from(DailyPriceModel)
            .where(DailyPriceModel.trading_date == TRADING_DATE)
        )
        if price_count and price_count > 0:
            print(f"Prices for {TRADING_DATE} already exist ({price_count}). Done.")
            await session.commit()
            return

        price_rows: list[DailyPriceModel] = []
        for sym in symbols[:DEMO_PRICE_LIMIT]:
            prev = round(random.uniform(100, 3000), 2)
            change = round(random.uniform(-12, 12), 2)
            close = round(prev * (1 + change / 100), 2)
            price_rows.append(
                DailyPriceModel(
                    id=uuid.uuid4(),
                    trading_date=TRADING_DATE,
                    symbol_id=sym.id,
                    open=round(prev * random.uniform(0.99, 1.01), 2),
                    high=max(close, prev) * 1.02,
                    low=min(close, prev) * 0.98,
                    close=close,
                    volume=random.randint(100_000, 50_000_000),
                    prev_close=prev,
                    change_pct=change,
                )
            )
        session.add_all(price_rows)
        session.add(
            SyncRunModel(
                job_type="eod_prices",
                status=SyncJobStatus.SUCCESS.value,
                records_processed=len(price_rows),
            )
        )
        await session.commit()
        print(f"Seeded {len(price_rows)} demo prices for {TRADING_DATE}")
        print("Run: python scripts/refresh_sectors.py  (Screener sector/industry map)")


if __name__ == "__main__":
    asyncio.run(seed())
