"""Nightly Yahoo fundamentals → symbol_meta (mcap, shares, ratios)."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Callable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.persistence.models import SymbolMetaModel
from app.infrastructure.persistence.repositories import SqlAlchemySymbolMetaRepository
from app.infrastructure.yahoo import YahooFundamentals, fetch_fundamentals

ProgressFn = Callable[[str], None]


@dataclass(frozen=True, slots=True)
class YahooFundamentalsResult:
    attempted: int
    upserted: int
    with_mcap: int
    failed: int


class YahooFundamentalsService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        meta: SqlAlchemySymbolMetaRepository,
        sync_runs: SyncRunRepository,
        *,
        delay_s: float = 0.35,
        on_progress: ProgressFn | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._meta = meta
        self._sync_runs = sync_runs
        self._delay = delay_s
        self._progress = on_progress or (lambda _m: None)

    async def refresh(
        self,
        *,
        limit: int | None = None,
        offset: int = 0,
        only: list[str] | None = None,
        resume: bool = False,
    ) -> YahooFundamentalsResult:
        run = await self._sync_runs.create(SyncJobType.YAHOO_FUNDAMENTALS.value)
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

            skipped = 0
            if resume:
                done = await self._session.execute(
                    select(SymbolMetaModel.symbol_id).where(
                        SymbolMetaModel.fundamentals_asof.is_not(None),
                        SymbolMetaModel.fundamentals_source == "yahoo",
                    )
                )
                done_ids = {row[0] for row in done.all()}
                before = len(universe)
                universe = [s for s in universe if s.id not in done_ids]
                skipped = before - len(universe)
                self._progress(f"resume: skip {skipped} already enriched")

            attempted = len(universe)
            upserted = 0
            with_mcap = 0
            failed = 0
            batch: list[dict] = []
            asof = datetime.now(timezone.utc)

            self._progress(f"yahoo fundamentals: {attempted} symbols (delay={self._delay}s)")

            for i, sym in enumerate(universe, start=1):
                row = await asyncio.to_thread(fetch_fundamentals, sym.symbol)
                if not row.ok:
                    failed += 1
                    if failed <= 15 or failed % 50 == 0:
                        self._progress(f"  miss {sym.symbol}: {row.error}")
                else:
                    batch.append(_to_row(sym.id, row, asof))
                    if row.market_cap_cr is not None:
                        with_mcap += 1

                if len(batch) >= 40:
                    upserted += await self._meta.upsert_fundamentals_batch(batch)
                    await self._session.commit()
                    batch.clear()

                if i % 25 == 0 or i == attempted:
                    self._progress(
                        f"  {i}/{attempted} upserted={upserted + len(batch)} "
                        f"mcap={with_mcap} miss={failed}"
                    )

                if self._delay > 0 and i < attempted:
                    await asyncio.sleep(self._delay)

            if batch:
                upserted += await self._meta.upsert_fundamentals_batch(batch)
                await self._session.commit()

            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()

            return YahooFundamentalsResult(
                attempted=attempted,
                upserted=upserted,
                with_mcap=with_mcap,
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


def _to_row(symbol_id: UUID, row: YahooFundamentals, asof: datetime) -> dict:
    return {
        "symbol_id": symbol_id,
        "sector": None,
        "industry": None,
        "source": "unmapped",  # INSERT only; conflict keeps existing Screener source
        "market_cap_cr": row.market_cap_cr,
        "shares_outstanding": row.shares_outstanding,
        "float_shares": row.float_shares,
        "enterprise_value_cr": row.enterprise_value_cr,
        "trailing_pe": row.trailing_pe,
        "forward_pe": row.forward_pe,
        "price_to_book": row.price_to_book,
        "dividend_yield": row.dividend_yield,
        "beta": row.beta,
        "yahoo_sector": row.yahoo_sector,
        "yahoo_industry": row.yahoo_industry,
        "fundamentals_source": "yahoo",
        "fundamentals_asof": asof,
        "held_insiders_pct": row.held_insiders_pct,
        "held_institutions_pct": row.held_institutions_pct,
    }
