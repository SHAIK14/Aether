#!/usr/bin/env python3
"""Rebuild signal_history from daily_prices (vectorised, whole history).

  python scripts/build_signal_history.py                 # everything
  python scripts/build_signal_history.py --from 2026-01-01

Rows on or after --from are deleted and rewritten. The full price history is
always loaded, because every row needs up to 252 prior bars.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from datetime import date
from pathlib import Path

import pandas as pd
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.daily_metrics_service import BENCHMARK_CODE
from app.application.services.signal_history import build_history_frame
from app.core.config import settings

COLUMNS = ["symbol_id", "d", "rs", "rs_1m", "rs_chg_1m", "ext_atr_x10", "bursts_3m", "flags"]


def _int(v):
    return None if pd.isna(v) else int(v)


async def run(args: argparse.Namespace) -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    t0 = time.time()
    async with engine.connect() as conn:
        raw = (await conn.get_raw_connection()).driver_connection
        rows = await raw.fetch(
            "SELECT symbol_id, trading_date, (close*adj_factor)::float8 AS close, "
            "(high*adj_factor)::float8 AS high, (low*adj_factor)::float8 AS low, volume "
            "FROM daily_prices ORDER BY symbol_id, trading_date"
        )
        prices = pd.DataFrame(rows, columns=["symbol_id", "trading_date", "close", "high", "low", "volume"])
        bench = {
            r["trading_date"]: float(r["close"])
            for r in await raw.fetch(
                "SELECT trading_date, close FROM index_prices WHERE code = $1", BENCHMARK_CODE
            )
        }
        print(f"loaded {len(prices):,} bars in {time.time() - t0:.0f}s; computing …", flush=True)
        df = build_history_frame(prices, bench)
        df = df[df["d"] >= args.from_date]
        print(f"computed {len(df):,} rows in {time.time() - t0:.0f}s; writing …", flush=True)

        async with raw.transaction():
            await raw.execute("DELETE FROM signal_history WHERE d >= $1", args.from_date)
            step = 200_000
            for i in range(0, len(df), step):
                chunk = df.iloc[i : i + step]
                records = [
                    (sid, d, int(rs), _int(a), _int(b), _int(c), _int(e), int(f))
                    for sid, d, rs, a, b, c, e, f in chunk.itertuples(index=False, name=None)
                ]
                await raw.copy_records_to_table("signal_history", records=records, columns=COLUMNS)
                print(f"  {min(i + step, len(df)):,}/{len(df):,}", flush=True)
    async with engine.connect() as conn:
        await conn.execute(text("ANALYZE signal_history"))
        await conn.commit()
    await engine.dispose()
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="from_date", type=date.fromisoformat, default=date(2020, 1, 1))
    asyncio.run(run(ap.parse_args()))
