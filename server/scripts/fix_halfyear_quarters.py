"""Find NSE "quarter" rows that are really half-year (or full-year) totals and relabel them.

Some integrated XBRL filings carry only year-to-date figures under the OneD context, so a
September "quarter" read as April–September (about double). The parser now rejects these
(nse_results_service), this script fixes rows stored before that:

  1. suspects: NSE quarterly rows whose sales are 1.3–3.2× the previous quarter's
  2. download each one's XBRL (the same file the ingest read) and measure the period
  3. over 100 days: set period_type = 'H' (kept, not deleted; out of every quarterly read)

Run inside the API container:  python scripts/fix_halfyear_quarters.py [--dry-run]
"""

from __future__ import annotations

import asyncio
import sys
import time

from sqlalchemy import text

from app.core.database import SessionLocal
from app.infrastructure.nse.filings import NseFilingsClient
from app.infrastructure.nse.xbrl import parse_financial_xbrl

SUSPECTS = text(
    """
    WITH best AS (
        SELECT DISTINCT ON (symbol_id, period_end) symbol_id, period_end, sales_cr
        FROM fundamentals_period WHERE period_type = 'Q' AND source <> 'nse'
        ORDER BY symbol_id, period_end, CASE source WHEN 'yahoo' THEN 0 ELSE 1 END
    )
    SELECT f.symbol_id, s.symbol, f.period_end, f.sales_cr::float8, p.sales_cr::float8 AS prev
    FROM fundamentals_period f
    JOIN symbols s ON s.id = f.symbol_id
    JOIN best p ON p.symbol_id = f.symbol_id
       AND p.period_end = (date_trunc('month', f.period_end) - interval '2 months' - interval '1 day')::date
    WHERE f.source = 'nse' AND f.period_type = 'Q' AND p.sales_cr > 0
      AND f.sales_cr / p.sales_cr BETWEEN 1.3 AND 3.2
    ORDER BY f.period_end DESC
    """
)
URL = text("SELECT xbrl_url FROM nse_filings WHERE symbol = :s AND period_end = :d AND xbrl_url ILIKE '%.xml' ORDER BY broadcast_at DESC LIMIT 1")
RELABEL = text(
    """
    UPDATE fundamentals_period SET period_type = 'H'
    WHERE symbol_id = :sid AND period_end = :d AND source = 'nse' AND period_type = 'Q'
      AND NOT EXISTS (SELECT 1 FROM fundamentals_period x WHERE x.symbol_id = :sid AND x.period_end = :d AND x.source = 'nse' AND x.period_type = 'H')
    """
)


async def main(dry: bool) -> None:
    client = NseFilingsClient()
    async with SessionLocal() as s:
        rows = (await s.execute(SUSPECTS)).all()
        print(f"{len(rows)} suspects")
        fixed = kept = unknown = 0
        for r in rows:
            url = (await s.execute(URL, {"s": r.symbol, "d": r.period_end})).scalar()
            if not url:
                unknown += 1
                continue
            try:
                days = parse_financial_xbrl(await asyncio.to_thread(client.download_xbrl, url)).period_days
            except Exception as e:  # noqa: BLE001 - one bad file must not stop the rest
                print(f"  {r.symbol} {r.period_end}: {e}")
                unknown += 1
                continue
            if days and days > 100:
                fixed += 1
                print(f"  {r.symbol} {r.period_end}: {days} days, sales {r.sales_cr:,.0f} vs previous quarter {r.prev:,.0f} -> half-year")
                if not dry:
                    await s.execute(RELABEL, {"sid": r.symbol_id, "d": r.period_end})
            else:
                kept += 1
            time.sleep(0.4)  # gentle on NSE
        if not dry:
            await s.commit()
        print(f"relabelled {fixed}, real quarters {kept}, could not check {unknown}{' (dry run)' if dry else ''}")


if __name__ == "__main__":
    asyncio.run(main("--dry-run" in sys.argv))
