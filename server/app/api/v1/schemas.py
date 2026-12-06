from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class MoverSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rank: int
    symbol: str
    name: str
    sector: str | None = None
    industry: str | None = None
    change_pct: Decimal
    volume: int
    close: Decimal
    circuit: bool = False
    delivery_pct: Decimal | None = None


class MaBreadthLineSchema(BaseModel):
    id: str
    label: str
    above: int
    total: int
    pct: Decimal | None = None


class MaBreadthSectorSchema(BaseModel):
    sector: str
    names: int
    sma200_pct: Decimal | None = None
    sma50_pct: Decimal | None = None


class InternalsTodaySchema(BaseModel):
    adv: int
    dec: int
    unc: int
    net: int
    ratio: Decimal | None = None
    nh: int
    nl: int


class InternalsDaySchema(BaseModel):
    date: date
    adv: int
    dec: int
    unc: int
    net: int
    ad_line: int
    nh: int
    nl: int
    index_close: Decimal | None = None
    mcclellan: Decimal | None = None


class InternalsResponse(BaseModel):
    asof: date | None = None
    universe: str
    universe_n: int
    formula: str
    today: InternalsTodaySchema | None = None
    ma_read: str = "—"
    ma_lines: list[MaBreadthLineSchema] = Field(default_factory=list)
    series: list[InternalsDaySchema] = Field(default_factory=list)


class RotationPointSchema(BaseModel):
    trading_date: date
    rs_ratio: float
    rs_momentum: float | None = None


class SectorRotationSchema(BaseModel):
    sector: str
    quadrant: str | None = None
    rs_ratio: float | None = None
    rs_momentum: float | None = None
    member_count: int
    crossed: bool = False
    trail: list[RotationPointSchema] = Field(default_factory=list)


class SectorRotationResponse(BaseModel):
    asof: date | None = None
    window_sessions: int
    momentum_sessions: int
    benchmark: str
    available_benchmarks: list[str] = Field(default_factory=list)
    level: str = "sector"
    available_levels: list[str] = Field(default_factory=list)
    interval: str = "daily"
    available_intervals: list[str] = Field(default_factory=list)
    formula: str
    sectors: list[SectorRotationSchema] = Field(default_factory=list)


class SectorOverviewRowSchema(BaseModel):
    sector: str
    member_count: int
    close: Decimal | None = None
    chg_1d_pct: Decimal | None = None
    chg_5d_pct: Decimal | None = None
    chg_22d_pct: Decimal | None = None
    chg_66d_pct: Decimal | None = None
    rsi14: Decimal | None = None
    pe_median: Decimal | None = None
    avg_turnover_5d_cr: Decimal | None = None
    avg_turnover_22d_cr: Decimal | None = None
    turnover_surge_pct: Decimal | None = None
    breadth_5d_up: int = 0
    breadth_5d_total: int = 0
    conviction_score_5d: Decimal | None = None
    conviction_score_22d: Decimal | None = None
    avg_delivery_pct: Decimal | None = None
    acc_dis_ab_pct: Decimal | None = None
    acc_dis_rated: int = 0
    pe_percentile: Decimal | None = None


class SectorOverviewResponse(BaseModel):
    asof: date | None = None
    level: str = "sector"
    methodology: str = ""
    sectors: list[SectorOverviewRowSchema] = Field(default_factory=list)


class SectorCycleTagSchema(BaseModel):
    sector: str
    quadrant: str | None = None
    phases: list[str] = Field(default_factory=list)
    gics_analogue: str | None = None


class BusinessCycleResponse(BaseModel):
    asof: date | None = None
    benchmark: str
    dominant_phase: str | None = None
    phase_tally: dict[str, int] = Field(default_factory=dict)
    leading_count: int = 0
    unclassified_leading: list[str] = Field(default_factory=list)
    sectors: list[SectorCycleTagSchema] = Field(default_factory=list)
    fii_net_cr: Decimal | None = None
    dii_net_cr: Decimal | None = None
    flow_days: int = 0
    flow_asof: date | None = None
    methodology: str = ""


class MaBreadthResponse(BaseModel):
    asof: date | None = None
    universe: str
    universe_n: int
    read: str
    formula: str
    lines: list[MaBreadthLineSchema]
    sectors: list[MaBreadthSectorSchema]


class MarketBreadthSchema(BaseModel):
    advancers: int
    decliners: int
    unchanged: int
    avg_change_pct: Decimal


class PulseResponse(BaseModel):
    trading_date: date
    formula: str = "(close - prev_close) / prev_close * 100"
    source: str = "NSE EOD OHLC in daily_prices"
    min_volume: int = 0
    breadth: MarketBreadthSchema
    gainers: list[MoverSchema]
    losers: list[MoverSchema]


class IndustryStockSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    symbol: str
    name: str
    change_pct: Decimal
    volume: int | None = None
    close: Decimal | None = None
    circuit: bool = False
    rs_rating: int | None = None


class IndustryGroupSchema(BaseModel):
    industry: str
    avg_change_pct: Decimal
    stock_count: int
    stocks: list[IndustryStockSchema]


class IndustryResponse(BaseModel):
    trading_date: date
    threshold: float
    min_stocks: int
    groups: list[IndustryGroupSchema]


class IndustryDaySchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rank: int
    industry: str
    sector: str | None = None
    median_change_pct: Decimal
    avg_change_pct: Decimal
    hot_pct: Decimal
    hot_count: int
    advancers: int
    decliners: int
    stock_count: int
    max_return_pct: Decimal
    top_gainers: list[IndustryStockSchema]
    top_losers: list[IndustryStockSchema]
    qualifiers: list[IndustryStockSchema] = Field(default_factory=list)


class IndustryDayResponse(BaseModel):
    trading_date: date
    window: str = "1d"
    lookback_sessions: int = 1
    min_pct: float = 5.0
    rank_by: str = "hot"
    formula: str = ""
    source: str = "docs/METHODOLOGY.md §3"
    note: str = (
        "min_market_cap_cr uses Yahoo Finance mcap (₹ Cr) when ingested; "
        "names without mcap are dropped if filter > 0. "
        "min_traded_value_cr is session liquidity (close×volume/1e7)."
    )
    min_stocks: int
    min_volume: int = 0
    min_traded_value_cr: float = 0.0
    min_market_cap_cr: float = 0.0
    industries: list[IndustryDaySchema]
    overall_gainers: list[IndustryStockSchema] = Field(default_factory=list)
    overall_losers: list[IndustryStockSchema] = Field(default_factory=list)


class GroupRankRowSchema(BaseModel):
    rank: int
    industry: str
    sector: str | None = None
    median_return_pct: Decimal
    stock_count: int
    group_count: int
    leaders: list[IndustryStockSchema] = Field(default_factory=list)


class GroupRankResponse(BaseModel):
    trading_date: date
    lookback_sessions: int = 126
    window: str = "6m"
    min_stocks: int = 5
    formula: str
    source: str = "docs/METHODOLOGY.md §3c"
    note: str = (
        "Group rank is 6-month industry leadership (median member return). "
        "Not Pulse (session Hot %) and not Sector RS (stock vs universe)."
    )
    groups: list[GroupRankRowSchema]


class GroupRotationRowSchema(BaseModel):
    rank: int
    industry: str
    sector: str | None = None
    member_count: int
    chg_1d_pct: Decimal | None = None
    chg_1w_pct: Decimal | None = None
    chg_1m_pct: Decimal | None = None
    chg_3m_pct: Decimal | None = None
    chg_6m_pct: Decimal | None = None
    chg_ytd_pct: Decimal | None = None
    median_volume: int | None = None
    median_avg_volume_20d: int | None = None
    median_rvol: Decimal | None = None
    turnover_cr: Decimal | None = None
    avg_turnover_20d_cr: Decimal | None = None
    conviction_score_5d: Decimal | None = None
    conviction_score_22d: Decimal | None = None
    leaders: list[IndustryStockSchema] = Field(default_factory=list)


class GroupRotationResponse(BaseModel):
    asof: date | None = None
    sort_window: str = "6m"
    group_count: int = 0
    formula: str = ""
    groups: list[GroupRotationRowSchema] = Field(default_factory=list)


class SectorRowSchema(BaseModel):
    sector: str
    avg_change_pct: Decimal
    advancers: int
    decliners: int
    total: int
    top_stocks: list[IndustryStockSchema]


class SectorsResponse(BaseModel):
    trading_date: date
    sectors: list[SectorRowSchema]


class SyncMetaResponse(BaseModel):
    job_type: str
    last_sync_at: date | None = None
    records_processed: int = 0
    status: str = "unknown"


class SyncJobSchema(BaseModel):
    job_type: str
    label: str
    status: str
    last_sync_at: datetime | None = None
    records_processed: int = 0


class SyncJobsResponse(BaseModel):
    scheduler_enabled: bool
    jobs: list[SyncJobSchema]


class SyncJobDetailSchema(BaseModel):
    job_type: str
    label: str
    status: str
    started_at: datetime | None = None
    finished_at: datetime | None = None
    records_processed: int = 0
    error_message: str | None = None


class SyncJobsDetailResponse(BaseModel):
    scheduler_enabled: bool
    jobs: list[SyncJobDetailSchema]


