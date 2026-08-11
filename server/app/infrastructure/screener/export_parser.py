"""Parse Screener.in sector/industry Chrome extension exports."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from app.infrastructure.screener.xlsx_reader import read_xlsx_sheet

SOURCE = "screener"


@dataclass(frozen=True, slots=True)
class SectorMapEntry:
    symbol: str
    sector: str | None
    industry: str | None
    source: str = SOURCE


def parse_screener_sector_map(sectors_path: Path, industries_path: Path) -> list[SectorMapEntry]:
    """Merge Screener sector + industry exports into one row per NSE ticker."""
    sector_by_symbol = _parse_grouped_export(
        sectors_path,
        label_column="Sectors (Screener.in)",
        scrips_column="NSE Scrips",
    )
    industry_by_symbol = _parse_grouped_export(
        industries_path,
        label_column="Industries (Screener.in)",
        scrips_column="NSE Scrips",
    )

    symbols = sorted(set(sector_by_symbol) | set(industry_by_symbol))
    entries: list[SectorMapEntry] = []
    for symbol in symbols:
        entries.append(
            SectorMapEntry(
                symbol=symbol,
                sector=sector_by_symbol.get(symbol),
                industry=industry_by_symbol.get(symbol),
            )
        )
    return entries


def write_sector_map_csv(entries: list[SectorMapEntry], path: Path) -> None:
    """Write canonical CSV consumed by refresh job and version control."""
    path.parent.mkdir(parents=True, exist_ok=True)
    updated_at = datetime.now(UTC).strftime("%Y-%m-%d")
    lines = ["symbol,sector,industry,source,updated_at"]
    for entry in entries:
        sector = _csv_escape(entry.sector or "")
        industry = _csv_escape(entry.industry or "")
        lines.append(f"{entry.symbol},{sector},{industry},{entry.source},{updated_at}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _parse_grouped_export(path: Path, *, label_column: str, scrips_column: str) -> dict[str, str]:
    rows = read_xlsx_sheet(path)
    if not rows:
        raise ValueError(f"No rows in {path}")

    header = [cell.strip() for cell in rows[0]]
    try:
        label_idx = header.index(label_column)
        scrips_idx = header.index(scrips_column)
    except ValueError as exc:
        raise ValueError(f"Unexpected columns in {path.name}: {header}") from exc

    mapping: dict[str, str] = {}
    for row in rows[1:]:
        if label_idx >= len(row):
            continue
        label = row[label_idx].strip()
        if not label:
            continue
        scrips = row[scrips_idx] if scrips_idx < len(row) else ""
        for symbol in _split_nse_symbols(scrips):
            mapping[symbol] = label
    return mapping


def _split_nse_symbols(raw: str) -> list[str]:
    symbols: list[str] = []
    for part in raw.split(","):
        token = part.strip()
        if not token or token.upper() == "N/A":
            continue
        symbols.append(normalize_nse_symbol(token))
    return symbols


def normalize_nse_symbol(raw: str) -> str:
    """Normalize to NSE ticker form used in EQUITY_L / symbols table."""
    symbol = raw.strip().upper()
    if symbol.startswith("NSE:"):
        symbol = symbol[4:]
    # Extension custom-index cells use underscores; NSE Scrips uses hyphens.
    return symbol.replace("_", "-")


def _csv_escape(value: str) -> str:
    if any(ch in value for ch in [",", '"', "\n"]):
        return '"' + value.replace('"', '""') + '"'
    return value
