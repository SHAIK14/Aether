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

from app.application.services.sector_rotation_service import SectorRotationService
from app.infrastructure.nse.business_cycle import PHASES, get_business_cycle_map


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


class BusinessCycleService:
    def __init__(self, rotation_service: SectorRotationService) -> None:
        self._rotation = rotation_service

    async def read(self, *, benchmark: str = "NIFTY500") -> BusinessCycleRead:
        cycle_map = get_business_cycle_map()
        rotation = await self._rotation.rotation(benchmark=benchmark)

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
        )