class MeResponse(BaseModel):
    user_id: str
    is_admin: bool


class ApiKeyCreateRequest(BaseModel):
    label: str
    scopes: list[str] = ["read"]
    rate_limit_per_minute: int = 60


class ApiKeySchema(BaseModel):
    id: str
    key_prefix: str
    label: str
    scopes: list[str]
    rate_limit_per_minute: int
    created_at: datetime
    last_used_at: datetime | None = None
    revoked_at: datetime | None = None


class ApiKeyCreatedResponse(BaseModel):
    key: ApiKeySchema
    raw_key: str  # shown once — caller must copy it now, we never store or show it again


class ApiKeyListResponse(BaseModel):
    keys: list[ApiKeySchema]


class HealthResponse(BaseModel):
    status: str = "ok"
    environment: str


class ErrorResponse(BaseModel):
    detail: str


class DatesResponse(BaseModel):
    dates: list[date]
    latest: date | None = None


class SectorSummarySchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    sector: str
    avg_change_pct: Decimal
    advancers: int
    decliners: int
    total: int
    industry_count: int


class IndustrySummarySchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    industry: str
    sector: str
    avg_change_pct: Decimal
    stock_count: int
    advancers: int
    decliners: int


class StockRowSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    symbol: str
    name: str
    change_pct: Decimal | None = None
    close: Decimal | None = None
    volume: int | None = None
    pct_from_52w_high: Decimal | None = None


class SectorsListResponse(BaseModel):
    trading_date: date | None = None
    source: str = "nse"
    view: str = "nse"
    sectors: list[SectorSummarySchema]


class IndustriesListResponse(BaseModel):
    trading_date: date | None = None
    source: str = "nse"
    view: str = "nse"
    sector: str
    industries: list[IndustrySummarySchema]


class StocksListResponse(BaseModel):
    trading_date: date | None = None
    source: str = "nse"
    view: str = "nse"
    sector: str
    industry: str
    stocks: list[StockRowSchema]


class BrowseResponse(BaseModel):
    trading_date: date | None = None
    source: str = "nse"
    view: str = "nse"
    sectors: list[SectorSummarySchema]
    industries: list[IndustrySummarySchema]


class Near52wSectorSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    sector: str
    near_pct: Decimal
    near_count: int
    total: int
    industry_count: int


class Near52wIndustrySchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    industry: str
    sector: str
    near_pct: Decimal
    near_count: int
    stock_count: int


class Near52wStockSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    symbol: str
    name: str
    sector: str
    industry: str
    close: Decimal | None = None
    change_pct: Decimal | None = None
    pct_from_52w_high: Decimal | None = None
    high_52w: Decimal | None = None


class Near52wSectorsResponse(BaseModel):
    trading_date: date
    threshold: float
    view: str = "nse"
    sectors: list[Near52wSectorSchema]


class Near52wIndustriesResponse(BaseModel):
    trading_date: date
    threshold: float
    view: str = "nse"
    sector: str
    industries: list[Near52wIndustrySchema]


class Near52wStocksResponse(BaseModel):
    trading_date: date
    threshold: float
    view: str = "nse"
    sector: str
    industry: str | None = None
    stocks: list[Near52wStockSchema]


class StructureSectorSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    sector: str
    score_pct: Decimal
    hit_count: int
    total: int
    industry_count: int
    median_rs: int | None = None


class StructureIndustrySchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    industry: str
    sector: str
    score_pct: Decimal
    hit_count: int
    stock_count: int
    median_rs: int | None = None


class StructureStockSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    symbol: str
    name: str
    sector: str
    industry: str
    close: Decimal | None = None
    change_pct_1d: Decimal | None = None
    change_pct_1w: Decimal | None = None
    change_pct_1m: Decimal | None = None
    pct_from_52w_high: Decimal | None = None
    high_52w: Decimal | None = None
    rs_rating: int | None = None
    peer_rank: int | None = None
    peer_count: int | None = None
    sma_50: Decimal | None = None
    sma_200: Decimal | None = None
    above_sma50: bool | None = None
    above_sma200: bool | None = None
    pct_vs_sma50: Decimal | None = None
    pct_vs_sma200: Decimal | None = None


class StructureSectorsResponse(BaseModel):
    trading_date: date
    lens: str
    threshold: float
    rs_min: int
    ma_period: int
    view: str = "nse"
    formula: str
    sectors: list[StructureSectorSchema]


class StructureIndustriesResponse(BaseModel):
    trading_date: date
    lens: str
    threshold: float
    rs_min: int
    ma_period: int
    view: str = "nse"
    sector: str
    formula: str
    industries: list[StructureIndustrySchema]


