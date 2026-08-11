"""% of names above their own EMA/SMA — market health, not session A/D."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    IndexMemberModel,
    SymbolMetaModel,
)

UNIVERSES = ("nifty500", "all")
INDEX_CODE = {"nifty500": "NIFTY500"}


@dataclass(slots=True)
class MaLine:
    id: str
    label: str
    above: int
    total: int
    pct: Decimal | None


@dataclass(slots=True)
class SectorMa:
    sector: str
    names: int
    sma200_pct: Decimal | None
    sma50_pct: Decimal | None


@dataclass(slots=True)
class MaBreadth:
    asof: date | None
    universe: str
    universe_n: int
    read: str
    formula: str
    lines: list[MaLine]
    sectors: list[SectorMa]


def _zone(pct: Decimal | None) -> str:
    if pct is None:
        return "—"
    if pct >= 70:
        return "Broad"
    if pct >= 50:
        return "Constructive"
    if pct >= 30:
        return "Mixed"
    return "Washout"


def _pct(above: int, total: int) -> Decimal | None:
    if total <= 0:
        return None
    return (Decimal(above) / Decimal(total) * 100).quantize(Decimal("0.1"))


class MaBreadthService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def snapshot(self, universe: str = "nifty500") -> MaBreadth:
        uni = universe if universe in UNIVERSES else "nifty500"
        asof = (
            await self._session.execute(select(func.max(DailyMetricsModel.asof_date)))
        ).scalar_one_or_none()
        empty = MaBreadth(
            asof=asof,
            universe=uni,
            universe_n=0,
            read="—",
            formula="close > own MA · denom = names that have that MA",
            lines=[],
            sectors=[],
        )
        if asof is None:
            return empty

        stmt = (
            select(
                DailyMetricsModel.close,
                DailyMetricsModel.ema_20,
                DailyMetricsModel.ema_50,
                DailyMetricsModel.sma_50,
                DailyMetricsModel.sma_200,
                SymbolMetaModel.sector,
            )
            .outerjoin(SymbolMetaModel, SymbolMetaModel.symbol_id == DailyMetricsModel.symbol_id)
            .where(DailyMetricsModel.asof_date == asof)
        )
        if uni != "all":
            code = INDEX_CODE[uni]
            stmt = stmt.join(
                IndexMemberModel,
                IndexMemberModel.symbol_id == DailyMetricsModel.symbol_id,
            ).where(IndexMemberModel.code == code)

        rows = (await self._session.execute(stmt)).all()
        specs = (
            ("ema20", "EMA20", "ema_20"),
            ("ema50", "EMA50", "ema_50"),
            ("sma50", "SMA50", "sma_50"),
            ("sma200", "SMA200", "sma_200"),
        )
        lines: list[MaLine] = []
        for lid, label, attr in specs:
            have = [(r.close, getattr(r, attr)) for r in rows if r.close is not None and getattr(r, attr) is not None]
            above = sum(1 for c, m in have if c > m)
            lines.append(MaLine(id=lid, label=label, above=above, total=len(have), pct=_pct(above, len(have))))

        by_sec: dict[str, list] = {}
        for r in rows:
            if not r.sector:
                continue
            by_sec.setdefault(r.sector, []).append(r)
        sectors: list[SectorMa] = []
        for name, members in by_sec.items():
            s200 = [(m.close, m.sma_200) for m in members if m.close is not None and m.sma_200 is not None]
            s50 = [(m.close, m.sma_50) for m in members if m.close is not None and m.sma_50 is not None]
            a200 = sum(1 for c, m in s200 if c > m)
            a50 = sum(1 for c, m in s50 if c > m)
            sectors.append(
                SectorMa(
                    sector=name,
                    names=len(members),
                    sma200_pct=_pct(a200, len(s200)),
                    sma50_pct=_pct(a50, len(s50)),
                )
            )
        sectors = [s for s in sectors if s.names >= 5]
        sectors.sort(key=lambda s: (-(s.sma200_pct or Decimal(-1)), -s.names))

        sma200 = next((ln.pct for ln in lines if ln.id == "sma200"), None)
        return MaBreadth(
            asof=asof,
            universe=uni,
            universe_n=len(rows),
            read=_zone(sma200),
            formula="close > own MA · denom = names that have that MA",
            lines=lines,
            sectors=sectors[:10],
        )
