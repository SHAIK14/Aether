from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID


class SyncJobType(StrEnum):
    EOD_PRICES = "eod_prices"
    SECTOR_MAP = "sector_map"
    UNIVERSE = "universe"
    DAILY_METRICS = "daily_metrics"
    YAHOO_FUNDAMENTALS = "yahoo_fundamentals"
    YAHOO_STATEMENTS = "yahoo_statements"
    NSE_RESULTS = "nse_results"
    NSE_INDICES = "nse_indices"
    NSE_DEALS = "nse_deals"
    NSE_DOCS = "nse_docs"
    NSE_FII = "nse_fii"
    CORP_ACTIONS = "corp_actions"
    NSE_DELIVERY = "nse_delivery"
    NSE_ISSUED = "nse_issued"
    NSE_FNO = "nse_fno"
    NSE_SHP = "nse_shp"
    NSE_UNIVERSE = "nse_universe"
    NSE_BOARD_MEETINGS = "nse_board_meetings"
    NSE_FNO_BAN = "nse_fno_ban"
    SECTOR_INDEX = "sector_index"
    NSE_INSIDER_TRADING = "nse_insider_trading"
    BSE_RESULTS = "bse_results"
    STOCK_EVENTS = "stock_events"
    NSE_CATALYSTS = "nse_catalysts"
    NEWS = "news"


class SyncJobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    SUCCESS = "success"
    FAILED = "failed"


@dataclass(frozen=True, slots=True)
class Symbol:
    id: UUID
    symbol: str
    name: str
    isin: str | None
    series: str
    kite_instrument_token: int | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class SymbolMeta:
    symbol_id: UUID
    sector: str | None
    industry: str | None
    source: str
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class DailyPrice:
    id: UUID
    trading_date: date
    symbol_id: UUID
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int
    prev_close: Decimal | None
    change_pct: Decimal | None


@dataclass(frozen=True, slots=True)
class MoverRow:
    rank: int
    symbol: str
    name: str
    sector: str | None
    change_pct: Decimal
    volume: int
    close: Decimal
    industry: str | None = None
    circuit: bool = False
    delivery_pct: Decimal | None = None


@dataclass(frozen=True, slots=True)
class MarketBreadth:
    advancers: int
    decliners: int
    unchanged: int
    avg_change_pct: Decimal


@dataclass(frozen=True, slots=True)
class IndustryStock:
    symbol: str
    name: str
    change_pct: Decimal
    volume: int | None = None
    close: Decimal | None = None
    circuit: bool = False
    rs_rating: int | None = None


@dataclass(frozen=True, slots=True)
class IndustryDayRow:
    """Industry heat for a return window — METHODOLOGY.md §3."""

    rank: int
    industry: str
    sector: str | None
    median_change_pct: Decimal
    avg_change_pct: Decimal
    hot_pct: Decimal
    hot_count: int
    advancers: int
    decliners: int
    stock_count: int
    max_return_pct: Decimal
    top_gainers: tuple[IndustryStock, ...]
    top_losers: tuple[IndustryStock, ...]
    qualifiers: tuple[IndustryStock, ...]


@dataclass(frozen=True, slots=True)
class IndustryPulseResult:
    asof: date
    lookback_sessions: int
    industries: tuple[IndustryDayRow, ...]
    overall_gainers: tuple[IndustryStock, ...]
    overall_losers: tuple[IndustryStock, ...]


@dataclass(frozen=True, slots=True)
class IndustryGroup:
    industry: str
    avg_change_pct: Decimal
    stock_count: int
    stocks: tuple[IndustryStock, ...]


@dataclass(frozen=True, slots=True)
class SectorRow:
    sector: str
    avg_change_pct: Decimal
    advancers: int
    decliners: int
    total: int
    top_stocks: tuple[IndustryStock, ...]


@dataclass(frozen=True, slots=True)
class SectorSummary:
    sector: str
    avg_change_pct: Decimal
    advancers: int
    decliners: int
    total: int
    industry_count: int


@dataclass(frozen=True, slots=True)
class IndustrySummary:
    industry: str
    sector: str
    avg_change_pct: Decimal
    stock_count: int
    advancers: int
    decliners: int


@dataclass(frozen=True, slots=True)
class StockRow:
    symbol: str
    name: str
    change_pct: Decimal | None
    close: Decimal | None
    volume: int | None
    pct_from_52w_high: Decimal | None = None


@dataclass(frozen=True, slots=True)
class Near52wSectorRow:
    sector: str
    near_pct: Decimal
    near_count: int
    total: int
    industry_count: int


@dataclass(frozen=True, slots=True)
class Near52wIndustryRow:
    industry: str
    sector: str
    near_pct: Decimal
    near_count: int
    stock_count: int


@dataclass(frozen=True, slots=True)
class Near52wStockRow:
    symbol: str
    name: str
    sector: str
    industry: str
    close: Decimal | None
    change_pct: Decimal | None
    pct_from_52w_high: Decimal | None
    high_52w: Decimal | None


@dataclass(frozen=True, slots=True)
class ScreenerRow:
    symbol: str
    name: str
    sector: str | None
    industry: str | None
    close: Decimal | None
    rs_rating: int | None
    peer_rank: int | None
    peer_count: int | None
    ema_20: Decimal | None
    ema_50: Decimal | None
    sma_50: Decimal | None
    sma_200: Decimal | None
    above_sma50: bool | None
    above_sma200: bool | None


@dataclass(frozen=True, slots=True)
class StructureStockRow:
    """One symbol for sector-structure lenses (Near 52W / RS / MA)."""

    symbol: str
    name: str
    sector: str
    industry: str
    close: Decimal | None
    change_pct_1d: Decimal | None
    change_pct_1w: Decimal | None
    change_pct_1m: Decimal | None
    pct_from_52w_high: Decimal | None
    high_52w: Decimal | None
    rs_rating: int | None
    peer_rank: int | None
    peer_count: int | None
    sma_50: Decimal | None
    sma_200: Decimal | None
    above_sma50: bool | None
    above_sma200: bool | None
    pct_vs_sma50: Decimal | None
    pct_vs_sma200: Decimal | None


@dataclass(frozen=True, slots=True)
class StructureSectorRow:
    sector: str
    score_pct: Decimal
    hit_count: int
    total: int
    industry_count: int
    median_rs: int | None = None


@dataclass(frozen=True, slots=True)
class StructureIndustryRow:
    industry: str
    sector: str
    score_pct: Decimal
    hit_count: int
    stock_count: int
    median_rs: int | None = None


@dataclass(frozen=True, slots=True)
class SyncRun:
    id: UUID
    job_type: SyncJobType
    status: SyncJobStatus
    started_at: datetime
    finished_at: datetime | None
    records_processed: int
    error_message: str | None