class StructureStocksResponse(BaseModel):
    trading_date: date
    lens: str
    threshold: float
    rs_min: int
    ma_period: int
    view: str = "nse"
    sector: str
    industry: str | None = None
    hits_only: bool = True
    formula: str
    stocks: list[StructureStockSchema]


class ScreenerRowSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    symbol: str
    name: str
    sector: str | None = None
    industry: str | None = None
    close: Decimal | None = None
    rs_rating: int | None = None
    peer_rank: int | None = None
    peer_count: int | None = None
    ema_20: Decimal | None = None
    ema_50: Decimal | None = None
    sma_50: Decimal | None = None
    sma_200: Decimal | None = None
    above_sma50: bool | None = None
    above_sma200: bool | None = None


class ScreenerResponse(BaseModel):
    asof_date: date
    count: int
    rows: list[ScreenerRowSchema]


class SymbolMetricsResponse(BaseModel):
    asof_date: date
    row: ScreenerRowSchema


class TaxonomyBasicIndustrySchema(BaseModel):
    code: str
    name: str
    basics: list[str]


class TaxonomySectorSchema(BaseModel):
    code: str
    name: str
    industries: list[TaxonomyBasicIndustrySchema]
    basic_count: int


class TaxonomyMacroSchema(BaseModel):
    code: str
    name: str
    sectors: list[TaxonomySectorSchema]


class TaxonomyResponse(BaseModel):
    source: str = "nse_indices_2023_07"
    macros: int
    sectors: int
    industries: int
    basics: int
    tree: list[TaxonomyMacroSchema]


class EarningsEventSchema(BaseModel):
    symbol: str
    name: str
    broadcast_date: date
    broadcast_at: str | None = None
    period_end: date
    fiscal_quarter: str | None = None
    sector: str | None = None
    industry: str | None = None
    market_cap_cr: Decimal | None = None
    sales_cr: Decimal | None = None
    operating_profit_cr: Decimal | None = None
    pat_cr: Decimal | None = None
    eps_basic: Decimal | None = None
    opm_pct: Decimal | None = None
    sales_yoy: Decimal | None = None
    pat_yoy: Decimal | None = None
    eps_yoy: Decimal | None = None
    sales_qoq: Decimal | None = None
    pat_qoq: Decimal | None = None
    opm_yoy_pp: Decimal | None = None
    quality: str | None = None
    source: str
    status: str
    rs_rating: int | None = None
    pct_from_52w_high: Decimal | None = None
    delivery_pct: Decimal | None = None


class EarningsCalendarResponse(BaseModel):
    date_from: date
    date_to: date
    formula: str
    counts: dict[str, int]
    events: list[EarningsEventSchema]


class EarningsIngestResponse(BaseModel):
    listed: int
    new_filings: int
    upserted: int
    skipped_unknown: int
    failed: int


class StockHitSchema(BaseModel):
    symbol: str
    name: str
    sector: str | None = None


class StockSearchResponse(BaseModel):
    q: str
    hits: list[StockHitSchema]


class StatementPeriodSchema(BaseModel):
    period_end: date
    period_type: str
    fiscal_quarter: str | None = None
    source: str
    sales_cr: Decimal | None = None
    operating_profit_cr: Decimal | None = None
    opm_pct: Decimal | None = None
    ebit_cr: Decimal | None = None
    ebitda_cr: Decimal | None = None
    pat_cr: Decimal | None = None
    eps_basic: Decimal | None = None
    equity_cr: Decimal | None = None
    total_debt_cr: Decimal | None = None
    total_assets_cr: Decimal | None = None
    cash_cr: Decimal | None = None
    cfo_cr: Decimal | None = None
    capex_cr: Decimal | None = None
    fcf_cr: Decimal | None = None


class GrowthBoxSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    label: str
    y1: Decimal | None = None
    y3: Decimal | None = None
    y5: Decimal | None = None


class ScanClauseSchema(BaseModel):
    id: str
    value: float | int | bool | str | None = None


class ScanGroupSchema(BaseModel):
    mode: str = "all"
    clauses: list[ScanClauseSchema] = Field(default_factory=list)


class ScanRunRequest(BaseModel):
    clauses: list[ScanClauseSchema] = Field(default_factory=list)
    groups: list[ScanGroupSchema] | None = None
    index: str | None = None
    limit: int = Field(200, ge=1, le=500)
    # When set, also evaluate the same clause set against the metrics snapshot
    # ~N trading sessions ago and return entered / exited diffs. Clamped
    # server-side to the oldest snapshot in daily_metrics (~3 weeks).
    compare_sessions_back: int | None = Field(None, ge=1, le=252)


class ScanHitSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    symbol: str
    name: str
    sector: str | None = None
    industry: str | None = None
    close: Decimal | None = None
    change_pct: Decimal | None = None
    chg_1w: Decimal | None = None
    chg_1m: Decimal | None = None
    chg_3m: Decimal | None = None
    chg_6m: Decimal | None = None
    rs_rating: int | None = None
    pct_from_52w: Decimal | None = None
    market_cap_cr: Decimal | None = None
    trailing_pe: Decimal | None = None
    volume: int | None = None
    rvol: Decimal | None = None
    tv_cr: Decimal | None = None
    adr: Decimal | None = None
    atr_pct: Decimal | None = None
    beta: Decimal | None = None
    peer_rank: int | None = None
    above_sma50: bool | None = None
    above_sma150: bool | None = None
    above_sma200: bool | None = None
    trend_stack: bool | None = None
    above_ema20: bool | None = None
    sales_yoy: Decimal | None = None
    pat_yoy: Decimal | None = None
    opm_pct: Decimal | None = None
    roe: Decimal | None = None
    roce: Decimal | None = None
    de: Decimal | None = None
    delivery_pct: Decimal | None = None
    deliv_avg_pct: Decimal | None = None
    deliv_ratio: Decimal | None = None
    mcap_divergence_pct: Decimal | None = None
    acc_dis: str | None = None
    is_fno: bool | None = None
    promoter_pledge_pct: Decimal | None = None
    public_pct: Decimal | None = None
    pcr: Decimal | None = None
    fno_ban: bool | None = None
    inst_qoq_pp: Decimal | None = None
    insider_net_90d_cr: Decimal | None = None
    rollover_pct: Decimal | None = None
    max_pain_strike: Decimal | None = None
    fii_holder_count: int | None = None
    dii_holder_count: int | None = None
    insider_cluster_count: int = 0
    updown_vol_ratio: Decimal | None = None
    atr14: Decimal | None = None
    no_demand: bool = False
    no_supply: bool = False
    pocket_pivot: bool = False
    buyable_gap_up: bool = False
    bb_width_pct: Decimal | None = None
    bb_squeeze: bool = False
    sma150_rising: bool = False
    vcp_contractions: int = 0
    vcp_ready: bool = False
    stage2_breakout_recent: bool = False
    stage2_days_since: int | None = None
    rs_1m: int | None = None
    rs_chg_1m: int | None = None
    rs_line_high: bool = False
    rs_line_leads: bool = False
    ext_atr: Decimal | None = None
    bursts_3m: int | None = None
    days_since_burst: int | None = None
    run_pct: Decimal | None = None
    down_capture: Decimal | None = None
    fuel_state: str | None = None
    shariah_tasis: str | None = None
    shariah_aaoifi: str | None = None
    group_hot_pct: Decimal | None = None
    order_pct: Decimal | None = None
    order_book_years: Decimal | None = None
    story: str | None = None
    story_priority: int | None = None
    conviction_5d: Decimal | None = None
    conviction_22d: Decimal | None = None
    conviction_accel: bool = False


class ScanSliceSchema(BaseModel):
    name: str
    count: int
    sector: str | None = None


class ScanRunResponse(BaseModel):
    asof: date | None = None
    universe: int = 0
    hit_count: int
    shown: int
    windows: dict[str, date | None] = Field(default_factory=dict)
    sectors: list[ScanSliceSchema] = Field(default_factory=list)
    industries: list[ScanSliceSchema] = Field(default_factory=list)
    rows: list[ScanHitSchema]
    # Populated only when the request set compare_sessions_back: the stocks that
    # newly entered this screen since `compare_asof`.
    compare_asof: date | None = None
    entered: list[ScanHitSchema] = Field(default_factory=list)


class ScanIndustrySchema(BaseModel):
    industry: str
    sector: str


class ScanTaxonomyResponse(BaseModel):
    sectors: list[str]
    industries: list[ScanIndustrySchema]


class IndexTapeRowSchema(BaseModel):
    code: str
    name: str
    kind: str
    close: Decimal
    change_pct: Decimal | None = None
    chg_1w: Decimal | None = None
    chg_1m: Decimal | None = None
    chg_3m: Decimal | None = None
    chg_6m: Decimal | None = None
    chg_ytd: Decimal | None = None
    volume: int | None = None
    turnover_cr: Decimal | None = None
    pe: Decimal | None = None
    pb: Decimal | None = None
    members: int = 0


class IndexTapeResponse(BaseModel):
    asof: date | None = None
    window: str
    kind: str
    rows: list[IndexTapeRowSchema]


