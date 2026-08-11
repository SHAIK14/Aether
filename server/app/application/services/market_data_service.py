from datetime import date
from decimal import Decimal

from app.domain.exceptions import NoMarketDataError
from app.domain.repositories import DailyPriceRepository, SymbolMetaRepository, SyncRunRepository
from app.domain.entities import (
    IndustryDayRow,
    IndustryGroup,
    IndustryPulseResult,
    IndustrySummary,
    MarketBreadth,
    MoverRow,
    ScreenerRow,
    SectorRow,
    SectorSummary,
    StockRow,
    StructureIndustryRow,
    StructureSectorRow,
    StructureStockRow,
    SyncRun,
)

STRUCTURE_LENS_NEAR52W = "near52w"
STRUCTURE_LENS_RS = "rs"
STRUCTURE_LENS_MA = "ma"
STRUCTURE_LENSES = {STRUCTURE_LENS_NEAR52W, STRUCTURE_LENS_RS, STRUCTURE_LENS_MA}
from app.infrastructure.nse.taxonomy import NseTaxonomy, get_nse_taxonomy
from app.infrastructure.persistence.repositories import SqlAlchemyDailyMetricsRepository

EXPLORE_VIEW_SCREENER = "screener"
EXPLORE_VIEW_NSE = "nse"


WINDOW_SESSIONS = {
    "1d": 1,
    "1w": 5,
    "1m": 21,
    "6m": 126,
}


