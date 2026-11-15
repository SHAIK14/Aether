#!/usr/bin/env python3
"""Run the combination study and store the result in study_cache.

Loads all prices and signal history into memory (about 1.5 GB) and takes
roughly a minute. Not for the API process; run it from a job runner.

  python scripts/run_combo_study.py
"""

from __future__ import annotations

import asyncio
import json
import sys
import time
from pathlib import Path

import pandas as pd
from sqlalchemy.ext.asyncio import create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.combo_study import build_frame, run
from app.core.config import settings

KEY = "combo_study"


async def main() -> None:
    t0 = time.time()
    engine = create_async_engine(settings.database_url, echo=False)
    async with engine.connect() as conn:
        raw = (await conn.get_raw_connection()).driver_connection
        prices = pd.DataFrame(
            await raw.fetch(
                "SELECT symbol_id, trading_date, (open*adj_factor)::float8 AS open, "
                "(high*adj_factor)::float8 AS high, (low*adj_factor)::float8 AS low, "
                "(close*adj_factor)::float8 AS close, close::float8 AS raw_close, volume "
                "FROM daily_prices ORDER BY symbol_id, trading_date"
            ),
            columns=["symbol_id", "trading_date", "open", "high", "low", "close", "raw_close", "volume"],
        )
        signals = pd.DataFrame(
            await raw.fetch(
                "SELECT symbol_id, d, rs, rs_1m, rs_chg_1m, ext_atr_x10, bursts_3m, flags FROM signal_history"
            ),
            columns=["symbol_id", "d", "rs", "rs_1m", "rs_chg_1m", "ext_atr_x10", "bursts_3m", "flags"],
        )
        industry = {
            r["symbol_id"]: r["industry"]
            for r in await raw.fetch(
                "SELECT symbol_id, industry FROM symbol_meta WHERE industry IS NOT NULL AND industry <> ''"
            )
        }
        catalysts = pd.DataFrame(
            await raw.fetch("SELECT symbol_id, event_date, tag FROM catalysts"),
            columns=["symbol_id", "event_date", "tag"],
        )
        print(f"loaded in {time.time() - t0:.0f}s; building frame …", flush=True)
        result = run(build_frame(prices, signals, industry, catalysts))
        result["catalysts_from"] = (
            catalysts["event_date"].min().isoformat() if len(catalysts) else None
        )
        async with raw.transaction():
            await raw.execute(
                "INSERT INTO study_cache (key, payload, computed_at) VALUES ($1, $2::jsonb, now()) "
                "ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, computed_at = now()",
                KEY,
                json.dumps(result),
            )
    await engine.dispose()
    holds = [c["label"] for c in result["combos"] if c["verdict"] == "holds"]
    print(f"stored {len(result['combos'])} combos over {result['rows_total']:,} rows in {time.time() - t0:.0f}s")
    print("holds in both periods:", "; ".join(holds))
    for c in result["combos"]:
        if c["key"].startswith(("why_", "turn_")):
            a = c["all"]
            if "edge20" in a:
                print(f"  {c['label'][:46]:46} n={a['n']:>6} e5 {a['edge5']:+.1f} e20 {a['edge20']:+.1f} e60 {a['edge60']:+.1f} win20 {a['win20']:.0f}% mfe5 {a['mfe5']:+.1f} mae5 {a['mae5']:+.1f}")
            else:
                print(f"  {c['label'][:46]:46} n={a['n']} (too few)")


if __name__ == "__main__":
    asyncio.run(main())