class IndexMemberSchema(BaseModel):
    symbol: str
    name: str
    sector: str | None = None
    industry: str | None = None
    change_pct: Decimal | None = None
    rs_rating: int | None = None


class IndexMembersResponse(BaseModel):
    code: str
    asof: date | None = None
    members: list[IndexMemberSchema]


class IndexUniverseSchema(BaseModel):
    code: str
    name: str
    members: int


class IndexUniversesResponse(BaseModel):
    universes: list[IndexUniverseSchema]


class IndexIngestResponse(BaseModel):
    from_date: date
    to_date: date
    sessions: int
    closes: int
    members: int
    unmatched: int


class InsiderTradeSchema(BaseModel):
    intimation_date: date
    acquirer_name: str
    person_category: str | None = None
    transaction_type: str | None = None
    acq_mode: str | None = None
    security_quantity: Decimal | None = None
    security_value: Decimal | None = None


class FuelSchema(BaseModel):
    state: str | None = None
    label: str | None = None
    reasons: list[str] = Field(default_factory=list)
    rs_1m: int | None = None
    rs_chg_1m: int | None = None
    rs_line_high: bool | None = None
    rs_line_leads: bool | None = None
    ext_atr: Decimal | None = None
    bursts_3m: int | None = None
    days_since_burst: int | None = None
    run_pct: Decimal | None = None
    down_capture: Decimal | None = None


class ShariahRuleSchema(BaseModel):
    standard: str
    key: str
    label: str
    value: float | None = None
    limit: float
    inclusive: bool
    passed: bool | None = None


class ShariahSchema(BaseModel):
    period_end: date | None = None
    business_status: str
    business_reason: str | None = None
    tasis_status: str
    aaoifi_status: str
    rules: list[ShariahRuleSchema]


class ShariahSymbolsResponse(BaseModel):
    """symbol -> two letters (TASIS, AAOIFI): c compliant, n non-compliant, d doubtful."""

    count: int
    symbols: dict[str, str]
    methodology: str


class ComboStudyResponse(BaseModel):
    """Stored result of scripts/run_combo_study.py (free-form rows per combo)."""

    computed_at: datetime | None = None
    asof: date | None = None
    start: date | None = None
    split: date | None = None
    rows_total: int = 0
    combos: list[dict] = Field(default_factory=list)
    methodology: str = ""


class SignalPointSchema(BaseModel):
    d: date
    rs: int
    rs_1m: int | None = None


class SignalHistoryResponse(BaseModel):
    symbol: str
    points: list[SignalPointSchema]


class StudyStatSchema(BaseModel):
    sessions: int
    n: int
    median: float | None = None
    mean: float | None = None
    win_pct: float | None = None


class StudyRowSchema(BaseModel):
    key: str | None = None
    label: str | None = None
    rule: str | None = None
    preset: str | None = None
    entries: int
    stats: list[StudyStatSchema]


class SignalStudiesResponse(BaseModel):
    asof: date | None = None
    start: date | None = None
    years: int
    horizons: list[int]
    baseline: StudyRowSchema | None = None
    studies: list[StudyRowSchema]
    methodology: str
    seconds: float


class TimelineEventSchema(BaseModel):
    date: date
    kind: str
    value: Decimal | None = None
    detail: str | None = None
    url: str | None = None
    # Size of the catalyst: "₹619 Cr · 2.6% of yearly sales (medium)", "Sales +19%, profit +8% vs last year".
    note: str | None = None


class StockTimelineResponse(BaseModel):
    symbol: str
    days: int
    events: list[TimelineEventSchema]


class BurstDaySchema(BaseModel):
    date: date
    up: int
    down: int


class BurstIndustrySchema(BaseModel):
    industry: str
    sector: str | None = None
    members: int
    movers_1d: int
    movers_5d: int
    movers_10d: int
    movers_20d: int
    pct_10d: float
    accelerating: bool
    symbols: list[str]


class BurstRegimeSchema(BaseModel):
    state: str
    label: str
    ratio_5d: float
    ratio_10d: float


class BurstMoverSchema(BaseModel):
    symbol: str
    industry: str | None = None
    pct: float | None = None
    tag: str | None = None
    title: str | None = None
    url: str | None = None
    catalyst_date: date | None = None
    note: str | None = None
    news_title: str | None = None
    news_link: str | None = None
    news_source: str | None = None
    sector: str | None = None
    prior_tag: str | None = None
    prior_title: str | None = None
    prior_url: str | None = None
    prior_date: date | None = None
    prior_days: int | None = None
    sector_news_title: str | None = None
    sector_news_link: str | None = None
    sector_news_source: str | None = None
    group_move: str | None = None
    story: dict | None = None  # the news engine's latest story for this stock


