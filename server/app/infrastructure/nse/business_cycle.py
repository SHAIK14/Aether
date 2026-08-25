"""Business-cycle sector affinities — static reference framework, not live data.

Adapts the widely-published Fidelity "Business Cycle Approach to Sector
Investing" methodology (GICS sectors x Early/Mid/Late/Recession phase) to
NSE's ~22-sector taxonomy via a disclosed, one-to-one-or-more GICS analogue
mapping (`config/business_cycle_map.csv`). Two NSE sectors ("Diversified",
"Services") have no clean single GICS analogue and are left unclassified
rather than forced into a phase that isn't really theirs.

This module answers "which phase does sector X typically lead in" (a fixed,
disclosed classification) -- it does NOT claim to know which phase the Indian
economy is in right now. That would require real macro data (GDP, PMI, yield
curve, etc.) this app doesn't ingest. See business_cycle_service.py for how
the *current* market-implied read is derived instead, from our own real
Sector Rotation data rather than an invented macro model.
"""

from __future__ import annotations

import csv
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

PHASES = ["Early", "Mid", "Late", "Recession"]


def _default_csv_path() -> Path:
    override = os.environ.get("AETHER_CONFIG_DIR")
    if override:
        return Path(override) / "business_cycle_map.csv"
    # Local dev only: server/app/infrastructure/nse/business_cycle.py -> repo root.
    # See taxonomy.py's _default_csv_path for why Docker needs AETHER_CONFIG_DIR.
    return Path(__file__).resolve().parents[4] / "config" / "business_cycle_map.csv"


@dataclass(frozen=True, slots=True)
class SectorCycleRow:
    nse_sector: str
    gics_analogue: str | None
    phases: list[str]
    notes: str


class BusinessCycleMap:
    def __init__(self, rows: list[SectorCycleRow]) -> None:
        self._by_sector = {r.nse_sector: r for r in rows}

    def get(self, nse_sector: str) -> SectorCycleRow | None:
        return self._by_sector.get(nse_sector)

    def phases_for(self, nse_sector: str) -> list[str]:
        row = self._by_sector.get(nse_sector)
        return row.phases if row else []

    def all_rows(self) -> list[SectorCycleRow]:
        return list(self._by_sector.values())


def _load(path: Path) -> BusinessCycleMap:
    rows: list[SectorCycleRow] = []
    with path.open(newline="", encoding="utf-8") as f:
        for raw in csv.DictReader(f):
            phases_raw = (raw.get("phases") or "").strip()
            phases = [p for p in phases_raw.split(";") if p] if phases_raw else []
            rows.append(
                SectorCycleRow(
                    nse_sector=raw["nse_sector"].strip(),
                    gics_analogue=(raw.get("gics_analogue") or "").strip() or None,
                    phases=phases,
                    notes=(raw.get("notes") or "").strip(),
                )
            )
    return BusinessCycleMap(rows)


@lru_cache(maxsize=1)
def get_business_cycle_map() -> BusinessCycleMap:
    return _load(_default_csv_path())
