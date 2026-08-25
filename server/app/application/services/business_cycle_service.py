"""Business-cycle sector read: static phase affinities (business_cycle.py)
cross-referenced against our own real, live Sector Rotation data.

Deliberately does NOT claim to know which phase the Indian economy is
actually in -- that would need real macro data (GDP, PMI, yield curve) this
app doesn't ingest, and inventing a phase determination from nothing would
violate the "authentic source only" rule. Instead this tallies which phase
label(s) are most represented among the sectors *currently* in the Leading /
Improving quadrants of our real Sector Rotation (RRG) data, and reports that
as a "market-implied" read -- an inference from real data, clearly labelled
as such, not a macro call.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.sector_rotation_service import SectorRotationService
from app.infrastructure.nse.business_cycle import PHASES, get_business_cycle_map
from app.infrastructure.persistence.models import FiiDailyModel

FII_FLOW_WINDOW = 10  # trailing sessions of NSE cash-tape FII/DII net, whatever's on file


@dataclass(frozen=True, slots=True)
class SectorCycleTag:
    sector: str
    quadrant: str | None
    phases: list[str]
    gics_analogue: str | None


@dataclass(frozen=True, slots=True)
class BusinessCycleRead:
    asof: date | None
    benchmark: str
    dominant_phase: str | None
    phase_tally: dict[str, int]
    leading_count: int
    unclassified_leading: list[str]
    sectors: list[SectorCycleTag]
    # Real NSE cash-tape flow, trailing FII_FLOW_WINDOW sessions -- context only,
    # deliberately NOT folded into dominant_phase. A sector can sit in the
    # Leading/Improving RRG quadrant on thin volume with zero institutional
    # participation behind it; this is the one honest way to tell the two
    # apart without inventing a combined "flow-adjusted phase" score.
    fii_net_cr: Decimal | None = None
    dii_net_cr: Decimal | None = None
    flow_days: int = 0
    flow_asof: date | None = None


class BusinessCycleService:
    def __init__(self, rotation_service: SectorRotationService, session: AsyncSession) -> None:
        self._rotation = rotation_service
        self._session = session

    async def _fii_context(self) -> tuple[Decimal | None, Decimal | None, int, date | None]:
        rows = (
            await self._session.execute(
                select(FiiDailyModel.trade_date, FiiDailyModel.fii_net_cr, FiiDailyModel.dii_net_cr)
                .order_by(FiiDailyModel.trade_date.desc())
                .limit(FII_FLOW_WINDOW)
            )
        ).all()
        if not rows:
            return None, None, 0, None
        fii_net = sum((Decimal(str(r.fii_net_cr)) for r in rows if r.fii_net_cr is not None), Decimal(0))
        dii_net = sum((Decimal(str(r.dii_net_cr)) for r in rows if r.dii_net_cr is not None), Decimal(0))
        return fii_net, dii_net, len(rows), rows[0].trade_date

    async def read(self, *, benchmark: str = "NIFTY500") -> BusinessCycleRead:
        cycle_map = get_business_cycle_map()
        rotation = await self._rotation.rotation(benchmark=benchmark)
        fii_net, dii_net, flow_days, flow_asof = await self._fii_context()

        tags = [
            SectorCycleTag(
                sector=r.sector,
                quadrant=r.quadrant,
                phases=cycle_map.phases_for(r.sector),
                gics_analogue=(cycle_map.get(r.sector).gics_analogue if cycle_map.get(r.sector) else None),
            )
            for r in rotation.sectors
        ]

        leading = [t for t in tags if t.quadrant in ("leading", "improving")]
        tally: Counter[str] = Counter()
        unclassified: list[str] = []
        for t in leading:
            if not t.phases:
                unclassified.append(t.sector)
                continue
            for p in t.phases:
                tally[p] += 1

        dominant = None
        if tally:
            top = tally.most_common()
            top_count = top[0][1]
            leaders = [p for p, c in top if c == top_count]
            # Only call it "dominant" if one phase clearly leads -- a tie
            # across phases isn't a read, it's noise.
            dominant = leaders[0] if len(leaders) == 1 else None

        return BusinessCycleRead(
            asof=rotation.asof,
            benchmark=rotation.benchmark,
            dominant_phase=dominant,
            phase_tally={p: tally.get(p, 0) for p in PHASES},
            leading_count=len(leading),
            unclassified_leading=unclassified,
            sectors=tags,
            fii_net_cr=fii_net,
            dii_net_cr=dii_net,
            flow_days=flow_days,
            flow_asof=flow_asof,
        )