class BurstMonitorResponse(BaseModel):
    movers: list[BurstMoverSchema] = Field(default_factory=list)
    asof: date | None = None
    days: list[BurstDaySchema]
    up_5d: int
    down_5d: int
    up_10d: int
    down_10d: int
    regime: BurstRegimeSchema | None = None
    industries: list[BurstIndustrySchema]
    formula: str


class StockDossierResponse(BaseModel):
    symbol: str
    name: str
    isin: str | None = None
    sector: str | None = None
    industry: str | None = None
    trading_date: date | None = None
    close: Decimal | None = None
    change_pct: Decimal | None = None
    volume: int | None = None
    delivery_pct: Decimal | None = None
    high_52w: Decimal | None = None
    low_52w: Decimal | None = None
    pct_from_52w_high: Decimal | None = None
    market_cap_cr: Decimal | None = None
    mcap_divergence_pct: Decimal | None = None
    trailing_pe: Decimal | None = None
    price_to_book: Decimal | None = None
    dividend_yield: Decimal | None = None
    beta: Decimal | None = None
    book_value: Decimal | None = None
    rs_rating: int | None = None
    acc_dis: str | None = None
    acc_dis_ratio: Decimal | None = None
    sma_50: Decimal | None = None
    sma_200: Decimal | None = None
    above_sma50: bool | None = None
    above_sma200: bool | None = None
    peer_rank: int | None = None
    peer_count: int | None = None
    held_insiders_pct: Decimal | None = None
    held_institutions_pct: Decimal | None = None
    shp_period_end: date | None = None
    shp_promoter_pct: Decimal | None = None
    shp_promoter_pledge_pct: Decimal | None = None
    shp_fii_pct: Decimal | None = None
    shp_dii_pct: Decimal | None = None
    shp_public_pct: Decimal | None = None
    shp_prior_period_end: date | None = None
    shp_promoter_qoq_pp: Decimal | None = None
    shp_fii_qoq_pp: Decimal | None = None
    shp_dii_qoq_pp: Decimal | None = None
    shp_fii_holder_count: int | None = None
    shp_dii_holder_count: int | None = None
    is_fno: bool = False
    fno_futures_oi: int | None = None
    fno_options_oi: int | None = None
    fno_total_oi: int | None = None
    fno_futures_oi_chg: int | None = None
    fno_call_oi: int | None = None
    fno_put_oi: int | None = None
    fno_pcr: Decimal | None = None
    fno_in_ban: bool = False
    fno_rollover_pct: Decimal | None = None
    fno_max_pain_strike: Decimal | None = None
    fno_max_pain_expiry: date | None = None
    nse_sector: str | None = None
    cycle_phases: list[str] = Field(default_factory=list)
    cycle_gics_analogue: str | None = None
    rotation_quadrant: str | None = None
    rotation_rs_ratio: Decimal | None = None
    rotation_rs_momentum: Decimal | None = None
    fuel: FuelSchema | None = None
    shariah: ShariahSchema | None = None
    fundamentals_read: dict | None = None
    concall: dict | None = None
    setups: list[dict] | None = None
    next_board_meeting_date: date | None = None
    next_board_meeting_purpose: str | None = None
    insider_buy_value_90d: Decimal | None = None
    insider_sell_value_90d: Decimal | None = None
    insider_net_value_90d: Decimal | None = None
    insider_buyer_count_90d: int = 0
    insider_seller_count_90d: int = 0
    insider_last_date: date | None = None
    insider_last_transaction_type: str | None = None
    insider_last_person_category: str | None = None
    insider_last_acquirer_name: str | None = None
    insider_cluster_count_15d: int = 0
    insider_recent: list[InsiderTradeSchema] = Field(default_factory=list)
    quarters: list[StatementPeriodSchema]
    annuals: list[StatementPeriodSchema]
    ttm: StatementPeriodSchema | None = None
    sales_growth: GrowthBoxSchema | None = None
    profit_growth: GrowthBoxSchema | None = None
    price_cagr: GrowthBoxSchema | None = None
    roce_last: Decimal | None = None
    roe_last: Decimal | None = None
    de_last: Decimal | None = None
    note: str = ""


class RsLinePointSchema(BaseModel):
    date: date
    ratio: Decimal
    stock_close: Decimal
    index_close: Decimal
    stock_rebased: Decimal
    index_rebased: Decimal


class RsLineIndexOptionSchema(BaseModel):
    code: str
    name: str


class RsLineResponse(BaseModel):
    symbol: str
    index_code: str
    index_name: str = ""
    formula: str
    rising: bool | None = None
    points: list[RsLinePointSchema]
    indices: list[RsLineIndexOptionSchema] = []


