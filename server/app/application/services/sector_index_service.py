"""Build sector_index_daily — equal-weight NSE-sector indices + several
self-computed cap-segment benchmarks, all from the same daily_prices/adj_factor
data and the same equal-weight math, so Sector Rotation compares apples to
apples no matter which benchmark is selected.

Why not just use index_prices' official rows? They only have ~1 month of
history (recently started ingestion) -- too short for a rotation trail.
daily_prices goes back to 2020, so computing our own benchmarks the same way
as the sector legs gives years of usable history instead, and keeps the
numerator (sector) and denominator (benchmark) methodologically consistent.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SyncRunRepository
from app.infrastructure.nse.taxonomy import get_nse_taxonomy
from app.infrastructure.persistence.models import (
    DailyPriceModel,
    IndexMemberModel,
    SectorIndexModel,
    SymbolMetaModel,
    SymbolModel,
)

# Cap-segment / breadth benchmarks a sector can be measured against. All-caps
# NSE index codes -- no collision risk with real NSE Sector names (Title Case,
# spaces). Deliberately broad-market only (large/mid/small/micro-cap and
# total-market breadth) -- thematic/sector Nifty indices (NIFTYBANK, NIFTYIT,
# ...) are excluded since they'd just duplicate what the sector legs already
# measure and would make "vs" ambiguous (sector vs itself).
BENCHMARK_KEYS = [
    "NIFTY50",
    "NIFTY100",
    "NIFTY200",
    "NIFTY500",
    "NIFTYNEXT50",
    "NIFTYMIDCAP50",
    "NIFTYMIDCAP100",
    "NIFTYMIDCAP150",
    "NIFTYSMALLCAP50",
    "NIFTYSMALLCAP100",
    "NIFTYSMALLCAP250",
    "NIFTYMICROCAP250",
    "NIFTYTOTALMARKET",
]
BENCHMARK_KEY = "NIFTY500"  # default, kept for callers that don't pick one
SEED_VALUE = 1000.0

LEVEL_SECTOR = "sector"
LEVEL_INDUSTRY = "industry"
LEVEL_BENCHMARK = "benchmark"


@dataclass(slots=True)
class SectorIndexResult:
    sessions: int
    sectors: int
    rows_upserted: int


class SectorIndexService:
    def __init__(self, session: AsyncSession, sync_runs: SyncRunRepository) -> None:
        self._session = session
        self._sync_runs = sync_runs

    async def build(self, from_date: date, to_date: date) -> SectorIndexResult:
        run = await self._sync_runs.create(SyncJobType.SECTOR_INDEX.value)
        await self._session.commit()
        try:
            result = await self._build(from_date, to_date)
            await self._sync_runs.complete_success(run.id, result.rows_upserted)
            await self._session.commit()
            return result
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise

    async def _build(self, from_date: date, to_date: date) -> SectorIndexResult:
        tax = get_nse_taxonomy()

        # symbol_id -> (NSE sector rolled up via taxonomy.py, raw Screener industry)
        meta_rows = (
            await self._session.execute(
                select(SymbolMetaModel.symbol_id, SymbolMetaModel.sector)
                .join(SymbolModel, SymbolModel.id == SymbolMetaModel.symbol_id)
                .where(SymbolMetaModel.sector.is_not(None))
                .where(SymbolModel.is_active.is_(True))
                .where(SymbolModel.series == "EQ")
            )
        ).all()
        symbol_to_sector: dict[UUID, str] = {}
        symbol_to_industry: dict[UUID, str] = {}
        for sid, screener_sector in meta_rows:
            symbol_to_industry[sid] = screener_sector
            nse_sector = tax.sector_for_industry(screener_sector)
            if nse_sector:
                symbol_to_sector[sid] = nse_sector

        # Each benchmark universe's constituents -> synthetic index members
        benchmark_ids: dict[str, set[UUID]] = {}
        for code in BENCHMARK_KEYS:
            ids = set(
                (
                    await self._session.execute(
                        select(IndexMemberModel.symbol_id)
                        .join(SymbolModel, SymbolModel.id == IndexMemberModel.symbol_id)
                        .where(IndexMemberModel.code == code)
                        .where(SymbolModel.is_active.is_(True))
                        .where(SymbolModel.series == "EQ")
                    )
                )
                .scalars()
                .all()
            )
            benchmark_ids[code] = ids

        all_benchmark_ids: set[UUID] = set()
        for ids in benchmark_ids.values():
            all_benchmark_ids |= ids

        # One bulk pull of prices for the whole window, one day back extra
        # so the first session in range has a prior close to return off.
        price_rows = (
            await self._session.execute(
                select(
                    DailyPriceModel.symbol_id,
                    DailyPriceModel.trading_date,
                    DailyPriceModel.close,
                    DailyPriceModel.adj_factor,
                )
                .where(DailyPriceModel.trading_date >= from_date)
                .where(DailyPriceModel.trading_date <= to_date)
                .where(
                    DailyPriceModel.symbol_id.in_(set(symbol_to_industry) | all_benchmark_ids)
                )
            )
        ).all()

        # {symbol_id: {date: adj_close}}
        by_symbol: dict[UUID, dict[date, float]] = {}
        for sid, d, close, adj in price_rows:
            by_symbol.setdefault(sid, {})[d] = float(close) * float(adj or 1)

        trading_dates = sorted({d for prices in by_symbol.values() for d in prices})
        if len(trading_dates) < 2:
            return SectorIndexResult(sessions=0, sectors=0, rows_upserted=0)

        # Existing last index value per (level, sector), to chain from (incremental runs)
        existing = (
            await self._session.execute(
                select(
                    SectorIndexModel.level,
                    SectorIndexModel.sector,
                    SectorIndexModel.trading_date,
                    SectorIndexModel.index_value,
                )
                .where(SectorIndexModel.trading_date < trading_dates[0])
                .order_by(SectorIndexModel.trading_date.desc())
            )
        ).all()
        last_value: dict[tuple[str, str], float] = {}
        for level, sector, _d, val in existing:
            last_value.setdefault((level, sector), float(val))

        # Each grouping level shares the same equal-weight chaining logic below,
        # just with a different symbol -> group-name map and a different level tag.
        groups: list[tuple[str, dict[str, list[UUID]]]] = []

        members_by_sector: dict[str, list[UUID]] = {s: [] for s in set(symbol_to_sector.values())}
        for sid, sector in symbol_to_sector.items():
            members_by_sector[sector].append(sid)
        groups.append((LEVEL_SECTOR, members_by_sector))

        members_by_industry: dict[str, list[UUID]] = {s: [] for s in set(symbol_to_industry.values())}
        for sid, industry in symbol_to_industry.items():
            members_by_industry[industry].append(sid)
        groups.append((LEVEL_INDUSTRY, members_by_industry))

        members_by_benchmark: dict[str, list[UUID]] = {code: list(ids) for code, ids in benchmark_ids.items()}
        groups.append((LEVEL_BENCHMARK, members_by_benchmark))

        total_groups = sum(len(members) for _level, members in groups)

        payload: list[dict] = []
        for i in range(1, len(trading_dates)):
            prev_d, cur_d = trading_dates[i - 1], trading_dates[i]
            for level, members_by_group in groups:
                for group_name, member_ids in members_by_group.items():
                    rets = []
                    for sid in member_ids:
                        prices = by_symbol.get(sid)
                        if not prices:
                            continue
                        p0, p1 = prices.get(prev_d), prices.get(cur_d)
                        if p0 and p1 and p0 > 0:
                            rets.append(p1 / p0 - 1)
                    if not rets:
                        continue
                    avg_ret = sum(rets) / len(rets)
                    key = (level, group_name)
                    prior = last_value.get(key, SEED_VALUE)
                    new_val = prior * (1 + avg_ret)
                    last_value[key] = new_val
                    payload.append(
                        {
                            "level": level,
                            "sector": group_name,
                            "trading_date": cur_d,
                            "index_value": new_val,
                            "member_count": len(rets),
                        }
                    )

        if payload:
            for i in range(0, len(payload), 500):
                chunk = payload[i : i + 500]
                stmt = insert(SectorIndexModel).values(chunk)
                stmt = stmt.on_conflict_do_update(
                    constraint="uq_sector_index_level_sector_date",
                    set_={
                        "index_value": stmt.excluded.index_value,
                        "member_count": stmt.excluded.member_count,
                    },
                )
                await self._session.execute(stmt)
            await self._session.commit()

        return SectorIndexResult(
            sessions=len(trading_dates) - 1, sectors=total_groups, rows_upserted=len(payload)
        )
