"""Yahoo quarterly + annual statements → fundamentals_period."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.persistence.repositories import SqlAlchemyFundamentalsPeriodRepository
from app.infrastructure.yahoo.statements import StatementPeriod, fetch_statements

ProgressFn = Callable[[str], None]


@dataclass(frozen=True, slots=True)
class YahooStatementsResult:
    attempted: int
    symbols_ok: int
    periods_upserted: int
    failed: int


class YahooStatementsService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        periods: SqlAlchemyFundamentalsPeriodRepository,
        sync_runs: SyncRunRepository,
        *,
        delay_s: float = 0.5,
        on_progress: ProgressFn | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._periods = periods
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
        parquet_path: Path | None = None,
    ) -> YahooStatementsResult:
        run = await self._sync_runs.create(SyncJobType.YAHOO_STATEMENTS.value)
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
                done_ids = await self._periods.list_yahoo_symbol_ids()
                before = len(universe)
                universe = [s for s in universe if s.id not in done_ids]
                skipped = before - len(universe)
                self._progress(f"resume: skip {skipped} already have yahoo periods")

            attempted = len(universe)
            symbols_ok = 0
            failed = 0
            upserted = 0
            batch: list[dict] = []
            export_rows: list[dict] = []
            asof = datetime.now(timezone.utc)
            tickers: dict[UUID, str] = {}

            self._progress(f"yahoo statements: {attempted} symbols (delay={self._delay}s)")

            for i, sym in enumerate(universe, start=1):
                row = await asyncio.to_thread(fetch_statements, sym.symbol)
                if not row.ok:
                    failed += 1
                    if failed <= 15 or failed % 50 == 0:
                        self._progress(f"  miss {sym.symbol}: {row.error}")
                else:
                    symbols_ok += 1
                    tickers[sym.id] = sym.symbol
                    for period in row.periods:
                        rec = _to_row(sym.id, period, asof)
                        batch.append(rec)
                        if parquet_path is not None:
                            export_rows.append(_export_row(sym.symbol, period))

                if len(batch) >= 80:
                    upserted += await self._periods.upsert_batch(batch)
                    await self._session.commit()
                    batch.clear()

                if i % 10 == 0 or i == attempted:
                    self._progress(
                        f"  {i}/{attempted} ok={symbols_ok} periods={upserted + len(batch)} miss={failed}"
                    )

                if self._delay > 0 and i < attempted:
                    await asyncio.sleep(self._delay)

            if batch:
                upserted += await self._periods.upsert_batch(batch)
                await self._session.commit()

            if parquet_path is not None and export_rows:
                _write_parquet(parquet_path, export_rows)
                self._progress(f"wrote {len(export_rows)} rows → {parquet_path}")

            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()

            return YahooStatementsResult(
                attempted=attempted,
                symbols_ok=symbols_ok,
                periods_upserted=upserted,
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


def _to_row(symbol_id: UUID, p: StatementPeriod, asof: datetime) -> dict:
    return {
        "symbol_id": symbol_id,
        "period_end": p.period_end,
        "period_type": p.period_type,
        "fiscal_quarter": p.fiscal_quarter,
        "sales_cr": p.sales_cr,
        "operating_profit_cr": p.operating_profit_cr,
        "ebit_cr": p.ebit_cr,
        "ebitda_cr": p.ebitda_cr,
        "pat_cr": p.pat_cr,
        "eps_basic": p.eps_basic,
        "eps_diluted": p.eps_diluted,
        "equity_cr": p.equity_cr,
        "total_debt_cr": p.total_debt_cr,
        "total_assets_cr": p.total_assets_cr,
        "cash_cr": p.cash_cr,
        "cfo_cr": p.cfo_cr,
        "capex_cr": p.capex_cr,
        "receivables_cr": p.receivables_cr,
        "interest_income_cr": p.interest_income_cr,
        "st_investments_cr": p.st_investments_cr,
        "source": "yahoo",
        "fetched_at": asof,
    }


def _export_row(symbol: str, p: StatementPeriod) -> dict:
    return {
        "symbol": symbol,
        "period_end": p.period_end.isoformat(),
        "period_type": p.period_type,
        "fiscal_quarter": p.fiscal_quarter,
        "sales_cr": float(p.sales_cr) if p.sales_cr is not None else None,
        "operating_profit_cr": float(p.operating_profit_cr) if p.operating_profit_cr is not None else None,
        "ebit_cr": float(p.ebit_cr) if p.ebit_cr is not None else None,
        "ebitda_cr": float(p.ebitda_cr) if p.ebitda_cr is not None else None,
        "pat_cr": float(p.pat_cr) if p.pat_cr is not None else None,
        "eps_basic": float(p.eps_basic) if p.eps_basic is not None else None,
        "eps_diluted": float(p.eps_diluted) if p.eps_diluted is not None else None,
        "equity_cr": float(p.equity_cr) if p.equity_cr is not None else None,
        "total_debt_cr": float(p.total_debt_cr) if p.total_debt_cr is not None else None,
        "source": "yahoo",
    }


def _write_parquet(path: Path, rows: list[dict]) -> None:
    import pandas as pd

    path.parent.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(rows).to_parquet(path, index=False)

