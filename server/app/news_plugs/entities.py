"""EntityResolver plug: Aether's symbols as the engine's entities.

Entity id = symbols.id as text. Filings resolve by their own identifiers (NSE symbol,
ISIN, BSE scrip code via ISIN); headlines by company name and ticker (the existing
news Matcher rules); headlines naming no company map to sectors (news_sectors)."""

from __future__ import annotations

from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.news import Matcher, core_name
from app.application.services.news_sectors import sectors_for
from news_engine.plugs import Entity

# Trailing yearly sales: the last four quarters when all four are there, else the
# latest annual figure. Exchange figures first, as the dossier does.
_SALES = text(
    """
    WITH q AS (
        SELECT DISTINCT ON (symbol_id, period_end) symbol_id, period_end, sales_cr
        FROM fundamentals_period WHERE period_type = 'Q' AND sales_cr IS NOT NULL
        ORDER BY symbol_id, period_end, CASE source WHEN 'nse' THEN 0 WHEN 'yahoo' THEN 1 ELSE 2 END
    ), r AS (
        SELECT symbol_id, sales_cr, period_end, row_number() OVER (PARTITION BY symbol_id ORDER BY period_end DESC) AS n FROM q
    ), ttm AS (
        SELECT symbol_id, sum(sales_cr) AS s, count(*) AS c, max(period_end) - min(period_end) AS span
        FROM r WHERE n <= 4 GROUP BY symbol_id
    ), y AS (
        SELECT DISTINCT ON (symbol_id) symbol_id, sales_cr FROM fundamentals_period
        WHERE period_type = 'Y' AND sales_cr > 0 ORDER BY symbol_id, period_end DESC
    )
    SELECT s.id, CASE WHEN ttm.c = 4 AND ttm.span <= 300 THEN ttm.s ELSE y.sales_cr END AS sales
    FROM symbols s LEFT JOIN ttm ON ttm.symbol_id = s.id LEFT JOIN y ON y.symbol_id = s.id
    """
)


class AetherResolver:
    def __init__(self, rows: list[Any], sales: dict[str, float]) -> None:
        self._by_id: dict[str, Entity] = {}
        self._by_symbol: dict[str, str] = {}
        self._by_isin: dict[str, str] = {}
        for r in rows:
            eid = str(r.id)
            mcap = r.nse_mcap_cr or r.market_cap_cr
            self._by_id[eid] = Entity(
                id=eid, symbol=r.symbol, name=r.name, sector=r.sector, industry=r.industry,
                mcap_cr=float(mcap) if mcap else None, sales_cr=sales.get(eid),
            )
            self._by_symbol[r.symbol.upper()] = eid
            if r.isin:
                self._by_isin[r.isin.upper()] = eid
        active = [r for r in rows if r.is_active]
        self._matcher = Matcher([(str(r.id), r.symbol, r.name) for r in active])

    @classmethod
    async def load(cls, session: AsyncSession) -> AetherResolver:
        rows = (
            await session.execute(
                text(
                    "SELECT s.id, s.symbol, s.name, s.isin, s.is_active, m.sector, m.industry, m.market_cap_cr, m.nse_mcap_cr "
                    "FROM symbols s LEFT JOIN symbol_meta m ON m.symbol_id = s.id"
                )
            )
        ).all()
        sales = {str(r.id): float(r.sales) for r in (await session.execute(_SALES)).all() if r.sales}
        return cls(rows, sales)

    # ---- the plug ----------------------------------------------------------------

    def by_hint(self, hints: dict[str, Any]) -> str | None:
        if hints.get("entity"):
            return hints["entity"]
        isin = (hints.get("isin") or "").upper()
        if isin and isin in self._by_isin:
            return self._by_isin[isin]
        sym = (hints.get("symbol") or "").upper()
        return self._by_symbol.get(sym)

    def resolve(self, title: str) -> list[tuple[str, int]]:
        found = self._matcher.match(title)
        # The first company named is the subject; others are mentions.
        return [(str(eid), 100 if i == 0 else 70) for i, eid in enumerate(found)]

    def sectors(self, title: str) -> list[str]:
        return sectors_for(title)

    def get(self, entity_id: str) -> Entity | None:
        return self._by_id.get(entity_id)

    # ---- helpers for the host ----------------------------------------------------

    def id_for_symbol(self, symbol: str) -> str | None:
        return self._by_symbol.get(symbol.upper())

    def search_phrase(self, entity_id: str) -> str | None:
        e = self._by_id.get(entity_id)
        return core_name(e.name) if e else None

    def lookup(self) -> dict[str, tuple[str | None, str | None]]:
        return {k: (e.symbol, e.sector) for k, e in self._by_id.items()}
