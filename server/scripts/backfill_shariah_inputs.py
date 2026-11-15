#!/usr/bin/env python3
"""One-off: fill receivables / interest income / short-term investments on the
existing Yahoo annual rows, then rebuild the Shariah screen.

The regular statements job (refresh_yahoo_statements.py) now stores these
fields itself; this script exists because a full statements re-pull takes
hours, while the Shariah rules only need the annual balance sheet and income
statement.

  python scripts/backfill_shariah_inputs.py            # symbols still missing inputs
  python scripts/backfill_shariah_inputs.py --all
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.application.services.shariah_screen_service import ShariahScreenService
from app.core.config import settings
from app.infrastructure.yahoo import nse_yahoo_ticker
from app.infrastructure.yahoo.statements import (
    _ASSETS,
    _INTEREST_INCOME,
    _RECEIVABLES,
    _ST_INVESTMENTS,
    _col_date,
    _pick,
)

_PENDING = text(
    """
    SELECT s.id, s.symbol FROM symbols s
    WHERE s.is_active AND EXISTS (
        SELECT 1 FROM fundamentals_period f
        WHERE f.symbol_id = s.id AND f.period_type = 'Y' AND f.source = 'yahoo'
    ) AND (:all OR NOT EXISTS (
        SELECT 1 FROM fundamentals_period f
        WHERE f.symbol_id = s.id AND f.period_type = 'Y' AND f.source = 'yahoo'
          AND (f.receivables_cr IS NOT NULL OR f.interest_income_cr IS NOT NULL)
    ))
    ORDER BY s.symbol
    """
)

_UPDATE = text(
    """
    UPDATE fundamentals_period f SET
        receivables_cr = :rec * COALESCE(f.total_assets_cr / NULLIF(:assets, 0), 1),
        interest_income_cr = :ii * COALESCE(f.total_assets_cr / NULLIF(:assets, 0), 1),
        st_investments_cr = :inv * COALESCE(f.total_assets_cr / NULLIF(:assets, 0), 1)
    WHERE f.symbol_id = :sid AND f.period_end = :end
      AND f.period_type = 'Y' AND f.source = 'yahoo'
    """
)


def _fetch(symbol: str) -> list[dict]:
    """Annual inputs in the statement's own currency. The UPDATE rescales by
    stored-assets / fetched-assets, which converts USD reporters to the INR
    basis already on file without needing the currency."""
    import yfinance as yf

    kw = {"money": True, "ccy": "INR", "usd_inr": None}
    try:
        t = yf.Ticker(nse_yahoo_ticker(symbol))
        bs, inc = t.balance_sheet, t.income_stmt
    except Exception:  # noqa: BLE001 -- batch must continue
        return []
    if bs is None or getattr(bs, "empty", True):
        return []
    out = []
    for col in bs.columns:
        end = _col_date(col)
        if end is None:
            continue
        out.append(
            {
                "end": end,
                "assets": _pick(bs, _ASSETS, col, **kw),
                "rec": _pick(bs, _RECEIVABLES, col, **kw),
                "inv": _pick(bs, _ST_INVESTMENTS, col, **kw),
                "ii": _pick(inc, _INTEREST_INCOME, col, **kw),
            }
        )
    return out


async def run(args: argparse.Namespace) -> None:
    engine = create_async_engine(settings.database_url, echo=False)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    loop = asyncio.get_running_loop()
    pool = ThreadPoolExecutor(max_workers=args.workers)
    async with Session() as session:
        todo = (await session.execute(_PENDING, {"all": args.all})).all()
        if args.limit:
            todo = todo[: args.limit]
        print(f"{len(todo)} symbols to fetch ({args.workers} workers)")
        done = filled = 0
        for i in range(0, len(todo), 40):
            chunk = todo[i : i + 40]
            results = await asyncio.gather(
                *(loop.run_in_executor(pool, _fetch, r.symbol) for r in chunk)
            )
            for row, periods in zip(chunk, results):
                done += 1
                if any(p["rec"] is not None or p["ii"] is not None for p in periods):
                    filled += 1
                for p in periods:
                    await session.execute(_UPDATE, {"sid": row.id, **p})
            await session.commit()
            print(f"  {done}/{len(todo)} fetched · {filled} with inputs", flush=True)
        result = await ShariahScreenService(session).rebuild()
    await engine.dispose()
    print(
        f"shariah_screen: {result.total} stocks · TASIS compliant {result.tasis_compliant} · "
        f"AAOIFI compliant {result.aaoifi_compliant}"
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true", help="Refetch every symbol, not only missing ones")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=None)
    asyncio.run(run(ap.parse_args()))
