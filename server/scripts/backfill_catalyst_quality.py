#!/usr/bin/env python3
"""One-off: apply the catalyst-quality rules to rows already stored.

- un-escapes HTML entities in titles ("&#8377;" -> "₹")
- moves tax / court / regulator "orders" from the order tag to legal
- reads the order value out of the title, then out of matching headlines

Safe to rerun.

  python scripts/backfill_catalyst_quality.py            # text and headlines only
  python scripts/backfill_catalyst_quality.py --pdfs 5000  # also read the attached letters (slow)
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import date
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.catalyst_quality import clean_text, is_official_order, order_value_cr
from app.application.services.catalysts import fill_order_values_from_news, fill_order_values_from_pdfs
from app.core.config import settings


async def run(args: argparse.Namespace) -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with Session() as session:
        rows = (
            await session.execute(
                text("SELECT id, tag, title FROM catalysts WHERE tag = 'order' OR title LIKE '%&%;%'")
            )
        ).all()
        updates, retagged, valued = [], 0, 0
        for r in rows:
            title = clean_text(r.title)
            tag, value = r.tag, None
            if tag == "order":
                if is_official_order(title):
                    tag, retagged = "legal", retagged + 1
                else:
                    value = order_value_cr(title)
                    valued += value is not None
            updates.append({"id": r.id, "tag": tag, "title": title, "v": value, "src": "text" if value is not None else None})
        for i in range(0, len(updates), 1000):
            await session.execute(
                text(
                    "UPDATE catalysts SET tag = :tag, title = :title, "
                    "value_cr = COALESCE(:v, CASE WHEN value_src IN ('pdf', 'news') THEN value_cr END), "
                    "value_src = COALESCE(:src, CASE WHEN value_src IN ('pdf', 'news', 'none') THEN value_src END) "
                    "WHERE id = :id"
                ),
                updates[i : i + 1000],
            )
        await session.commit()
        from_news = await fill_order_values_from_news(session, date(2020, 1, 1))
        if args.pdfs:
            done = got = 0
            while done < args.pdfs:
                n, v = await fill_order_values_from_pdfs(session, date(2020, 1, 1), limit=25)
                if n == 0:
                    break
                done, got = done + n, got + v
                print(f"  pdfs read {done:,} · {got:,} with a value", flush=True)
        print(
            f"{len(rows):,} rows checked · {retagged:,} tax/court orders moved to legal · "
            f"{valued:,} order values from filings · {from_news:,} from headlines"
        )
    await engine.dispose()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdfs", type=int, default=0, help="also read up to N attached order letters")
    asyncio.run(run(ap.parse_args()))
