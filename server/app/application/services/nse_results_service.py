"""NSE results-day ingest: list → new XBRL → fundamentals_period (source=nse)."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.filings import (
    NseFilingsClient,
    NseResultFiling,
    broadcast_on_or_after,
)
from app.infrastructure.nse.xbrl import parse_financial_xbrl
from app.infrastructure.persistence.repositories import (
    SqlAlchemyFundamentalsPeriodRepository,
    SqlAlchemyNseFilingRepository,
)
from app.infrastructure.yahoo.statements import india_fiscal_quarter

ProgressFn = Callable[[str], None]


@dataclass(frozen=True, slots=True)
class NseResultsIngestResult:
    listed: int
    new_filings: int
    upserted: int
    skipped_unknown: int
    failed: int


class NseResultsService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        periods: SqlAlchemyFundamentalsPeriodRepository,
        filings: SqlAlchemyNseFilingRepository,
        sync_runs: SyncRunRepository,
        *,
        client: NseFilingsClient | None = None,
        delay_s: float = 0.4,
        on_progress: ProgressFn | None = None,
        raw_dir: Path | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._periods = periods
        self._filings = filings
        self._sync_runs = sync_runs
        self._client = client or NseFilingsClient()
        self._delay = delay_s
        self._progress = on_progress or (lambda _m: None)
        self._raw_dir = raw_dir

    async def ingest(
        self,
        *,
        since: date | None = None,
        limit: int | None = None,
        force: bool = False,
    ) -> NseResultsIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_RESULTS.value)
        await self._session.commit()
        since = since or (date.today() - timedelta(days=3))

        try:
            listed_rows = await asyncio.to_thread(self._client.list_quarterly)
            fresh = broadcast_on_or_after(listed_rows, since)
            # The live source of structured results (XBRL) since March 2025.
            try:
                structured = await asyncio.to_thread(self._client.list_integrated_results, since)
                fresh = fresh + structured
                self._progress(f"  integrated results with XBRL: {len(structured)}")
            except Exception as exc:  # noqa: BLE001
                self._progress(f"  integrated results miss: {exc}")
            try:
                integ = await asyncio.to_thread(self._client.list_integrated_announcements, since)
                fresh = fresh + integ
                self._progress(f"  integrated-filing announcements: {len(integ)}")
            except Exception as exc:  # noqa: BLE001
                self._progress(f"  integrated announcements miss: {exc}")
            try:
                board = await asyncio.to_thread(self._client.list_board_meeting_results, since)
                fresh = fresh + board
                self._progress(f"  board-meeting result announcements: {len(board)}")
            except Exception as exc:  # noqa: BLE001
                self._progress(f"  board-meeting announcements miss: {exc}")
            known = set() if force else await self._filings.known_urls()
            todo = _prefer_best([f for f in fresh if f.xbrl_url not in known])
            if limit is not None:
                todo = todo[:limit]

            id_map = await self._symbols.get_active_symbol_id_map()
            asof = datetime.now(timezone.utc)
            upserted = 0
            failed = 0
            skipped_unknown = 0
            batch: list[dict] = []

            self._progress(
                f"nse results: listed={len(listed_rows)} since={since} new={len(todo)}"
            )

            for i, filing in enumerate(todo, start=1):
                symbol_id = id_map.get(filing.symbol)
                if symbol_id is None:
                    skipped_unknown += 1
                    await self._mark(filing, asof, status="skip", error="symbol not in universe")
                    continue
                try:
                    xml = await asyncio.to_thread(self._client.download_xbrl, filing.xbrl_url)
                    parsed = parse_financial_xbrl(xml)
                    if (
                        parsed.sales_cr is None
                        and parsed.pat_cr is None
                        and parsed.eps_basic is None
                    ):
                        raise ValueError("no sales/pat/eps in XBRL")
                    if filing.period_type == "Q" and parsed.period_days and parsed.period_days > 100:
                        # A half-year or full-year file listed as a quarter: its totals would
                        # read as a doubled quarter. Keep it out of the quarterly table.
                        raise ValueError(f"not a quarter: figures cover {parsed.period_days} days")
                    if self._raw_dir is not None:
                        _save_raw(self._raw_dir, filing, xml)
                    batch.append(_period_row(symbol_id, filing, parsed, asof))
                    await self._mark(filing, asof, status="ok", error=None)
                    if len(batch) >= 20:
                        upserted += await self._periods.upsert_batch(batch)
                        await self._session.commit()
                        batch.clear()
                except Exception as exc:  # noqa: BLE001
                    failed += 1
                    err = str(exc)[:400]
                    st = "pdf" if "pdf-not-xbrl" in err else "fail"
                    if failed <= 12 or failed % 25 == 0:
                        self._progress(f"  {st} {filing.symbol}: {exc}")
                    await self._mark(filing, asof, status=st, error=err)

                if i % 10 == 0 or i == len(todo):
                    self._progress(
                        f"  {i}/{len(todo)} upserted={upserted + len(batch)} "
                        f"fail={failed} unknown={skipped_unknown}"
                    )
                if self._delay > 0 and i < len(todo):
                    await asyncio.sleep(self._delay)

            if batch:
                upserted += await self._periods.upsert_batch(batch)
                await self._session.commit()

            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()
            return NseResultsIngestResult(
                listed=len(listed_rows),
                new_filings=len(todo),
                upserted=upserted,
                skipped_unknown=skipped_unknown,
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

    async def _mark(
        self,
        filing: NseResultFiling,
        asof: datetime,
        *,
        status: str,
        error: str | None,
    ) -> None:
        await self._filings.upsert(
            {
                "symbol": filing.symbol,
                "xbrl_url": filing.xbrl_url,
                "seq_number": filing.seq_number,
                "period_end": filing.period_end,
                "broadcast_at": filing.broadcast_at,
                "consolidated": filing.consolidated,
                "status": status,
                "error": error,
                "fetched_at": asof,
            }
        )
        await self._session.commit()


def _period_row(symbol_id: UUID, filing: NseResultFiling, parsed, asof: datetime) -> dict:
    return {
        "symbol_id": symbol_id,
        "period_end": filing.period_end,
        "period_type": filing.period_type,
        "fiscal_quarter": india_fiscal_quarter(filing.period_end)
        if filing.period_type == "Q"
        else None,
        "sales_cr": parsed.sales_cr,
        "operating_profit_cr": parsed.operating_profit_cr,
        "ebit_cr": None,
        "ebitda_cr": None,
        "pat_cr": parsed.pat_cr,
        "eps_basic": parsed.eps_basic,
        "eps_diluted": parsed.eps_diluted,
        "equity_cr": parsed.equity_cr,
        "total_debt_cr": parsed.total_debt_cr,
        "total_assets_cr": None,
        "cash_cr": None,
        "cfo_cr": None,
        "capex_cr": None,
        "source": "nse",
        "fetched_at": asof,
    }


# "xbrl" = integrated-filing results that carry a real XBRL file; the
# "integrated" and "board" announcement wires only ever link a PDF.
_SOURCE_RANK = {"index": 0, "xbrl": 0, "integrated": 1, "board": 2}


def _prefer_best(filings: list[NseResultFiling]) -> list[NseResultFiling]:
    """One filing per symbol+period. Real-XBRL sources ("index", the
    official results index, and "integrated", the post-Mar-2025 filing
    wire) always beat the "board" fallback — board-meeting announcements
    are PDF-only by construction and hardcode consolidated=True regardless
    of the filing's real type, so ranking by `consolidated` alone (the old
    behavior) let that hardcoded flag beat a standalone-only reporter's
    genuinely parseable "index" entry (consolidated=False, correctly) every
    time. Source rank goes first; `consolidated` only breaks ties *within*
    the same source."""
    best: dict[tuple[str, date, str], NseResultFiling] = {}
    for f in filings:
        key = (f.symbol, f.period_end, f.period_type)
        cur = best.get(key)
        if cur is None:
            best[key] = f
            continue
        f_rank = _SOURCE_RANK.get(f.source, 99)
        cur_rank = _SOURCE_RANK.get(cur.source, 99)
        if f_rank < cur_rank:
            best[key] = f
        elif f_rank == cur_rank and f.consolidated and not cur.consolidated:
            best[key] = f
    return list(best.values())


def _save_raw(root: Path, filing: NseResultFiling, xml: str) -> None:
    root.mkdir(parents=True, exist_ok=True)
    name = f"{filing.symbol}_{filing.period_end.isoformat()}.xml"
    (root / name).write_text(xml, encoding="utf-8")
