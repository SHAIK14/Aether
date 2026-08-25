"""NSE Indices Industry Classification (July 2023) — rollup over Screener map.

Screener `symbol_meta.sector`  == NSE Industry (~58)
Screener `symbol_meta.industry` == NSE Basic Industry (~180+)
This file adds Macro Economic Sector + Sector (~22) parents.
"""

from __future__ import annotations

import csv
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path


def _default_csv_path() -> Path:
    override = os.environ.get("AETHER_CONFIG_DIR")
    if override:
        return Path(override) / "nse_taxonomy.csv"
    # Local dev only: server/app/infrastructure/nse/taxonomy.py → repo root.
    # Docker sets AETHER_CONFIG_DIR because its WORKDIR/app layout is one
    # directory shallower (no server/ nesting) and config/ isn't in the
    # build context at all -- see docker-compose.yml's config bind mount.
    return Path(__file__).resolve().parents[4] / "config" / "nse_taxonomy.csv"


@dataclass(frozen=True, slots=True)
class TaxonomyRow:
    mes_code: str
    macro_economic_sector: str
    sect_code: str
    sector: str
    ind_code: str
    industry: str
    basic_ind_code: str
    basic_industry: str


class NseTaxonomy:
    """In-memory lookup: Screener mid-industry → NSE sector / macro."""

    def __init__(self, rows: list[TaxonomyRow]) -> None:
        self._rows = rows
        self._industry_to_sector: dict[str, str] = {}
        self._industry_to_macro: dict[str, str] = {}
        self._sector_to_macro: dict[str, str] = {}
        self._sector_to_industries: dict[str, set[str]] = {}
        self._sector_to_basics: dict[str, list[str]] = {}
        self._sector_order: dict[str, str] = {}  # sector → sect_code for stable sort
        self._macro_order: dict[str, str] = {}

        seen_basic: dict[str, set[str]] = {}
        for row in rows:
            self._industry_to_sector[row.industry] = row.sector
            self._industry_to_macro[row.industry] = row.macro_economic_sector
            self._sector_to_macro[row.sector] = row.macro_economic_sector
            self._sector_to_industries.setdefault(row.sector, set()).add(row.industry)
            self._sector_order[row.sector] = row.sect_code
            self._macro_order[row.macro_economic_sector] = row.mes_code
            bucket = seen_basic.setdefault(row.sector, set())
            if row.basic_industry not in bucket:
                bucket.add(row.basic_industry)
                self._sector_to_basics.setdefault(row.sector, []).append(row.basic_industry)

    @classmethod
    def from_csv(cls, path: Path | None = None) -> NseTaxonomy:
        csv_path = path or _default_csv_path()
        if not csv_path.is_file():
            raise FileNotFoundError(f"NSE taxonomy CSV not found: {csv_path}")
        rows: list[TaxonomyRow] = []
        with csv_path.open(newline="", encoding="utf-8") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                rows.append(
                    TaxonomyRow(
                        mes_code=raw["mes_code"].strip(),
                        macro_economic_sector=raw["macro_economic_sector"].strip(),
                        sect_code=raw["sect_code"].strip(),
                        sector=raw["sector"].strip(),
                        ind_code=raw["ind_code"].strip(),
                        industry=raw["industry"].strip(),
                        basic_ind_code=raw["basic_ind_code"].strip(),
                        basic_industry=raw["basic_industry"].strip(),
                    )
                )
        if not rows:
            raise ValueError(f"NSE taxonomy CSV is empty: {csv_path}")
        return cls(rows)

    @property
    def nse_sector_names(self) -> list[str]:
        return sorted(self._sector_order.keys(), key=lambda s: self._sector_order[s])

    def sector_for_industry(self, industry: str) -> str | None:
        """Map Screener mid-sector (NSE Industry) → NSE Sector (~22)."""
        return self._industry_to_sector.get(industry)

    def macro_for_industry(self, industry: str) -> str | None:
        return self._industry_to_macro.get(industry)

    def mid_industries_in_sector(self, nse_sector: str) -> list[str]:
        return sorted(self._sector_to_industries.get(nse_sector, set()))

    def resolve_nse_sector(self, name: str) -> str | None:
        """Case-sensitive exact match against NSE Sector names."""
        if name in self._sector_to_industries:
            return name
        return None

    def macro_for_sector(self, nse_sector: str) -> str | None:
        return self._sector_to_macro.get(nse_sector)

    def basics_in_sector(self, nse_sector: str) -> list[str]:
        return list(self._sector_to_basics.get(nse_sector, []))

    def as_tree(self) -> list[dict]:
        """Nested macro → sector → mid-industry → basic industries for map UI."""
        macros: dict[str, dict] = {}
        for row in self._rows:
            macro = macros.setdefault(
                row.macro_economic_sector,
                {
                    "code": row.mes_code,
                    "name": row.macro_economic_sector,
                    "sectors": {},
                },
            )
            sector = macro["sectors"].setdefault(
                row.sector,
                {
                    "code": row.sect_code,
                    "name": row.sector,
                    "industries": {},
                },
            )
            industry = sector["industries"].setdefault(
                row.industry,
                {
                    "code": row.ind_code,
                    "name": row.industry,
                    "basics": [],
                },
            )
            if row.basic_industry not in industry["basics"]:
                industry["basics"].append(row.basic_industry)

        tree: list[dict] = []
        for macro_name in sorted(macros.keys(), key=lambda n: self._macro_order.get(n, n)):
            m = macros[macro_name]
            sectors_out = []
            for sector_name in sorted(
                m["sectors"].keys(), key=lambda n: self._sector_order.get(n, n)
            ):
                s = m["sectors"][sector_name]
                industries_out = [
                    {
                        "code": ind["code"],
                        "name": ind["name"],
                        "basics": list(ind["basics"]),
                    }
                    for ind in sorted(s["industries"].values(), key=lambda x: x["code"])
                ]
                sectors_out.append(
                    {
                        "code": s["code"],
                        "name": s["name"],
                        "industries": industries_out,
                        "basic_count": sum(len(i["basics"]) for i in industries_out),
                    }
                )
            tree.append(
                {
                    "code": m["code"],
                    "name": m["name"],
                    "sectors": sectors_out,
                }
            )
        return tree


@lru_cache
def get_nse_taxonomy() -> NseTaxonomy:
    return NseTaxonomy.from_csv()
