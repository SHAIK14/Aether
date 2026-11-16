#!/usr/bin/env python3
"""Read concall transcripts in corp_documents that have not been read yet.

Resumable: each document is marked ok / thin / fail once read.

  python scripts/read_transcripts.py --from 2026-08-01
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.concall_service import read_transcripts
from app.core.config import settings


async def run(args: argparse.Namespace) -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    done = good = 0
    async with Session() as session:
        while True:
            n, g = await read_transcripts(session, args.from_date, limit=25, delay=args.delay)
            if n == 0:
                break
            done, good = done + n, good + g
            print(f"  read {done:,} · {good:,} with highlights", flush=True)
    await engine.dispose()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="from_date", type=date.fromisoformat, default=date(2026, 1, 1))
    ap.add_argument("--delay", type=float, default=0.3)
    asyncio.run(run(ap.parse_args()))
