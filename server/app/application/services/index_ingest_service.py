"""Ingest NSE index closes + membership; serve the trending tape."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.nse.indices import MEMBER_FILES, NseIndexClient
from app.infrastructure.persistence.models import (
    IndexMemberModel,
    IndexPriceModel,
    MarketIndexModel,
    SymbolMetaModel,
    SymbolModel,
)


@dataclass(slots=True)
class IndexIngestResult:
    from_date: date
    to_date: date
    sessions: int
    closes: int
    members: int
    unmatched: int


@dataclass(slots=True)
class IndexTapeRow:
    code: str
    name: str
    kind: str
    close: Decimal
    change_pct: Decimal | None
    chg_1w: Decimal | None
    chg_1m: Decimal | None
    chg_3m: Decimal | None
    chg_6m: Decimal | None
    chg_ytd: Decimal | None
    volume: int | None
    turnover_cr: Decimal | None
    pe: Decimal | None
    pb: Decimal | None
    members: int


@dataclass(slots=True)
class IndexMemberHit:
    symbol: str
    name: str
    sector: str | None
    industry: str | None
    change_pct: Decimal | None
    rs_rating: int | None


class IndexIngestService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: NseIndexClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or NseIndexClient()

    async def ingest(
        self,
        from_date: date,
        to_date: date,
        *,
        members: bool = True,
    ) -> IndexIngestResult:
        run = await self._sync_runs.create(SyncJobType.NSE_INDICES.value)
        await self._session.commit()
        try:
            rows = self._client.fetch_close_range(from_date, to_date)
            sessions = sorted({r.trading_date for r in rows})
            await self._upsert_indices(rows)
            closes = await self._upsert_prices(rows)
            member_n = unmatched = 0
            if members:
                member_n, unmatched = await self._refresh_members(to_date)
            await self._sync_runs.complete_success(run.id, closes + member_n)
            await self._session.commit()
            return IndexIngestResult(
                from_date=from_date,
                to_date=to_date,
                sessions=len(sessions),
                closes=closes,
                members=member_n,
                unmatched=unmatched,
            )
        except Exception as exc:
            await self._session.rollback()
            try:
                await self._sync_runs.complete_failed(run.id, str(exc)[:2000])
                await self._session.commit()
            except Exception:
                await self._session.rollback()
            raise

    async def tape(
        self,
        *,
        kind: str = "all",
        window: str = "1d",
    ) -> tuple[date | None, list[IndexTapeRow]]:
        asof = (
            await self._session.execute(select(func.max(IndexPriceModel.trading_date)))
        ).scalar_one_or_none()
        if asof is None:
            return None, []
        w_day = await self._session_back(asof, 5)
        m_day = await self._session_back(asof, 21)
        m3_day = await self._session_back(asof, 63)
        m6_day = await self._session_back(asof, 126)
        ytd_day = (
            await self._session.execute(
                select(func.min(IndexPriceModel.trading_date))
                .where(IndexPriceModel.trading_date >= date(asof.year, 1, 1))
                .where(IndexPriceModel.trading_date <= asof)
            )
        ).scalar_one_or_none()
        close_w = await self._close_map(w_day) if w_day else {}
        close_m = await self._close_map(m_day) if m_day else {}
        close_3m = await self._close_map(m3_day) if m3_day else {}
        close_6m = await self._close_map(m6_day) if m6_day else {}
        close_ytd = await self._close_map(ytd_day) if ytd_day else {}
        counts = dict(
            (
                await self._session.execute(
                    select(IndexMemberModel.code, func.count())
                    .group_by(IndexMemberModel.code)
                )
            ).all()
        )
        stmt = (
            select(MarketIndexModel, IndexPriceModel)
            .join(IndexPriceModel, IndexPriceModel.code == MarketIndexModel.code)
            .where(IndexPriceModel.trading_date == asof)
        )
        if kind not in ("", "all"):
            stmt = stmt.where(MarketIndexModel.kind == kind)
        out: list[IndexTapeRow] = []
        def chg(cur: Decimal, prior: Decimal | None) -> Decimal | None:
            return (((cur / prior) - 1) * 100).quantize(Decimal("0.01")) if prior else None

        for idx, px in (await self._session.execute(stmt)).all():
            close = Decimal(str(px.close))
            chg_d = Decimal(str(px.change_pct)) if px.change_pct is not None else None
            out.append(
                IndexTapeRow(
                    code=idx.code,
                    name=idx.name,
                    kind=idx.kind,
                    close=close,
                    change_pct=chg_d,
                    chg_1w=chg(close, close_w.get(idx.code)),
                    chg_1m=chg(close, close_m.get(idx.code)),
                    chg_3m=chg(close, close_3m.get(idx.code)),
                    chg_6m=chg(close, close_6m.get(idx.code)),
                    chg_ytd=chg(close, close_ytd.get(idx.code)),
                    volume=int(px.volume) if px.volume is not None else None,
                    turnover_cr=Decimal(str(px.turnover_cr)) if px.turnover_cr is not None else None,
                    pe=Decimal(str(px.pe)) if px.pe is not None else None,
                    pb=Decimal(str(px.pb)) if px.pb is not None else None,
                    members=int(counts.get(idx.code, 0)),
                )
            )
        key = {
            "1w": lambda r: r.chg_1w,
            "1m": lambda r: r.chg_1m,
            "3m": lambda r: r.chg_3m,
            "6m": lambda r: r.chg_6m,
            "ytd": lambda r: r.chg_ytd,
        }.get(window, lambda r: r.change_pct)
        out.sort(key=lambda r: (key(r) is None, -(key(r) or Decimal(0)), r.name))
        return asof, out

    async def members(self, code: str) -> tuple[date | None, list[IndexMemberHit]]:
        code = code.upper()
        asof = (
            await self._session.execute(select(func.max(IndexMemberModel.asof)).where(IndexMemberModel.code == code))
        ).scalar_one_or_none()
        if asof is None:
            return None, []
        from app.infrastructure.persistence.models import DailyMetricsModel, DailyPriceModel

        px_asof = (
            await self._session.execute(select(func.max(DailyMetricsModel.asof_date)))
        ).scalar_one_or_none()
        stmt = (
            select(
                SymbolModel.symbol,
                SymbolModel.name,
                SymbolMetaModel.sector,
                SymbolMetaModel.industry,
                DailyPriceModel.change_pct,
                DailyMetricsModel.rs_rating,
            )
            .join(IndexMemberModel, IndexMemberModel.symbol_id == SymbolModel.id)
            .outerjoin(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .outerjoin(
                DailyMetricsModel,
                (DailyMetricsModel.symbol_id == SymbolModel.id)
                & (DailyMetricsModel.asof_date == px_asof),
            )
            .outerjoin(
                DailyPriceModel,
                (DailyPriceModel.symbol_id == SymbolModel.id)
                & (DailyPriceModel.trading_date == px_asof),
            )
            .where(IndexMemberModel.code == code)
        )
        hits = [
            IndexMemberHit(
                symbol=r.symbol,
                name=r.name,
                sector=r.sector,
                industry=r.industry,
                change_pct=Decimal(str(r.change_pct)) if r.change_pct is not None else None,
                rs_rating=r.rs_rating,
            )
            for r in (await self._session.execute(stmt)).all()
        ]
        hits.sort(key=lambda h: (-(h.rs_rating or -1), h.symbol))
        return asof, hits

    async def member_ids(self, code: str) -> set[UUID]:
        rows = (
            await self._session.execute(
                select(IndexMemberModel.symbol_id).where(IndexMemberModel.code == code.upper())
            )
        ).scalars().all()
        return set(rows)

    async def listed_universes(self) -> list[tuple[str, str, int]]:
        rows = (
            await self._session.execute(
                select(MarketIndexModel.code, MarketIndexModel.name, func.count(IndexMemberModel.symbol_id))
                .join(IndexMemberModel, IndexMemberModel.code == MarketIndexModel.code)
                .group_by(MarketIndexModel.code, MarketIndexModel.name)
                .order_by(MarketIndexModel.name)
            )
        ).all()
        return [(c, n, int(k)) for c, n, k in rows]

    async def _upsert_indices(self, rows: list) -> None:
        seen: dict[str, tuple[str, str]] = {}
        for r in rows:
            seen[r.code] = (r.name, r.kind)
        if not seen:
            return
        payload = [{"code": c, "name": n, "kind": k} for c, (n, k) in seen.items()]
        stmt = insert(MarketIndexModel).values(payload)
        stmt = stmt.on_conflict_do_update(
            index_elements=[MarketIndexModel.code],
            set_={"name": stmt.excluded.name, "kind": stmt.excluded.kind},
        )
        await self._session.execute(stmt)
        await self._session.flush()

    async def _upsert_prices(self, rows: list) -> int:
        if not rows:
            return 0
        payload = [
            {
                "id": uuid4(),
                "code": r.code,
                "trading_date": r.trading_date,
                "open": r.open,
                "high": r.high,
                "low": r.low,
                "close": r.close,
                "change_pct": r.change_pct,
                "volume": r.volume,
                "turnover_cr": r.turnover_cr,
                "pe": r.pe,
                "pb": r.pb,
            }
            for r in rows
        ]
        n = 0
        for i in range(0, len(payload), 400):
            chunk = payload[i : i + 400]
            stmt = insert(IndexPriceModel).values(chunk)
            stmt = stmt.on_conflict_do_update(
                constraint="uq_index_prices_date_code",
                set_={
                    "open": stmt.excluded.open,
                    "high": stmt.excluded.high,
                    "low": stmt.excluded.low,
                    "close": stmt.excluded.close,
                    "change_pct": stmt.excluded.change_pct,
                    "volume": stmt.excluded.volume,
                    "turnover_cr": stmt.excluded.turnover_cr,
                    "pe": stmt.excluded.pe,
                    "pb": stmt.excluded.pb,
                },
            )
            await self._session.execute(stmt)
            n += len(chunk)
        await self._session.flush()
        return n

    async def _refresh_members(self, asof: date) -> tuple[int, int]:
        raw = await self._symbols.get_active_symbol_id_map()
        id_map = {k.upper(): v for k, v in raw.items()}
        total = unmatched = 0
        for code in MEMBER_FILES:
            rows = self._client.fetch_members(code)
            if not rows:
                continue
            exists = (
                await self._session.execute(select(MarketIndexModel.code).where(MarketIndexModel.code == code))
            ).scalar_one_or_none()
            if exists is None:
                continue
            ids: list[UUID] = []
            for row in rows:
                sid = id_map.get(row.symbol)
                if sid is None:
                    unmatched += 1
                    continue
                ids.append(sid)
            await self._session.execute(delete(IndexMemberModel).where(IndexMemberModel.code == code))
            if ids:
                await self._session.execute(
                    insert(IndexMemberModel).values(
                        [{"id": uuid4(), "code": code, "symbol_id": sid, "asof": asof} for sid in ids]
                    )
                )
            total += len(ids)
        await self._session.flush()
        return total, unmatched

    async def _session_back(self, asof: date, n: int) -> date | None:
        days = (
            await self._session.execute(
                select(IndexPriceModel.trading_date)
                .where(IndexPriceModel.trading_date <= asof)
                .distinct()
                .order_by(IndexPriceModel.trading_date.desc())
                .limit(n + 1)
            )
        ).scalars().all()
        return days[n] if len(days) > n else None

    async def _close_map(self, day: date) -> dict[str, Decimal]:
        rows = (
            await self._session.execute(
                select(IndexPriceModel.code, IndexPriceModel.close).where(IndexPriceModel.trading_date == day)
            )
        ).all()
        return {c: Decimal(str(px)) for c, px in rows}


def default_index_window(*, calendar_days: int = 21) -> tuple[date, date]:
    to_date = date.today()
    return to_date - timedelta(days=calendar_days), to_date
