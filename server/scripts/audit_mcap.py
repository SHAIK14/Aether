#!/usr/bin/env python3
"""Flag Yahoo mcap vs shares_outstanding × our EOD close.

  python scripts/audit_mcap.py
  python scripts/audit_mcap.py --diverge 8
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.infrastructure.persistence.repositories import SqlAlchemySyncRunRepository


def _parse() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Mcap hygiene audit")
    p.add_argument("--diverge", type=float, default=5.0, help="Flag when |derived-Yahoo|/Yahoo >= pct")
    return p.parse_args()


async def main() -> None:
    args = _parse()
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        from app.application.services.mcap_audit_service import McapAuditService

        r = await McapAuditService(session, SqlAlchemySyncRunRepository(session)).run(
            diverge_pct=args.diverge
        )
        print(f"mcap audit checked={r.checked} flagged={r.flagged} (≥{args.diverge}%)")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
