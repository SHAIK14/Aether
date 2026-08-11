#!/usr/bin/env python3
"""Import Screener sector/industry exports into symbol_meta + config/sector_map.csv."""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.sector_map_service import SectorMapService
from app.core.config import settings
from app.infrastructure.persistence.repositories import (
    SqlAlchemySymbolMetaRepository,
    SqlAlchemySymbolRepository,
    SqlAlchemySyncRunRepository,
)
from app.infrastructure.screener.export_parser import parse_screener_sector_map

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SECTORS = ROOT / "data" / "raw" / "screener" / "sectors.xlsx"
DEFAULT_INDUSTRIES = ROOT / "data" / "raw" / "screener" / "industries.xlsx"
DEFAULT_CSV = ROOT / "config" / "sector_map.csv"


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Refresh sector/industry map from Screener exports")
    parser.add_argument("--sectors", type=Path, default=DEFAULT_SECTORS, help="Screener sectors XLSX")
    parser.add_argument("--industries", type=Path, default=DEFAULT_INDUSTRIES, help="Screener industries XLSX")
    parser.add_argument("--csv-out", type=Path, default=DEFAULT_CSV, help="Canonical CSV output path")
    parser.add_argument("--dry-run", action="store_true", help="Parse + write CSV only, skip DB")
    return parser.parse_args()


async def refresh(sectors: Path, industries: Path, csv_out: Path, *, dry_run: bool) -> None:
    if not sectors.exists():
        print(f"Sectors file not found: {sectors}")
        sys.exit(1)
    if not industries.exists():
        print(f"Industries file not found: {industries}")
        sys.exit(1)

    entries = parse_screener_sector_map(sectors, industries)
    with_sector = sum(1 for e in entries if e.sector)
    with_industry = sum(1 for e in entries if e.industry)
    with_both = sum(1 for e in entries if e.sector and e.industry)

    print(f"Parsed {len(entries)} NSE tickers from Screener exports")
    print(f"  with sector:   {with_sector}")
    print(f"  with industry: {with_industry}")
    print(f"  with both:     {with_both}")

    if dry_run:
        from app.infrastructure.screener.export_parser import write_sector_map_csv

        write_sector_map_csv(entries, csv_out)
        print(f"Dry run — wrote {csv_out}")
        return

    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with Session() as session:
        service = SectorMapService(
            symbols=SqlAlchemySymbolRepository(session),
            meta=SqlAlchemySymbolMetaRepository(session),
            sync_runs=SqlAlchemySyncRunRepository(session),
        )
        result = await service.import_entries(entries, csv_path=csv_out)
        await session.commit()

    print(f"Upserted {result.matched} symbol_meta rows (source=screener)")
    print(f"Skipped {result.skipped_unknown_symbol} tickers not in symbols table")
    print(f"CSV: {csv_out}")


def main() -> None:
    args = _parse_args()
    asyncio.run(refresh(args.sectors, args.industries, args.csv_out, dry_run=args.dry_run))


if __name__ == "__main__":
    main()
