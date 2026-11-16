"""BSE results snapshot → fundamentals_period (source=bse).

A going-forward companion to the NSE/Yahoo pipelines, not a backfill: BSE's
`TabResults_PAR/w` only ever returns the current rolling ~2-quarter
snapshot (confirmed by testing its `qtr` param -- it doesn't change the
response), same ceiling as Yahoo. What it gets us is a source that (a)
needs no XBRL/PDF parsing at all -- BSE parses server-side -- and (b)
covers small-caps NSE's structured index effectively abandons (verified:
MODIRUBBER, whose last NSE index entry is from Feb-2025, still returns a
real Jun-26 snapshot from BSE).
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.bse.results import BseResultsClient, BseResultsError
from app.infrastructure.persistence.repositories import SqlAlchemyFundamentalsPeriodRepository
from app.infrastructure.yahoo.statements import india_fiscal_quarter

ProgressFn = Callable[[str], None]


@dataclass(frozen=True, slots=True)
class BseResultsRunResult:
    attempted: int
    symbols_ok: int
    periods_upserted: int
    not_found: int
    failed: int


class BseResultsService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        periods: SqlAlchemyFundamentalsPeriodRepository,
        sync_runs: SyncRunRepository,
        *,
        client: BseResultsClient | None = None,
        delay_s: float = 0.4,
        on_progress: ProgressFn | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._periods = periods
        self._sync_runs = sync_runs
        self._client = client or BseResultsClient()
        self._delay = delay_s
        self._progress = on_progress or (lambda _m: None)

    async def refresh(
        self,
        *,
        limit: int | None = None,
        offset: int = 0,
        only: list[str] | None = None,
    ) -> BseResultsRunResult:
        run = await self._sync_runs.create(SyncJobType.BSE_RESULTS.value)
        await self._session.commit()

        try:
            if only:
                wanted = {s.upper() for s in only}
                universe = [s for s in await self._symbols.list_active() if s.symbol.upper() in wanted]
            else:
                universe = await self._symbols.list_active()
                if offset:
                    universe = universe[offset:]
                if limit is not None:
                    universe = universe[:limit]

            attempted = len(universe)
            symbols_ok = 0
            not_found = 0
            failed = 0
            upserted = 0
            batch: list[dict] = []
            asof = datetime.now(timezone.utc)

            self._progress(f"bse results: {attempted} symbols (delay={self._delay}s)")

            for i, sym in enumerate(universe, start=1):
                try:
                    lookup = await asyncio.to_thread(self._client.lookup_scrip_code, sym.symbol)
                    if lookup is None:
                        not_found += 1
                    else:
                        scrip_code, _isin = lookup
                        quarters = await asyncio.to_thread(self._client.fetch_results_snapshot, scrip_code)
                        if quarters:
                            symbols_ok += 1
                            for q in quarters:
                                batch.append(_to_row(sym.id, q, asof))
                        else:
                            not_found += 1
                except BseResultsError as exc:
                    failed += 1
                    # BSE refusing every request (HTTP 403) must not look like a
                    # quiet day: stop early and record the run as failed.
                    if failed >= 5 and symbols_ok == 0 and not_found == 0:
                        raise BseResultsError(f"first {failed} symbols all failed: {exc}") from exc
                    if failed <= 15 or failed % 50 == 0:
                        self._progress(f"  fail {sym.symbol}: {exc}")

                if len(batch) >= 80:
                    upserted += await self._periods.upsert_batch(batch)
                    await self._session.commit()
                    batch.clear()

                if i % 25 == 0 or i == attempted:
                    self._progress(
                        f"  {i}/{attempted} ok={symbols_ok} periods={upserted + len(batch)} "
                        f"not_found={not_found} fail={failed}"
                    )

                if self._delay > 0 and i < attempted:
                    await asyncio.sleep(self._delay)

            if batch:
                upserted += await self._periods.upsert_batch(batch)
                await self._session.commit()

            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()

            return BseResultsRunResult(
                attempted=attempted,
                symbols_ok=symbols_ok,
                periods_upserted=upserted,
                not_found=not_found,
                failed=failed,
            )
        except Exception as exc:
            await self._session.rollback()
            try:
                await self._sync_runs.complete_failed(run.id, str(exc)[:500])
                await self._session.commit()
            except Exception:  # noqa: BLE001
                pass
            raise


def _to_row(symbol_id: UUID, q, asof: datetime) -> dict:
    return {
        "symbol_id": symbol_id,
        "period_end": q.period_end,
        "period_type": "Q",
        "fiscal_quarter": india_fiscal_quarter(q.period_end),
        "sales_cr": q.sales_cr,
        "operating_profit_cr": None,
        "ebit_cr": None,
        "ebitda_cr": None,
        "pat_cr": q.pat_cr,
        "eps_basic": q.eps_basic,
        "eps_diluted": None,
        "equity_cr": None,
        "total_debt_cr": None,
        "total_assets_cr": None,
        "cash_cr": None,
        "cfo_cr": None,
        "capex_cr": None,
        "source": "bse",
        "fetched_at": asof,
    }
