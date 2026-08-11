from dataclasses import dataclass
from uuid import UUID

from pathlib import Path

from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolMetaRepository, SymbolRepository, SyncRunRepository
from app.infrastructure.screener.export_parser import SectorMapEntry, write_sector_map_csv


@dataclass(frozen=True, slots=True)
class SectorMapImportResult:
    parsed: int
    matched: int
    skipped_unknown_symbol: int
    csv_written: bool


class SectorMapService:
    """Load Screener sector/industry classification into symbol_meta."""

    def __init__(
        self,
        symbols: SymbolRepository,
        meta: SymbolMetaRepository,
        sync_runs: SyncRunRepository,
    ) -> None:
        self._symbols = symbols
        self._meta = meta
        self._sync_runs = sync_runs

    async def import_entries(
        self,
        entries: list[SectorMapEntry],
        *,
        csv_path: Path | None = None,
    ) -> SectorMapImportResult:
        run = await self._sync_runs.create(SyncJobType.SECTOR_MAP.value)
        try:
            if csv_path is not None:
                write_sector_map_csv(entries, csv_path)

            symbol_ids = await self._symbols.get_active_symbol_id_map()
            rows, skipped = _build_meta_rows(entries, symbol_ids)
            if rows:
                await self._meta.upsert_batch(rows)
            await self._meta.delete_by_source("seed")

            await self._sync_runs.complete_success(run.id, len(rows))
            return SectorMapImportResult(
                parsed=len(entries),
                matched=len(rows),
                skipped_unknown_symbol=skipped,
                csv_written=csv_path is not None,
            )
        except Exception as exc:
            await self._sync_runs.complete_failed(run.id, str(exc))
            raise


def _build_meta_rows(
    entries: list[SectorMapEntry],
    symbol_ids: dict[str, UUID],
) -> tuple[list[dict], int]:
    rows: list[dict] = []
    skipped = 0
    for entry in entries:
        symbol_id = symbol_ids.get(entry.symbol)
        if symbol_id is None:
            skipped += 1
            continue
        rows.append(
            {
                "symbol_id": symbol_id,
                "sector": entry.sector,
                "industry": entry.industry,
                "source": entry.source,
            }
        )
    return rows, skipped
