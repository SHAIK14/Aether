"""Rotation Groups: median 1D/1W/1M/3M/6M/YTD return + volume profile per
Screener industry -- built on the exact same per-stock computation the
Scanner uses (ScannerService.universe_rows), not a separate aggregator.
See the architecture note on 2026-08-20: this codebase already had two
independent "roll stocks up to industry" implementations (sector_overview_
service.py, the older Industry Day repository path); a third one here would
mean three pages that can silently disagree on the same industry's return
if anyone ever touches the math in only one place.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.scanner_service import ScannerService, _d, _ret
from app.application.services.sector_overview_service import (
    LOOKBACK_DAYS_MEMBERS,
    _conviction_score,
)
from app.infrastructure.nse.taxonomy import NseTaxonomy, get_nse_taxonomy
from app.infrastructure.persistence.models import DailyMetricsModel, DailyPriceModel

WINDOW_ROW_KEY = {
    "1d": "chg",
    "1w": "chg_w",
    "1m": "chg_m",
    "3m": "chg_3",
    "6m": "chg_6",
    "ytd": "chg_ytd",
}
WINDOW_FIELD = {
    "1d": "chg_1d_pct",
    "1w": "chg_1w_pct",
    "1m": "chg_1m_pct",
    "3m": "chg_3m_pct",
    "6m": "chg_6m_pct",
    "ytd": "chg_ytd_pct",
}
WINDOWS = tuple(WINDOW_ROW_KEY)


@dataclass(slots=True)
class GroupLeader:
    symbol: str
    name: str
    change_pct: Decimal | None
    close: Decimal | None
    volume: int | None
    rs_rating: int | None


@dataclass(slots=True)
class GroupRotationRow:
    rank: int
    industry: str
    sector: str | None
    member_count: int
    chg_1d_pct: Decimal | None
    chg_1w_pct: Decimal | None
    chg_1m_pct: Decimal | None
    chg_3m_pct: Decimal | None
    chg_6m_pct: Decimal | None
    chg_ytd_pct: Decimal | None
    median_volume: int | None
    median_avg_volume_20d: int | None
    median_rvol: Decimal | None
    turnover_cr: Decimal | None
    avg_turnover_20d_cr: Decimal | None
    conviction_score_5d: float | None
    conviction_score_22d: float | None
    leaders: list[GroupLeader] = field(default_factory=list)


@dataclass(slots=True)
class GroupRotationResult:
    asof: date | None
    sort_window: str
    group_count: int
    rows: list[GroupRotationRow] = field(default_factory=list)


def _median(values: list) -> Decimal | None:
    vs = sorted(v for v in values if v is not None)
    if not vs:
        return None
    n = len(vs)
    mid = n // 2
    if n % 2:
        return Decimal(vs[mid])
    return (Decimal(vs[mid - 1]) + Decimal(vs[mid])) / 2


def _int_median(values: list) -> int | None:
    m = _median(values)
    return int(m) if m is not None else None


def _group_nse_sector(rows: list[dict], tax: NseTaxonomy) -> str | None:
    """Resolve a Rotation Groups row's true NSE Sector (~22).

    `industry` here (the group key, e.g. "Sugar") is symbol_meta.industry --
    Screener's fine ~183-level "Basic Industry". The taxonomy CSV only maps
    the *coarse* ~58-level field (confusingly stored in symbol_meta.sector,
    e.g. "Agricultural Food & other Products") up to the real NSE Sector.
    So the lookup has to go through each stock's own coarse `sector` value,
    not the fine group key -- feeding the fine value in (an earlier bug here)
    silently returned None for ~93% of groups. Members of one fine industry
    should all share the same coarse value; take the most common in case of
    stray data.
    """
    coarse = Counter(r["sector"] for r in rows if r.get("sector"))
    if not coarse:
        return None
    return tax.sector_for_industry(coarse.most_common(1)[0][0])


class GroupRotationService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _ytd_start_day(self, asof: date) -> date | None:
        return (
            await self._session.execute(
                select(func.min(DailyPriceModel.trading_date))
                .where(DailyPriceModel.trading_date >= date(asof.year, 1, 1))
                .where(DailyPriceModel.trading_date <= asof)
            )
        ).scalar_one_or_none()

    async def _member_price_history(
        self, symbol_ids: set[UUID], asof: date
    ) -> dict[UUID, list[tuple[date, float, int]]]:
        """{symbol_id: [(date, adj_close, volume), ...]} trailing LOOKBACK_DAYS_MEMBERS --
        same shape sector_overview_service.py builds, needed to reuse its
        _conviction_score() formula verbatim for the 5D/22D score columns."""
        if not symbol_ids:
            return {}
        start = asof - timedelta(days=LOOKBACK_DAYS_MEMBERS)
        rows = (
            await self._session.execute(
                select(
                    DailyPriceModel.symbol_id,
                    DailyPriceModel.trading_date,
                    DailyPriceModel.close,
                    DailyPriceModel.adj_factor,
                    DailyPriceModel.volume,
                )
                .where(DailyPriceModel.symbol_id.in_(symbol_ids))
                .where(DailyPriceModel.trading_date >= start)
                .where(DailyPriceModel.trading_date <= asof)
            )
        ).all()
        out: dict[UUID, list[tuple[date, float, int]]] = {}
        for sid, d, close, adj, vol in rows:
            out.setdefault(sid, []).append((d, float(close) * float(adj or 1), int(vol or 0)))
        for sid in out:
            out[sid].sort(key=lambda t: t[0])
        return out

    async def rotation(
        self,
        *,
        sort_window: str = "6m",
        min_stocks: int = 5,
        min_market_cap_cr: float = 0.0,
        min_avg_volume: int = 0,
        min_rvol: float = 0.0,
        sector: str | None = None,
        leaders_n: int = 8,
        limit: int = 80,
    ) -> GroupRotationResult:
        if sort_window not in WINDOWS:
            sort_window = "6m"
        scanner = ScannerService(self._session)

        asof = (
            await self._session.execute(select(func.max(DailyMetricsModel.asof_date)))
        ).scalar_one_or_none()
        if asof is None:
            return GroupRotationResult(asof=None, sort_window=sort_window, group_count=0, rows=[])

        base, _windows = await scanner.universe_rows(asof)
        ytd_day = await self._ytd_start_day(asof)
        close_ytd = await scanner.close_map(ytd_day)

        tax = get_nse_taxonomy()
        min_mcap_d = Decimal(str(min_market_cap_cr)) if min_market_cap_cr else None
        groups: dict[str, list[tuple[UUID, dict]]] = {}
        for sid, row in base:
            industry = row.get("industry")
            if not industry:
                continue
            if min_mcap_d is not None and (row.get("mcap") is None or row["mcap"] < min_mcap_d):
                continue
            row = {**row, "chg_ytd": _ret(row.get("close"), close_ytd.get(sid))}
            groups.setdefault(industry, []).append((sid, row))

        price_hist = await self._member_price_history({sid for entries in groups.values() for sid, _r in entries}, asof)

        min_rvol_d = Decimal(str(min_rvol)) if min_rvol else None
        sort_key = WINDOW_ROW_KEY[sort_window]
        out: list[GroupRotationRow] = []
        for industry, entries in groups.items():
            rows = [r for _sid, r in entries]
            if len(rows) < min_stocks:
                continue
            nse_sector = _group_nse_sector(rows, tax)
            if sector and nse_sector != sector:
                continue

            med_avg_vol20 = _int_median([r.get("avg_vol20") for r in rows])
            med_rvol = _median([r.get("rvol") for r in rows])
            if min_avg_volume and (med_avg_vol20 is None or med_avg_vol20 < min_avg_volume):
                continue
            if min_rvol_d is not None and (med_rvol is None or med_rvol < min_rvol_d):
                continue

            member_series = {sid: price_hist.get(sid, []) for sid, _r in entries}
            score_5d = _conviction_score(member_series, 5)
            score_22d = _conviction_score(member_series, 22)

            # IndustryStockSchema.change_pct is required, non-nullable -- a
            # "leader" with no value for the sort window isn't a leader,
            # it's missing data, so it's excluded rather than coerced to 0
            # (which would misrepresent it as flat/unchanged).
            ranked = [r for r in rows if r.get(sort_key) is not None]
            leaders_sorted = sorted(ranked, key=lambda r: -r[sort_key])[:leaders_n]

            out.append(
                GroupRotationRow(
                    rank=0,
                    industry=industry,
                    sector=nse_sector,
                    member_count=len(rows),
                    chg_1d_pct=_median([r.get("chg") for r in rows]),
                    chg_1w_pct=_median([r.get("chg_w") for r in rows]),
                    chg_1m_pct=_median([r.get("chg_m") for r in rows]),
                    chg_3m_pct=_median([r.get("chg_3") for r in rows]),
                    chg_6m_pct=_median([r.get("chg_6") for r in rows]),
                    chg_ytd_pct=_median([r.get("chg_ytd") for r in rows]),
                    median_volume=_int_median([r.get("vol") for r in rows]),
                    median_avg_volume_20d=med_avg_vol20,
                    median_rvol=med_rvol,
                    turnover_cr=_median([r.get("tv") for r in rows]),
                    avg_turnover_20d_cr=_median([r.get("tv20") for r in rows]),
                    conviction_score_5d=score_5d,
                    conviction_score_22d=score_22d,
                    leaders=[
                        GroupLeader(
                            symbol=r["symbol"],
                            name=r["name"],
                            change_pct=r.get(sort_key),
                            close=r.get("close"),
                            volume=r.get("vol"),
                            rs_rating=r.get("rs"),
                        )
                        for r in leaders_sorted
                    ],
                )
            )

        field_name = WINDOW_FIELD[sort_window]
        out.sort(key=lambda r: (getattr(r, field_name) is None, -(getattr(r, field_name) or Decimal(0))))
        out = out[:limit]
        for i, r in enumerate(out, start=1):
            r.rank = i

        return GroupRotationResult(asof=asof, sort_window=sort_window, group_count=len(out), rows=out)