class MarketDataService:
    """Application service — orchestrates read use-cases for market screens."""

    def __init__(
        self,
        prices: DailyPriceRepository,
        sync_runs: SyncRunRepository,
        meta: SymbolMetaRepository | None = None,
        taxonomy: NseTaxonomy | None = None,
        metrics: SqlAlchemyDailyMetricsRepository | None = None,
    ) -> None:
        self._prices = prices
        self._sync_runs = sync_runs
        self._meta = meta
        self._taxonomy = taxonomy
        self._metrics = metrics

    async def resolve_trading_date(self, requested: date | None) -> date:
        if requested:
            return requested
        latest = await self._prices.get_latest_trading_date()
        if not latest:
            raise NoMarketDataError("No market data ingested yet")
        return latest

    async def get_pulse(
        self,
        trading_date: date | None,
        limit: int,
        *,
        min_volume: int = 0,
    ) -> tuple[date, MarketBreadth, list[MoverRow], list[MoverRow]]:
        resolved = await self.resolve_trading_date(trading_date)
        breadth = await self._prices.get_market_breadth(resolved)
        gainers = await self._prices.get_movers(
            resolved, gainers=True, limit=limit, min_volume=min_volume
        )
        losers = await self._prices.get_movers(
            resolved, gainers=False, limit=limit, min_volume=min_volume
        )
        if not gainers and not losers:
            raise NoMarketDataError(f"No price data for {resolved}")
        return resolved, breadth, gainers, losers

    async def get_industry_day(
        self,
        trading_date: date | None,
        *,
        window: str = "1d",
        min_pct: float = 5.0,
        rank_by: str = "hot",
        min_stocks: int = 3,
        limit: int = 40,
        top_per_industry: int = 8,
        min_volume: int = 0,
        min_traded_value_cr: float = 0.0,
        min_market_cap_cr: float = 0.0,
        overall_limit: int = 25,
    ) -> IndustryPulseResult:
        key = window.lower().strip()
        if key not in WINDOW_SESSIONS:
            raise ValueError(f"window must be one of {sorted(WINDOW_SESSIONS)}")
        lookback = WINDOW_SESSIONS[key]
        resolved = await self.resolve_trading_date(trading_date)
        return await self._prices.get_industry_day_rankings(
            resolved,
            lookback_sessions=lookback,
            min_pct=min_pct,
            rank_by=rank_by,
            min_stocks=min_stocks,
            limit=limit,
            top_per_industry=top_per_industry,
            min_volume=min_volume,
            min_traded_value_cr=min_traded_value_cr,
            min_market_cap_cr=min_market_cap_cr,
            overall_limit=overall_limit,
        )

    async def get_group_ranks(
        self,
        trading_date: date | None = None,
        *,
        min_stocks: int = 5,
        limit: int = 80,
        leaders: int = 8,
        min_market_cap_cr: float = 0.0,
    ) -> IndustryPulseResult:
        """6-month industry leadership — rank by median member return (not Hot %)."""
        resolved = await self.resolve_trading_date(trading_date)
        return await self._prices.get_industry_day_rankings(
            resolved,
            lookback_sessions=WINDOW_SESSIONS["6m"],
            min_pct=0.0,
            rank_by="median",
            min_stocks=min_stocks,
            limit=limit,
            top_per_industry=leaders,
            min_volume=0,
            min_traded_value_cr=0.0,
            min_market_cap_cr=min_market_cap_cr,
            overall_limit=0,
        )

    async def get_industry(
        self,
        trading_date: date | None,
        threshold: float,
        min_stocks: int,
    ) -> tuple[date, list[IndustryGroup]]:
        resolved = await self.resolve_trading_date(trading_date)
        groups = await self._prices.get_industry_groups(resolved, threshold, min_stocks)
        return resolved, groups

    async def get_sectors(self, trading_date: date | None) -> tuple[date, list[SectorRow]]:
        resolved = await self.resolve_trading_date(trading_date)
        rows = await self._prices.get_sector_rows(resolved)
        return resolved, rows

    async def get_available_dates(self) -> list[date]:
        return await self._prices.get_available_dates()

    def _tax(self) -> NseTaxonomy:
        return self._taxonomy or get_nse_taxonomy()

    async def get_sector_summaries(
        self,
        trading_date: date | None = None,
        *,
        view: str = EXPLORE_VIEW_NSE,
    ) -> tuple[date | None, list[SectorSummary]]:
        """Universe sectors — does not require prices.

        view=nse      → NSE Sector (~22) rollup
        view=screener → Screener mid-industry (~58)
        """
        if self._meta is None:
            raise NoMarketDataError("Sector map repository not configured")
        mid = await self._meta.list_sector_summaries()
        if not mid:
            raise NoMarketDataError("No sector map loaded — run refresh_sectors.py")
        as_of = await self._optional_trading_date(trading_date)
        if view == EXPLORE_VIEW_SCREENER:
            return as_of, mid
        return as_of, self._rollup_to_nse_sectors(mid)

    async def get_industries_in_sector(
        self,
        trading_date: date | None,
        sector: str,
        *,
        view: str = EXPLORE_VIEW_NSE,
    ) -> tuple[date | None, list[IndustrySummary]]:
        if self._meta is None:
            raise NoMarketDataError("Sector map repository not configured")
        as_of = await self._optional_trading_date(trading_date)
        if view == EXPLORE_VIEW_SCREENER:
            return as_of, await self._meta.list_industries_in_sector(sector)

        tax = self._tax()
        nse_sector = tax.resolve_nse_sector(sector)
        if nse_sector is None:
            return as_of, []
        mid_names = tax.mid_industries_in_sector(nse_sector)
        rows = await self._meta.list_industries_in_sectors(mid_names)
        # Collapse identical basic-industry names across mid parents; tag parent as NSE sector
        merged: dict[str, IndustrySummary] = {}
        for row in rows:
            prev = merged.get(row.industry)
            if prev is None:
                merged[row.industry] = IndustrySummary(
                    industry=row.industry,
                    sector=nse_sector,
                    avg_change_pct=Decimal("0"),
                    stock_count=row.stock_count,
                    advancers=0,
                    decliners=0,
                )
            else:
                merged[row.industry] = IndustrySummary(
                    industry=row.industry,
                    sector=nse_sector,
                    avg_change_pct=Decimal("0"),
                    stock_count=prev.stock_count + row.stock_count,
                    advancers=0,
                    decliners=0,
                )
        industries = sorted(merged.values(), key=lambda i: (-i.stock_count, i.industry))
        return as_of, industries

    async def get_stocks_in_industry(
        self,
        trading_date: date | None,
        sector: str,
        industry: str,
        *,
        view: str = EXPLORE_VIEW_NSE,
    ) -> tuple[date | None, list[StockRow]]:
        if self._meta is None:
            raise NoMarketDataError("Sector map repository not configured")
        as_of = await self._optional_trading_date(trading_date)

        if view == EXPLORE_VIEW_SCREENER:
            mid_names = [sector]
        else:
            tax = self._tax()
            nse_sector = tax.resolve_nse_sector(sector)
            if nse_sector is None:
                return as_of, []
            mid_names = tax.mid_industries_in_sector(nse_sector)

        if as_of is not None:
            stocks = await self._prices.list_stocks_with_prices(industry, mid_names, as_of)
            return as_of, stocks

        if view == EXPLORE_VIEW_SCREENER:
            return as_of, await self._meta.list_stocks_in_industry(sector, industry)
        stocks = await self._meta.list_stocks_in_industry_across_sectors(industry, mid_names)
        return as_of, stocks

    async def get_near_52w_sectors(
        self,
        trading_date: date | None = None,
        *,
        threshold: float = 5.0,
        view: str = EXPLORE_VIEW_NSE,
    ) -> tuple[date, list]:
        from app.domain.entities import Near52wSectorRow

        as_of = await self._require_trading_date(trading_date)
        rows = await self._prices.near_52w_metrics(as_of)
        threshold_dec = Decimal(str(threshold))

        # Group by display sector (NSE rollup or screener mid)
        buckets: dict[str, list] = {}
        for row in rows:
            key = row.sector
            if view == EXPLORE_VIEW_NSE:
                key = self._tax().sector_for_industry(row.sector) or "Unmapped"
            buckets.setdefault(key, []).append(row)

        out: list[Near52wSectorRow] = []
        for sector, members in buckets.items():
            near = [
                m
                for m in members
                if m.pct_from_52w_high is not None and m.pct_from_52w_high >= -threshold_dec
            ]
            industries = {m.industry for m in members}
            total = len(members)
            near_pct = (
                (Decimal(len(near)) / Decimal(total) * Decimal(100)).quantize(Decimal("0.01"))
                if total
                else Decimal(0)
            )
            out.append(
                Near52wSectorRow(
                    sector=sector,
                    near_pct=near_pct,
                    near_count=len(near),
                    total=total,
                    industry_count=len(industries),
                )
            )
        out.sort(key=lambda r: (-r.near_pct, r.sector))
        return as_of, out

    async def get_near_52w_industries(
        self,
        sector: str,
        trading_date: date | None = None,
        *,
        threshold: float = 5.0,
        view: str = EXPLORE_VIEW_NSE,
    ) -> tuple[date, list]:
        from app.domain.entities import Near52wIndustryRow

        as_of = await self._require_trading_date(trading_date)
        mid_names = self._mid_names_for_sector(sector, view)
        if not mid_names:
            return as_of, []
        rows = await self._prices.near_52w_metrics(as_of, mid_sectors=mid_names)
        threshold_dec = Decimal(str(threshold))

        buckets: dict[str, list] = {}
        for row in rows:
            buckets.setdefault(row.industry, []).append(row)

        out: list[Near52wIndustryRow] = []
        for industry, members in buckets.items():
            near = [
                m
                for m in members
                if m.pct_from_52w_high is not None and m.pct_from_52w_high >= -threshold_dec
            ]
            total = len(members)
            near_pct = (
                (Decimal(len(near)) / Decimal(total) * Decimal(100)).quantize(Decimal("0.01"))
                if total
                else Decimal(0)
            )
            out.append(
                Near52wIndustryRow(
                    industry=industry,
                    sector=sector,
                    near_pct=near_pct,
                    near_count=len(near),
                    stock_count=total,
                )
            )
        out.sort(key=lambda r: (-r.near_pct, r.industry))
        return as_of, out

    async def get_near_52w_stocks(
        self,
        sector: str,
        trading_date: date | None = None,
        *,
        threshold: float = 5.0,
        view: str = EXPLORE_VIEW_NSE,
        industry: str | None = None,
        near_only: bool = True,
    ) -> tuple[date, list]:
        as_of = await self._require_trading_date(trading_date)
        mid_names = self._mid_names_for_sector(sector, view)
        if not mid_names:
            return as_of, []
        rows = await self._prices.near_52w_metrics(
            as_of, mid_sectors=mid_names, industry=industry
        )
        threshold_dec = Decimal(str(threshold))
        if near_only:
            rows = [
                r
                for r in rows
                if r.pct_from_52w_high is not None and r.pct_from_52w_high >= -threshold_dec
            ]
        rows.sort(
            key=lambda r: (
                r.pct_from_52w_high is None,
                -(r.pct_from_52w_high or Decimal("-9999")),
                r.symbol,
            )
        )
        return as_of, rows

    async def get_structure_sectors(
        self,
        trading_date: date | None = None,
        *,
        lens: str = STRUCTURE_LENS_NEAR52W,
        threshold: float = 5.0,
        rs_min: int = 70,
        ma_period: int = 200,
        view: str = EXPLORE_VIEW_NSE,
    ) -> tuple[date, list[StructureSectorRow]]:
        as_of, rows = await self._structure_rows(trading_date)
        buckets: dict[str, list[StructureStockRow]] = {}
        for row in rows:
            key = row.sector
            if view == EXPLORE_VIEW_NSE:
                key = self._tax().sector_for_industry(row.sector) or "Unmapped"
            buckets.setdefault(key, []).append(row)

        out: list[StructureSectorRow] = []
        for sector, members in buckets.items():
            hit, total, median_rs = self._lens_hits(
                members, lens=lens, threshold=threshold, rs_min=rs_min, ma_period=ma_period
            )
            industries = {m.industry for m in members}
            score = (
                (Decimal(hit) / Decimal(total) * Decimal(100)).quantize(Decimal("0.01"))
                if total
                else Decimal(0)
            )
            out.append(
                StructureSectorRow(
                    sector=sector,
                    score_pct=score,
                    hit_count=hit,
                    total=total,
                    industry_count=len(industries),
                    median_rs=median_rs,
                )
            )
        out.sort(key=lambda r: (-r.score_pct, r.sector))
        return as_of, out

    async def get_structure_industries(
        self,
        sector: str,
        trading_date: date | None = None,
        *,
        lens: str = STRUCTURE_LENS_NEAR52W,
        threshold: float = 5.0,
        rs_min: int = 70,
        ma_period: int = 200,
        view: str = EXPLORE_VIEW_NSE,
    ) -> tuple[date, list[StructureIndustryRow]]:
        mid_names = self._mid_names_for_sector(sector, view)
        if not mid_names:
            as_of = await self._require_structure_date(trading_date)
            return as_of, []
        as_of, rows = await self._structure_rows(trading_date, mid_sectors=mid_names)

        buckets: dict[str, list[StructureStockRow]] = {}
        for row in rows:
            buckets.setdefault(row.industry, []).append(row)

        out: list[StructureIndustryRow] = []
        for industry, members in buckets.items():
            hit, total, median_rs = self._lens_hits(
                members, lens=lens, threshold=threshold, rs_min=rs_min, ma_period=ma_period
            )
            score = (
                (Decimal(hit) / Decimal(total) * Decimal(100)).quantize(Decimal("0.01"))
                if total
                else Decimal(0)
            )
            out.append(
                StructureIndustryRow(
                    industry=industry,
                    sector=sector,
                    score_pct=score,
                    hit_count=hit,
                    stock_count=total,
                    median_rs=median_rs,
                )
            )
        out.sort(key=lambda r: (-r.score_pct, r.industry))
        return as_of, out

    async def get_structure_stocks(
        self,
        sector: str,
        trading_date: date | None = None,
        *,
        lens: str = STRUCTURE_LENS_NEAR52W,
        threshold: float = 5.0,
        rs_min: int = 70,
        ma_period: int = 200,
        view: str = EXPLORE_VIEW_NSE,
        industry: str | None = None,
        hits_only: bool = True,
    ) -> tuple[date, list[StructureStockRow]]:
        mid_names = self._mid_names_for_sector(sector, view)
        if not mid_names:
            as_of = await self._require_structure_date(trading_date)
            return as_of, []
        as_of, rows = await self._structure_rows(
            trading_date, mid_sectors=mid_names, industry=industry
        )
        if hits_only:
            rows = [
                r
                for r in rows
                if self._row_hits_lens(
                    r, lens=lens, threshold=threshold, rs_min=rs_min, ma_period=ma_period
                )
            ]
        # Default sort: RS desc (leaders first), then closer to 52W high
        rows.sort(
            key=lambda r: (
                r.rs_rating is None,
                -(r.rs_rating or 0),
                r.pct_from_52w_high is None,
                -(r.pct_from_52w_high or Decimal("-9999")),
                r.symbol,
            )
        )
        return as_of, rows

    def _lens_hits(
        self,
        members: list[StructureStockRow],
        *,
        lens: str,
        threshold: float,
        rs_min: int,
        ma_period: int,
    ) -> tuple[int, int, int | None]:
        total = len(members)
        hits = [
            m
            for m in members
            if self._row_hits_lens(
                m, lens=lens, threshold=threshold, rs_min=rs_min, ma_period=ma_period
            )
        ]
        rs_vals = sorted(m.rs_rating for m in members if m.rs_rating is not None)
        median_rs = None
        if rs_vals:
            mid = len(rs_vals) // 2
            median_rs = rs_vals[mid] if len(rs_vals) % 2 else (rs_vals[mid - 1] + rs_vals[mid]) // 2
        return len(hits), total, median_rs

    @staticmethod
    def _row_hits_lens(
        row: StructureStockRow,
        *,
        lens: str,
        threshold: float,
        rs_min: int,
        ma_period: int,
    ) -> bool:
        if lens == STRUCTURE_LENS_NEAR52W:
            if row.pct_from_52w_high is None:
                return False
            return row.pct_from_52w_high >= Decimal(str(-threshold))
        if lens == STRUCTURE_LENS_RS:
            if row.rs_rating is None:
                return False
            return row.rs_rating >= rs_min
        # MA
        if ma_period <= 50:
            return row.above_sma50 is True
        return row.above_sma200 is True

    async def _structure_rows(
        self,
        trading_date: date | None = None,
        *,
        mid_sectors: list[str] | None = None,
        industry: str | None = None,
    ) -> tuple[date, list[StructureStockRow]]:
        if self._metrics is None:
            raise NoMarketDataError("Metrics repository not configured")
        as_of, rows = await self._metrics.structure_universe(
            asof=trading_date,
            mid_sectors=mid_sectors,
            industry=industry,
        )
        if as_of is None:
            raise NoMarketDataError(
                "No structure data — ingest EOD prices (and ideally compute_daily_metrics)"
            )
        return as_of, rows

    async def _require_structure_date(self, requested: date | None) -> date:
        if self._metrics is None:
            raise NoMarketDataError("Metrics repository not configured")
        if requested:
            return requested
        asof = await self._metrics.get_latest_asof()
        if asof is None:
            asof = await self._prices.get_latest_trading_date()
        if asof is None:
            raise NoMarketDataError("No price data — run scripts/ingest_tej_eod.py")
        return asof

    def _mid_names_for_sector(self, sector: str, view: str) -> list[str]:
        if view == EXPLORE_VIEW_SCREENER:
            return [sector]
        tax = self._tax()
        nse = tax.resolve_nse_sector(sector)
        if nse is None:
            return []
        return tax.mid_industries_in_sector(nse)

    async def _require_trading_date(self, requested: date | None) -> date:
        as_of = await self._optional_trading_date(requested)
        if as_of is None:
            raise NoMarketDataError("No price data — run scripts/ingest_tej_eod.py")
        return as_of

    async def get_all_industries(
        self, trading_date: date | None = None
    ) -> tuple[date | None, list[IndustrySummary]]:
        if self._meta is None:
            raise NoMarketDataError("Sector map repository not configured")
        industries = await self._meta.list_all_industries()
        as_of = await self._optional_trading_date(trading_date)
        return as_of, industries

    def _rollup_to_nse_sectors(self, mid: list[SectorSummary]) -> list[SectorSummary]:
        tax = self._tax()
        buckets: dict[str, list[SectorSummary]] = {}
        unmapped: list[SectorSummary] = []
        for row in mid:
            nse = tax.sector_for_industry(row.sector)
            if nse is None:
                unmapped.append(row)
                continue
            buckets.setdefault(nse, []).append(row)

        out: list[SectorSummary] = []
        for name in tax.nse_sector_names:
            kids = buckets.get(name)
            if not kids:
                continue
            out.append(
                SectorSummary(
                    sector=name,
                    avg_change_pct=Decimal("0"),
                    advancers=0,
                    decliners=0,
                    total=sum(k.total for k in kids),
                    industry_count=sum(k.industry_count for k in kids),
                )
            )
        if unmapped:
            out.append(
                SectorSummary(
                    sector="Unmapped",
                    avg_change_pct=Decimal("0"),
                    advancers=0,
                    decliners=0,
                    total=sum(k.total for k in unmapped),
                    industry_count=sum(k.industry_count for k in unmapped),
                )
            )
        out.sort(key=lambda s: (-s.total, s.sector))
        return out

    async def get_sync_meta(self) -> SyncRun | None:
        return await self._sync_runs.get_latest_success("eod_prices")

    async def get_sync_jobs(self, job_types: list[str]) -> list[SyncRun | None]:
        return [await self._sync_runs.get_latest(jt) for jt in job_types]

    async def get_screener(
        self,
        *,
        asof: date | None = None,
        rs_min: int | None = None,
        above_sma50: bool | None = None,
        above_sma200: bool | None = None,
        industry: str | None = None,
        sector: str | None = None,
        limit: int = 100,
    ) -> tuple[date, list[ScreenerRow]]:
        if self._metrics is None:
            raise NoMarketDataError("Metrics repository not configured")
        trading_date, rows = await self._metrics.screener(
            asof=asof,
            rs_min=rs_min,
            above_sma50=above_sma50,
            above_sma200=above_sma200,
            industry=industry,
            sector=sector,
            limit=limit,
        )
        if trading_date is None:
            raise NoMarketDataError(
                "No daily_metrics — run scripts/compute_daily_metrics.py"
            )
        return trading_date, rows

    async def get_symbol_rs(
        self, symbol: str, asof: date | None = None
    ) -> tuple[date, ScreenerRow]:
        if self._metrics is None:
            raise NoMarketDataError("Metrics repository not configured")
        trading_date = asof or await self._metrics.get_latest_asof()
        if trading_date is None:
            raise NoMarketDataError(
                "No daily_metrics — run scripts/compute_daily_metrics.py"
            )
        row = await self._metrics.get_symbol_metrics(symbol, trading_date)
        if row is None:
            raise NoMarketDataError(f"No metrics for {symbol} on {trading_date}")
        return trading_date, row

    async def _optional_trading_date(self, requested: date | None) -> date | None:
        if requested:
            return requested
        return await self._prices.get_latest_trading_date()
