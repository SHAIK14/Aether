"""Ingest NSE Shareholding Pattern (SHP) -> shareholding_period, historized per quarter.

Discovery is one cheap bulk call (NseShpClient.list_all, ~2.3k rows, current
quarter across the universe); XBRL is only downloaded for filings we don't
already have a (symbol_id, period_end) row for, to avoid re-fetching ~2.3k
XBRL files on every poll.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.shp import NseShpClient
from app.infrastructure.nse.shp_xbrl import parse_shp_xbrl
from app.infrastructure.persistence.models import ShareholdingPeriodModel


@dataclass(slots=True)
class ShpIngestResult:
    listed: int
    candidates: int
    upserted: int
    failed: int


@dataclass(slots=True)
class ShpBackfillResult:
    symbols_checked: int
    candidates: int
    upserted: int
    failed: int


def _pct(val) -> float | None:
    """XBRL gives a 0-1 fraction; this table stores percent (0-100), matching
    delivery_pct / held_insiders_pct elsewhere in the schema.

    Some older filings report the value already as a percent (e.g. 100.0)
    instead of a fraction (1.0) -- same tag, inconsistent unit across filing
    years. ×100 on those overflows the column with a nonsense number like
    10000.0. A real shareholding percentage can't exceed 100, so treat
    anything past that as unparseable (undefined) rather than storing or
    crashing on garbage -- same philosophy as the CAGR/OPM undefined-value fixes.
    """
    if val is None:
        return None
    pct = float(val) * 100
    if pct < 0 or pct > 100:
        return None
    return pct


class ShpIngestService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseShpClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseShpClient()

    async def ingest(self, since: date, *, delay_s: float = 0.25) -> ShpIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_SHP.value)
        await self._session.commit()
        try:
            id_map = await self._symbols.get_active_symbol_id_map()
            filings = await asyncio.to_thread(self._client.list_all)
            filings = [f for f in filings if f.broadcast_at and f.broadcast_at.date() >= since]

            existing = await self._session.execute(
                select(ShareholdingPeriodModel.symbol_id, ShareholdingPeriodModel.period_end)
            )
            have = {(row[0], row[1]) for row in existing}

            candidates = 0
            upserted = 0
            failed = 0
            for f in filings:
                sid = id_map.get(f.symbol)
                if sid is None or (sid, f.period_end) in have:
                    continue
                candidates += 1
                try:
                    xml_text = await asyncio.to_thread(self._client.download_xbrl, f.xbrl_url)
                    parsed = parse_shp_xbrl(xml_text)
                except Exception:
                    failed += 1
                    continue

                try:
                    await self._upsert(sid, f.period_end, f.broadcast_at, f.xbrl_url, parsed)
                    upserted += 1
                    have.add((sid, f.period_end))
                except Exception:
                    failed += 1
                    await self._session.rollback()
                if delay_s:
                    await asyncio.sleep(delay_s)

            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()
            return ShpIngestResult(
                listed=len(filings), candidates=candidates, upserted=upserted, failed=failed
            )
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise

    async def backfill_history(self, *, delay_s: float = 0.25) -> ShpBackfillResult:
        """Per-symbol pull of ALL available SHP filing history (list_symbol
        returns up to ~20 quarters per company), not just the current
        quarter. One-time-ish — cheap on repeat runs since already-ingested
        (symbol_id, period_end) pairs are skipped before any XBRL download."""
        run = await self._sync_runs.create(SyncJobType.NSE_SHP.value)
        await self._session.commit()
        try:
            id_map = await self._symbols.get_active_symbol_id_map()
            existing = await self._session.execute(
                select(ShareholdingPeriodModel.symbol_id, ShareholdingPeriodModel.period_end)
            )
            have = {(row[0], row[1]) for row in existing}

            symbols_checked = 0
            candidates = 0
            upserted = 0
            failed = 0
            for symbol, sid in id_map.items():
                symbols_checked += 1
                try:
                    filings = await asyncio.to_thread(self._client.list_symbol, symbol)
                except Exception:
                    failed += 1
                    if delay_s:
                        await asyncio.sleep(delay_s)
                    continue

                for f in filings:
                    if (sid, f.period_end) in have:
                        continue
                    candidates += 1
                    try:
                        xml_text = await asyncio.to_thread(self._client.download_xbrl, f.xbrl_url)
                        parsed = parse_shp_xbrl(xml_text)
                    except Exception:
                        failed += 1
                        continue
                    try:
                        await self._upsert(sid, f.period_end, f.broadcast_at, f.xbrl_url, parsed)
                        upserted += 1
                        have.add((sid, f.period_end))
                    except Exception:
                        failed += 1
                        await self._session.rollback()

                if delay_s:
                    await asyncio.sleep(delay_s)

            await self._sync_runs.complete_success(run.id, upserted)
            await self._session.commit()
            return ShpBackfillResult(
                symbols_checked=symbols_checked, candidates=candidates, upserted=upserted, failed=failed
            )
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise

    async def _upsert(self, sid, period_end, broadcast_at, xbrl_url, parsed) -> None:
        stmt = insert(ShareholdingPeriodModel).values(
            id=uuid4(),
            symbol_id=sid,
            period_end=period_end,
            broadcast_at=broadcast_at,
            promoter_pct=_pct(parsed.promoter_pct),
            promoter_pledge_pct=_pct(parsed.promoter_pledge_pct),
            fii_pct=_pct(parsed.fii_pct),
            dii_pct=_pct(parsed.dii_pct),
            public_pct=_pct(parsed.public_pct),
            non_institutions_pct=_pct(parsed.non_institutions_pct),
            fii_holder_count=parsed.fii_holder_count,
            dii_holder_count=parsed.dii_holder_count,
            xbrl_url=xbrl_url,
        )
        stmt = stmt.on_conflict_do_update(
            constraint="uq_shp_symbol_period",
            set_={
                "broadcast_at": stmt.excluded.broadcast_at,
                "promoter_pct": stmt.excluded.promoter_pct,
                "promoter_pledge_pct": stmt.excluded.promoter_pledge_pct,
                "fii_pct": stmt.excluded.fii_pct,
                "dii_pct": stmt.excluded.dii_pct,
                "public_pct": stmt.excluded.public_pct,
                "non_institutions_pct": stmt.excluded.non_institutions_pct,
                "fii_holder_count": stmt.excluded.fii_holder_count,
                "dii_holder_count": stmt.excluded.dii_holder_count,
                "xbrl_url": stmt.excluded.xbrl_url,
            },
        )
        await self._session.execute(stmt)
        await self._session.commit()