class PricePointSchema(BaseModel):
    trading_date: date
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int
    sma_50: Decimal | None = None
    sma_150: Decimal | None = None
    sma_200: Decimal | None = None
    ema_20: Decimal | None = None
    ema_50: Decimal | None = None
    pocket_pivot: bool = False
    buyable_gap_up: bool = False
    stage2_breakout: bool = False


class EarningsMarkerSchema(BaseModel):
    trading_date: date
    period_end: date | None = None


class CorpActionMarkerSchema(BaseModel):
    trading_date: date
    kind: str
    ratio_num: Decimal | None = None
    ratio_den: Decimal | None = None
    face_from: Decimal | None = None
    face_to: Decimal | None = None
    cash_amount: Decimal | None = None
    issue_price: Decimal | None = None


class HighestVolumeMarkerSchema(BaseModel):
    trading_date: date
    volume: int


class QuarterlySnapshotRowSchema(BaseModel):
    period_end: date
    fiscal_quarter: str | None = None
    eps_basic: Decimal | None = None
    eps_qoq: Decimal | None = None
    eps_yoy: Decimal | None = None
    sales_cr: Decimal | None = None
    sales_qoq: Decimal | None = None
    sales_yoy: Decimal | None = None
    opm_pct: Decimal | None = None
    roe_pct: Decimal | None = None


class QuarterlySnapshotResponse(BaseModel):
    symbol: str
    sector: str | None = None
    industry: str | None = None
    market_cap_cr: Decimal | None = None
    rs_rating: int | None = None
    free_float_pct: Decimal | None = None
    rows: list[QuarterlySnapshotRowSchema] = Field(default_factory=list)


class PeerRowSchema(BaseModel):
    symbol: str
    name: str
    close: Decimal | None = None
    change_pct: Decimal | None = None
    market_cap_cr: Decimal | None = None
    trailing_pe: Decimal | None = None
    rs_rating: int | None = None


class PeersResponse(BaseModel):
    industry: str | None = None
    peers: list[PeerRowSchema] = Field(default_factory=list)


class PriceHistoryResponse(BaseModel):
    symbol: str
    points: list[PricePointSchema] = Field(default_factory=list)
    week52_high: Decimal | None = None
    week52_low: Decimal | None = None
    earnings: list[EarningsMarkerSchema] = Field(default_factory=list)
    corp_actions: list[CorpActionMarkerSchema] = Field(default_factory=list)
    hve: HighestVolumeMarkerSchema | None = None
    hvy: HighestVolumeMarkerSchema | None = None
    hvq: HighestVolumeMarkerSchema | None = None


class FnoIngestResponse(BaseModel):
    sessions: int
    rows: int


class DealRowSchema(BaseModel):
    trade_date: date
    kind: str
    symbol: str
    client_name: str
    side: str
    qty: int
    price: Decimal
    value_cr: Decimal
    hft: bool
    in_universe: bool


class DealsResponse(BaseModel):
    asof: date | None = None
    formula: str
    buy_cr: Decimal
    sell_cr: Decimal
    net_cr: Decimal
    rows: list[DealRowSchema]


class DealsIngestResponse(BaseModel):
    upserted: int
    asof: date | None = None


class CorpDocSchema(BaseModel):
    symbol: str
    broadcast_at: datetime | None = None
    kind: str
    title: str
    nse_url: str
    join_url: str | None = None
    in_universe: bool


class DocumentsResponse(BaseModel):
    date_from: date | None = None
    date_to: date | None = None
    rows: list[CorpDocSchema]


class DocumentsIngestResponse(BaseModel):
    listed: int
    upserted: int
    joins: int


class FiiDaySchema(BaseModel):
    trade_date: date
    fii_buy_cr: Decimal | None = None
    fii_sell_cr: Decimal | None = None
    fii_net_cr: Decimal | None = None
    dii_buy_cr: Decimal | None = None
    dii_sell_cr: Decimal | None = None
    dii_net_cr: Decimal | None = None
    provisional: bool = True


class FlowsResponse(BaseModel):
    asof: date | None = None
    formula: str
    today: FiiDaySchema | None = None
    series: list[FiiDaySchema] = Field(default_factory=list)


class FlowsIngestResponse(BaseModel):
    asof: date | None = None
    upserted: int


class CorpActionsIngestResponse(BaseModel):
    actions: int
    symbols_touched: int
    rows_updated: int


class DeliveryIngestResponse(BaseModel):
    sessions: int
    rows: int


class McapAuditResponse(BaseModel):
    checked: int
    flagged: int
