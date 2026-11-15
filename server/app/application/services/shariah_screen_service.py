"""Compute and store one Shariah verdict per stock (`shariah_screen`).

Inputs: latest annual statement with total assets (fundamentals_period),
current market cap and industry (symbol_meta), and the business-screen table
(config/shariah_business_screen.csv). Rules live in shariah.py.
"""

from __future__ import annotations

import csv
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from sqlalchemy import delete, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.shariah import (
    Inputs,
    Rule,
    aaoifi_rules,
    business_screen,
    tasis_rules,
    verdict,
)
from app.infrastructure.persistence.models import ShariahScreenModel


def _config_path() -> Path:
    override = os.environ.get("AETHER_CONFIG_DIR")
    if override:
        return Path(override) / "shariah_business_screen.csv"
    return Path(__file__).resolve().parents[4] / "config" / "shariah_business_screen.csv"


@lru_cache(maxsize=1)
def business_table() -> dict[tuple[str, str], tuple[str, str]]:
    with _config_path().open(newline="", encoding="utf-8") as fh:
        return {
            (r["level"].strip(), r["name"].strip().lower()): (r["status"].strip(), r["reason"].strip())
            for r in csv.DictReader(fh)
        }


# Latest annual period that has a balance sheet, per active stock.
_SQL = text(
    """
    SELECT s.id, s.symbol, m.sector, m.industry, m.market_cap_cr,
           f.period_end, f.total_debt_cr, f.total_assets_cr, f.cash_cr, f.sales_cr,
           f.receivables_cr, f.interest_income_cr, f.st_investments_cr
    FROM symbols s
    LEFT JOIN symbol_meta m ON m.symbol_id = s.id
    LEFT JOIN LATERAL (
        SELECT * FROM fundamentals_period p
        WHERE p.symbol_id = s.id AND p.period_type = 'Y' AND p.total_assets_cr IS NOT NULL
        ORDER BY p.period_end DESC, (p.source = 'yahoo') DESC
        LIMIT 1
    ) f ON TRUE
    WHERE s.is_active
    """
)


def _f(v) -> float | None:
    return float(v) if v is not None else None


def _value(rules: list[Rule], key: str) -> float | None:
    v = next(r.value for r in rules if r.key == key)
    # Clamp so an extreme ratio can't overflow NUMERIC(10,2).
    return round(max(-99_999_999.0, min(99_999_999.0, v)), 2) if v is not None else None


def describe(row: ShariahScreenModel | None) -> dict | None:
    """Stored verdict -> per-rule pass/fail for the stock page."""
    if row is None:
        return None

    def rule(standard: str, key: str, label: str, value, limit: float, inclusive: bool) -> dict:
        r = Rule(key, label, float(value) if value is not None else None, limit, inclusive)
        return {
            "standard": standard,
            "key": key,
            "label": label,
            "value": r.value,
            "limit": limit,
            "inclusive": inclusive,
            "passed": r.passed,
        }

    from app.application.services import shariah as s

    return {
        "period_end": row.period_end,
        "business_status": row.business_status,
        "business_reason": row.business_reason,
        "tasis_status": row.tasis_status,
        "aaoifi_status": row.aaoifi_status,
        "rules": [
            rule("tasis", "tasis_debt", "Interest-based debt ÷ total assets", row.debt_to_assets_pct, s.TASIS_DEBT_MAX, True),
            rule("tasis", "tasis_interest", "Interest income + 7.5% of interest-based investments ÷ total income", row.tasis_interest_pct, s.TASIS_INTEREST_MAX, True),
            rule("tasis", "tasis_liquid", "Receivables + cash ÷ total assets", row.liquid_to_assets_pct, s.TASIS_LIQUID_MAX, True),
            rule("aaoifi", "aaoifi_debt", "Interest-bearing debt ÷ market cap", row.debt_to_mcap_pct, s.AAOIFI_DEBT_MAX, False),
            rule("aaoifi", "aaoifi_cash", "Cash + interest-bearing securities ÷ market cap", row.cash_inv_to_mcap_pct, s.AAOIFI_CASH_MAX, False),
            rule("aaoifi", "aaoifi_income", "Interest income ÷ total income", row.interest_income_pct, s.AAOIFI_INCOME_MAX, False),
        ],
    }


@dataclass(frozen=True, slots=True)
class ShariahScreenResult:
    total: int
    tasis_compliant: int
    aaoifi_compliant: int


class ShariahScreenService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def rebuild(self) -> ShariahScreenResult:
        table = business_table()
        rows = (await self._session.execute(_SQL)).all()
        payload: list[dict] = []
        for r in rows:
            b_status, b_reason = business_screen(r.symbol, r.sector, r.industry, table)
            inputs = Inputs(
                total_debt=_f(r.total_debt_cr),
                total_assets=_f(r.total_assets_cr),
                cash=_f(r.cash_cr),
                receivables=_f(r.receivables_cr),
                interest_income=_f(r.interest_income_cr),
                st_investments=_f(r.st_investments_cr),
                sales=_f(r.sales_cr),
                market_cap=_f(r.market_cap_cr),
            )
            tasis = tasis_rules(inputs)
            aaoifi = aaoifi_rules(inputs)
            payload.append(
                {
                    "symbol_id": r.id,
                    "period_end": r.period_end,
                    "business_status": b_status,
                    "business_reason": b_reason,
                    "tasis_status": verdict(b_status, tasis),
                    "aaoifi_status": verdict(b_status, aaoifi),
                    "debt_to_assets_pct": _value(tasis, "tasis_debt"),
                    "tasis_interest_pct": _value(tasis, "tasis_interest"),
                    "liquid_to_assets_pct": _value(tasis, "tasis_liquid"),
                    "debt_to_mcap_pct": _value(aaoifi, "aaoifi_debt"),
                    "cash_inv_to_mcap_pct": _value(aaoifi, "aaoifi_cash"),
                    "interest_income_pct": _value(aaoifi, "aaoifi_income"),
                }
            )
        ids = [p["symbol_id"] for p in payload]
        if ids:
            await self._session.execute(
                delete(ShariahScreenModel).where(ShariahScreenModel.symbol_id.not_in(ids))
            )
        for i in range(0, len(payload), 1000):
            stmt = insert(ShariahScreenModel).values(payload[i : i + 1000])
            cols = [c for c in payload[0] if c != "symbol_id"]
            stmt = stmt.on_conflict_do_update(
                index_elements=["symbol_id"],
                set_={**{c: getattr(stmt.excluded, c) for c in cols}, "computed_at": text("now()")},
            )
            await self._session.execute(stmt)
        await self._session.commit()
        return ShariahScreenResult(
            total=len(payload),
            tasis_compliant=sum(p["tasis_status"] == "compliant" for p in payload),
            aaoifi_compliant=sum(p["aaoifi_status"] == "compliant" for p in payload),
        )
