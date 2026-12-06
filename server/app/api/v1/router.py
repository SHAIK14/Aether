from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.v1.schemas import (
    BrowseResponse,
    DatesResponse,
    IndustryDayResponse,
    IndustryDaySchema,
    GroupRankResponse,
    GroupRankRowSchema,
    GroupRotationResponse,
    GroupRotationRowSchema,
    IndustryGroupSchema,
    IndustryResponse,
    IndustryStockSchema,
    IndustrySummarySchema,
    InternalsDaySchema,
    InternalsResponse,
    InternalsTodaySchema,
    MaBreadthLineSchema,
    MaBreadthResponse,
    MaBreadthSectorSchema,
    MarketBreadthSchema,
    MoverSchema,
    Near52wIndustriesResponse,
    Near52wIndustrySchema,
    Near52wSectorSchema,
    Near52wSectorsResponse,
    Near52wStockSchema,
    Near52wStocksResponse,
    PulseResponse,
    ScreenerResponse,
    ScreenerRowSchema,
    SectorRowSchema,
    SectorsListResponse,
    SectorsResponse,
    SectorSummarySchema,
    IndustriesListResponse,
    StocksListResponse,
    StockRowSchema,
    StructureIndustriesResponse,
    StructureIndustrySchema,
    StructureSectorSchema,
    StructureSectorsResponse,
    StructureStockSchema,
    StructureStocksResponse,
    SymbolMetricsResponse,
    SyncJobsResponse,
    SyncJobSchema,
    SyncMetaResponse,
    EarningsCalendarResponse,
    EarningsEventSchema,
    EarningsIngestResponse,
    ScanHitSchema,
    ScanRunRequest,
    ScanRunResponse,
    ScanSliceSchema,
    ScanTaxonomyResponse,
    StockDossierResponse,
    InsiderTradeSchema,
    BusinessCycleResponse,
    SectorCycleTagSchema,
    SectorOverviewResponse,
    SectorOverviewRowSchema,
    RsLineResponse,
    BurstMonitorResponse,
    StockTimelineResponse,
    ShariahSymbolsResponse,
    SignalHistoryResponse,
    ComboStudyResponse,
    SignalStudiesResponse,
    RsLinePointSchema,
    PriceHistoryResponse,
    PricePointSchema,
    EarningsMarkerSchema,
    CorpActionMarkerSchema,
    HighestVolumeMarkerSchema,
    QuarterlySnapshotResponse,
    QuarterlySnapshotRowSchema,
    PeerRowSchema,
    PeersResponse,
    ApiKeyCreatedResponse,
    ApiKeyCreateRequest,
    ApiKeyListResponse,
    ApiKeySchema,
    MeResponse,
    SyncJobDetailSchema,
    SyncJobsDetailResponse,
    SectorRotationResponse,
    SectorRotationSchema,
    RotationPointSchema,
    FnoIngestResponse,
    StockHitSchema,
    StockSearchResponse,
    StatementPeriodSchema,
    GrowthBoxSchema,
    ScanClauseSchema,
    ScanGroupSchema,
    IndexIngestResponse,
    IndexMemberSchema,
    IndexMembersResponse,
    IndexTapeResponse,
    IndexTapeRowSchema,
    IndexUniverseSchema,
    IndexUniversesResponse,
    DealRowSchema,
    DealsResponse,
    DealsIngestResponse,
    CorpDocSchema,
    DocumentsResponse,
    DocumentsIngestResponse,
    FiiDaySchema,
    FlowsResponse,
    FlowsIngestResponse,
    CorpActionsIngestResponse,
    DeliveryIngestResponse,
    McapAuditResponse,
    TaxonomyMacroSchema,
    TaxonomyResponse,
    TaxonomySectorSchema,
    TaxonomyBasicIndustrySchema,
)
from app.core.cache import cached
from app.infrastructure.nse.taxonomy import get_nse_taxonomy
from app.application.services.market_data_service import (
    EXPLORE_VIEW_NSE,
    EXPLORE_VIEW_SCREENER,
    STRUCTURE_LENS_MA,
    STRUCTURE_LENS_NEAR52W,
    STRUCTURE_LENS_RS,
    STRUCTURE_LENSES,
    MarketDataService,
)
from app.application.services.api_key_service import ApiKeyRecord, ApiKeyService
from app.core.auth import get_current_user_id, require_admin, require_api_key
from app.core.dependencies import get_api_key_service, get_market_data_service
from app.core.database import get_db_session
from app.domain.exceptions import NoMarketDataError

router = APIRouter(prefix="/api/v1", tags=["market"])


@router.get("/dates", response_model=DatesResponse)
async def get_dates(
    service: MarketDataService = Depends(get_market_data_service),
) -> DatesResponse:
    dates = await service.get_available_dates()
    return DatesResponse(dates=dates, latest=dates[0] if dates else None)


def _normalize_explore_view(view: str) -> str:
    v = view.strip().lower()
    if v in (EXPLORE_VIEW_NSE, EXPLORE_VIEW_SCREENER):
        return v
    raise HTTPException(
        status_code=400,
        detail=f"Invalid view '{view}'. Use '{EXPLORE_VIEW_NSE}' or '{EXPLORE_VIEW_SCREENER}'.",
    )


@router.get("/explore/sectors", response_model=SectorsListResponse)
async def list_sectors(
    date: date | None = Query(None),
    view: str = Query(
        EXPLORE_VIEW_NSE,
        description="nse = ~22 NSE sectors; screener = ~58 mid-industries",
    ),
    service: MarketDataService = Depends(get_market_data_service),
) -> SectorsListResponse:
    explore_view = _normalize_explore_view(view)
    try:
        trading_date, sectors = await service.get_sector_summaries(date, view=explore_view)
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return SectorsListResponse(
        trading_date=trading_date,
        source=explore_view,
        view=explore_view,
        sectors=[SectorSummarySchema.model_validate(s) for s in sectors],
    )


@router.get("/explore/industries", response_model=IndustriesListResponse)
async def list_industries(
    sector: str = Query(..., min_length=1),
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> IndustriesListResponse:
    """Industries in a sector — query params avoid `/` & `&` path breakage."""
    explore_view = _normalize_explore_view(view)
    try:
        trading_date, industries = await service.get_industries_in_sector(
            date, sector, view=explore_view
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return IndustriesListResponse(
        trading_date=trading_date,
        source=explore_view,
        view=explore_view,
        sector=sector,
        industries=[IndustrySummarySchema.model_validate(i) for i in industries],
    )


@router.get("/explore/stocks", response_model=StocksListResponse)
async def list_stocks(
    sector: str = Query(..., min_length=1),
    industry: str = Query(..., min_length=1),
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> StocksListResponse:
    """Stocks in sector+industry — query params (handles `2/3 Wheelers`, etc.)."""
    explore_view = _normalize_explore_view(view)
    try:
        trading_date, stocks = await service.get_stocks_in_industry(
            date, sector, industry, view=explore_view
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return StocksListResponse(
        trading_date=trading_date,
        source=explore_view,
        view=explore_view,
        sector=sector,
        industry=industry,
        stocks=[StockRowSchema.model_validate(s) for s in stocks],
    )


@router.get("/explore/taxonomy", response_model=TaxonomyResponse)
async def get_taxonomy() -> TaxonomyResponse:
    """Full NSE Indices hierarchy for the sector–industry map UI."""
    tax = get_nse_taxonomy()
    raw = tax.as_tree()
    tree = [
        TaxonomyMacroSchema(
            code=m["code"],
            name=m["name"],
            sectors=[
                TaxonomySectorSchema(
                    code=s["code"],
                    name=s["name"],
                    basic_count=s["basic_count"],
                    industries=[
                        TaxonomyBasicIndustrySchema(
                            code=i["code"],
                            name=i["name"],
                            basics=i["basics"],
                        )
                        for i in s["industries"]
                    ],
                )
                for s in m["sectors"]
            ],
        )
        for m in raw
    ]
    sectors = sum(len(m.sectors) for m in tree)
    industries = sum(len(s.industries) for m in tree for s in m.sectors)
    basics = sum(s.basic_count for m in tree for s in m.sectors)
    return TaxonomyResponse(
        macros=len(tree),
        sectors=sectors,
        industries=industries,
        basics=basics,
        tree=tree,
    )


@router.get("/analytics/near-52w/sectors", response_model=Near52wSectorsResponse)
async def near_52w_sectors(
    threshold: float = Query(5.0, ge=0.5, le=50),
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> Near52wSectorsResponse:
    explore_view = _normalize_explore_view(view)
    try:
        trading_date, sectors = await service.get_near_52w_sectors(
            date, threshold=threshold, view=explore_view
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Near52wSectorsResponse(
        trading_date=trading_date,
        threshold=threshold,
        view=explore_view,
        sectors=[Near52wSectorSchema.model_validate(s) for s in sectors],
    )


@router.get("/analytics/near-52w/industries", response_model=Near52wIndustriesResponse)
async def near_52w_industries(
    sector: str = Query(..., min_length=1),
    threshold: float = Query(5.0, ge=0.5, le=50),
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> Near52wIndustriesResponse:
    explore_view = _normalize_explore_view(view)
    try:
        trading_date, industries = await service.get_near_52w_industries(
            sector, date, threshold=threshold, view=explore_view
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Near52wIndustriesResponse(
        trading_date=trading_date,
        threshold=threshold,
        view=explore_view,
        sector=sector,
        industries=[Near52wIndustrySchema.model_validate(i) for i in industries],
    )


@router.get("/analytics/near-52w/stocks", response_model=Near52wStocksResponse)
async def near_52w_stocks(
    sector: str = Query(..., min_length=1),
    industry: str | None = Query(None),
    threshold: float = Query(5.0, ge=0.5, le=50),
    near_only: bool = Query(True),
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> Near52wStocksResponse:
    explore_view = _normalize_explore_view(view)
    try:
        trading_date, stocks = await service.get_near_52w_stocks(
            sector,
            date,
            threshold=threshold,
            view=explore_view,
            industry=industry,
            near_only=near_only,
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Near52wStocksResponse(
        trading_date=trading_date,
        threshold=threshold,
        view=explore_view,
        sector=sector,
        industry=industry,
        stocks=[Near52wStockSchema.model_validate(s) for s in stocks],
    )


def _normalize_structure_lens(lens: str) -> str:
    key = (lens or STRUCTURE_LENS_NEAR52W).lower().strip()
    if key in {"near-52w", "near_52w", "52w"}:
        key = STRUCTURE_LENS_NEAR52W
    if key not in STRUCTURE_LENSES:
        raise HTTPException(
            status_code=400,
            detail=f"lens must be one of: {', '.join(sorted(STRUCTURE_LENSES))}",
        )
    return key


def _structure_formula(lens: str, *, threshold: float, rs_min: int, ma_period: int) -> str:
    if lens == STRUCTURE_LENS_NEAR52W:
        return (
            f"near_pct = % of names with (close/52w_high - 1)*100 >= -{threshold:g} "
            "(52w high = max high over ~365 calendar days)"
        )
    if lens == STRUCTURE_LENS_RS:
        return (
            f"strong_pct = % of names with IBD-style RS ≥ {rs_min} "
            "(RS = percentile 1–99 of weighted 63/126/189/252 session returns; recent quarter 40%)"
        )
    return (
        f"above_pct = % of names with close > SMA{ma_period} "
        f"(SMA from daily_metrics on our EOD closes)"
    )


@router.get("/analytics/structure/sectors", response_model=StructureSectorsResponse)
async def structure_sectors(
    lens: str = Query(STRUCTURE_LENS_NEAR52W, description="near52w | rs | ma"),
    threshold: float = Query(5.0, ge=0.5, le=50),
    rs_min: int = Query(70, ge=1, le=99),
    ma_period: int = Query(200, description="50 or 200"),
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> StructureSectorsResponse:
    explore_view = _normalize_explore_view(view)
    structure_lens = _normalize_structure_lens(lens)
    ma = 50 if ma_period <= 50 else 200
    try:
        trading_date, sectors = await service.get_structure_sectors(
            date,
            lens=structure_lens,
            threshold=threshold,
            rs_min=rs_min,
            ma_period=ma,
            view=explore_view,
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return StructureSectorsResponse(
        trading_date=trading_date,
        lens=structure_lens,
        threshold=threshold,
        rs_min=rs_min,
        ma_period=ma,
        view=explore_view,
        formula=_structure_formula(
            structure_lens, threshold=threshold, rs_min=rs_min, ma_period=ma
        ),
        sectors=[StructureSectorSchema.model_validate(s) for s in sectors],
    )


@router.get("/analytics/structure/industries", response_model=StructureIndustriesResponse)
async def structure_industries(
    sector: str = Query(..., min_length=1),
    lens: str = Query(STRUCTURE_LENS_NEAR52W),
    threshold: float = Query(5.0, ge=0.5, le=50),
    rs_min: int = Query(70, ge=1, le=99),
    ma_period: int = Query(200),
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> StructureIndustriesResponse:
    explore_view = _normalize_explore_view(view)
    structure_lens = _normalize_structure_lens(lens)
    ma = 50 if ma_period <= 50 else 200
    try:
        trading_date, industries = await service.get_structure_industries(
            sector,
            date,
            lens=structure_lens,
            threshold=threshold,
            rs_min=rs_min,
            ma_period=ma,
            view=explore_view,
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return StructureIndustriesResponse(
        trading_date=trading_date,
        lens=structure_lens,
        threshold=threshold,
        rs_min=rs_min,
        ma_period=ma,
        view=explore_view,
        sector=sector,
        formula=_structure_formula(
            structure_lens, threshold=threshold, rs_min=rs_min, ma_period=ma
        ),
        industries=[StructureIndustrySchema.model_validate(i) for i in industries],
    )


@router.get("/analytics/structure/stocks", response_model=StructureStocksResponse)
async def structure_stocks(
    sector: str = Query(..., min_length=1),
    industry: str | None = Query(None),
    lens: str = Query(STRUCTURE_LENS_NEAR52W),
    threshold: float = Query(5.0, ge=0.5, le=50),
    rs_min: int = Query(70, ge=1, le=99),
    ma_period: int = Query(200),
    hits_only: bool = Query(True),
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> StructureStocksResponse:
    explore_view = _normalize_explore_view(view)
    structure_lens = _normalize_structure_lens(lens)
    ma = 50 if ma_period <= 50 else 200
    try:
        trading_date, stocks = await service.get_structure_stocks(
            sector,
            date,
            lens=structure_lens,
            threshold=threshold,
            rs_min=rs_min,
            ma_period=ma,
            view=explore_view,
            industry=industry,
            hits_only=hits_only,
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return StructureStocksResponse(
        trading_date=trading_date,
        lens=structure_lens,
        threshold=threshold,
        rs_min=rs_min,
        ma_period=ma,
        view=explore_view,
        sector=sector,
        industry=industry,
        hits_only=hits_only,
        formula=_structure_formula(
            structure_lens, threshold=threshold, rs_min=rs_min, ma_period=ma
        ),
        stocks=[StructureStockSchema.model_validate(s) for s in stocks],
    )


@router.get("/screener", response_model=ScreenerResponse)
async def screener(
    rs_min: int | None = Query(None, ge=1, le=99),
    above_sma50: bool | None = Query(None),
    above_sma200: bool | None = Query(None),
    industry: str | None = Query(None),
    sector: str | None = Query(None),
    asof: date | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    service: MarketDataService = Depends(get_market_data_service),
) -> ScreenerResponse:
    try:
        asof_date, rows = await service.get_screener(
            asof=asof,
            rs_min=rs_min,
            above_sma50=above_sma50,
            above_sma200=above_sma200,
            industry=industry,
            sector=sector,
            limit=limit,
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return ScreenerResponse(
        asof_date=asof_date,
        count=len(rows),
        rows=[ScreenerRowSchema.model_validate(r) for r in rows],
    )


@router.get("/rs/{symbol}", response_model=SymbolMetricsResponse)
async def symbol_rs(
    symbol: str,
    asof: date | None = Query(None),
    service: MarketDataService = Depends(get_market_data_service),
) -> SymbolMetricsResponse:
    try:
        asof_date, row = await service.get_symbol_rs(symbol, asof)
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return SymbolMetricsResponse(
        asof_date=asof_date,
        row=ScreenerRowSchema.model_validate(row),
    )


@router.get("/browse", response_model=BrowseResponse)
async def browse_all(
    date: date | None = Query(None),
    view: str = Query(EXPLORE_VIEW_NSE),
    service: MarketDataService = Depends(get_market_data_service),
) -> BrowseResponse:
    explore_view = _normalize_explore_view(view)
    try:
        trading_date, sectors = await service.get_sector_summaries(date, view=explore_view)
        _, industries = await service.get_all_industries(date)
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return BrowseResponse(
        trading_date=trading_date,
        source=explore_view,
        view=explore_view,
        sectors=[SectorSummarySchema.model_validate(s) for s in sectors],
        industries=[IndustrySummarySchema.model_validate(i) for i in industries],
    )


@router.get("/movers", response_model=PulseResponse)
async def get_movers(
    limit: int = Query(50, ge=1, le=200),
    min_volume: int = Query(0, ge=0, description="Min traded volume filter"),
    date: date | None = Query(None, description="Trading date YYYY-MM-DD"),
    service: MarketDataService = Depends(get_market_data_service),
) -> PulseResponse:
    try:
        trading_date, breadth, gainers, losers = await service.get_pulse(
            date, limit, min_volume=min_volume
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return PulseResponse(
        trading_date=trading_date,
        min_volume=min_volume,
        breadth=MarketBreadthSchema(
            advancers=breadth.advancers,
            decliners=breadth.decliners,
            unchanged=breadth.unchanged,
            avg_change_pct=breadth.avg_change_pct,
        ),
        gainers=[MoverSchema.model_validate(m) for m in gainers],
        losers=[MoverSchema.model_validate(m) for m in losers],
    )


@router.get("/analytics/internals", response_model=InternalsResponse)
async def market_internals(
    universe: str = Query("nifty500", description="nifty50 · nifty500 · niftybank · all"),
    sessions: int = Query(126, ge=21, le=252),
    session=Depends(get_db_session),
) -> InternalsResponse:
    """A/D line, net bars, 52W highs/lows. MA% is confirmation only."""
    from app.application.services.market_breadth_service import MarketBreadthService

    async def compute() -> InternalsResponse:
        snap = await MarketBreadthService(session).snapshot(universe, sessions=sessions)
        return InternalsResponse(
            asof=snap.asof,
            universe=snap.universe,
            universe_n=snap.universe_n,
            formula=snap.formula,
            today=InternalsTodaySchema.model_validate(snap.today, from_attributes=True) if snap.today else None,
            ma_read=snap.ma_read,
            ma_lines=[MaBreadthLineSchema.model_validate(ln, from_attributes=True) for ln in snap.ma_lines],
            series=[InternalsDaySchema.model_validate(d, from_attributes=True) for d in snap.series],
        )

    return await cached(f"aether:v1:internals:{universe}:{sessions}", InternalsResponse, compute)


@router.get("/analytics/sector-rotation", response_model=SectorRotationResponse)
async def sector_rotation(
    window_sessions: int = Query(60, ge=10, le=756),
    momentum_sessions: int = Query(10, ge=3, le=60),
    trail_points: int = Query(15, ge=2, le=120, description="Sessions of trail history to return per group"),
    ema_periods: int = Query(14, ge=1, le=60, description="EMA smoothing periods for RS-Ratio; 1 = unsmoothed"),
    interval: str = Query("daily", description="daily · weekly · monthly bar resampling"),
    benchmark: str = Query("NIFTY500", description="Cap-segment/breadth benchmark code, e.g. NIFTY500"),
    level: str = Query("sector", description="sector (~22 NSE sectors) · industry (~58 Screener industries)"),
    session=Depends(get_db_session),
) -> SectorRotationResponse:
    """RRG-style: RS-Ratio / RS-Momentum / quadrant per NSE Sector (~22) or
    Screener industry (~58) vs a self-computed cap-segment equal-weight
    benchmark. See sector_rotation_service.py."""
    from app.application.services.sector_index_service import BENCHMARK_KEYS
    from app.application.services.sector_rotation_service import INTERVALS, LEVELS, SectorRotationService

    async def compute() -> SectorRotationResponse:
        result = await SectorRotationService(session).rotation(
            window_sessions=window_sessions,
            momentum_sessions=momentum_sessions,
            trail_points=trail_points,
            ema_periods=ema_periods,
            interval=interval,
            benchmark=benchmark,
            level=level,
        )
        return SectorRotationResponse(
            asof=result.asof,
            window_sessions=result.window_sessions,
            momentum_sessions=result.momentum_sessions,
            benchmark=result.benchmark,
            available_benchmarks=BENCHMARK_KEYS,
            level=result.level,
            available_levels=LEVELS,
            interval=interval if interval in INTERVALS else "daily",
            available_intervals=INTERVALS,
            formula=result.formula,
            sectors=[
                SectorRotationSchema(
                    sector=s.sector,
                    quadrant=s.quadrant,
                    rs_ratio=s.rs_ratio,
                    rs_momentum=s.rs_momentum,
                    member_count=s.member_count,
                    crossed=s.crossed,
                    trail=[
                        RotationPointSchema(
                            trading_date=p.trading_date, rs_ratio=p.rs_ratio, rs_momentum=p.rs_momentum
                        )
                        for p in s.trail
                    ],
                )
                for s in result.sectors
            ],
        )

    return await cached(
        f"aether:v1:rotation:{window_sessions}:{momentum_sessions}:{trail_points}:{ema_periods}:{interval}:{benchmark}:{level}",
        SectorRotationResponse,
        compute,
    )


@router.get("/analytics/sector-rotation/stocks", response_model=SectorRotationResponse)
async def sector_rotation_stocks(
    parent: str = Query(..., description="Sector or industry name to drill into"),
    parent_level: str = Query("sector", description="sector · industry — which taxonomy `parent` belongs to"),
    window_sessions: int = Query(60, ge=10, le=756),
    momentum_sessions: int = Query(10, ge=3, le=60),
    trail_points: int = Query(15, ge=2, le=120, description="Sessions of trail history to return per stock"),
    ema_periods: int = Query(14, ge=1, le=60, description="EMA smoothing periods for RS-Ratio; 1 = unsmoothed"),
    interval: str = Query("daily", description="daily · weekly · monthly bar resampling"),
    benchmark: str = Query("NIFTY500", description="Cap-segment/breadth benchmark code, e.g. NIFTY500"),
    session=Depends(get_db_session),
) -> SectorRotationResponse:
    """RRG-style drill-down: RS-Ratio / RS-Momentum per individual stock within
    one sector or industry, straight off daily_prices (no synthetic index)."""
    from app.application.services.sector_index_service import BENCHMARK_KEYS
    from app.application.services.sector_rotation_service import INTERVALS, LEVELS, SectorRotationService

    result = await SectorRotationService(session).rotation_stocks(
        parent=parent,
        parent_level=parent_level,
        window_sessions=window_sessions,
        trail_points=trail_points,
        ema_periods=ema_periods,
        interval=interval,
        momentum_sessions=momentum_sessions,
        benchmark=benchmark,
    )
    return SectorRotationResponse(
        asof=result.asof,
        window_sessions=result.window_sessions,
        momentum_sessions=result.momentum_sessions,
        benchmark=result.benchmark,
        available_benchmarks=BENCHMARK_KEYS,
        level=result.level,
        available_levels=LEVELS,
        interval=interval if interval in INTERVALS else "daily",
        available_intervals=INTERVALS,
        formula=result.formula,
        sectors=[
            SectorRotationSchema(
                sector=s.sector,
                quadrant=s.quadrant,
                rs_ratio=s.rs_ratio,
                rs_momentum=s.rs_momentum,
                member_count=s.member_count,
                crossed=s.crossed,
                trail=[
                    RotationPointSchema(
                        trading_date=p.trading_date, rs_ratio=p.rs_ratio, rs_momentum=p.rs_momentum
                    )
                    for p in s.trail
                ],
            )
            for s in result.sectors
        ],
    )


@router.get("/analytics/sector-overview", response_model=SectorOverviewResponse)
async def sector_overview(
    level: str = Query("sector", description="sector (~22 NSE sectors) · industry (~58 Screener industries)"),
    session=Depends(get_db_session),
) -> SectorOverviewResponse:
    """Sector Indices desk table: breadth, our own transparent volume-weighted
    conviction score, turnover + surge, sector RSI, sector median PE, and
    1D/5D/22D/66D returns per sector/industry. See sector_overview_service.py
    for the exact (disclosed) formulas."""
    from app.application.services.sector_overview_service import SectorOverviewService

    async def compute() -> SectorOverviewResponse:
        svc = SectorOverviewService(session)
        asof = await svc.latest_date(level if level in ("sector", "industry") else "sector")
        rows = await svc.overview(level=level)
        return SectorOverviewResponse(
            asof=asof,
            level=level if level in ("sector", "industry") else "sector",
            methodology=(
                "conviction_score = sum over the trailing window of (daily_return% x day's volume / "
                "window avg volume), per stock, summed across the sector's constituents -- rewards moves "
                "on above-average volume; flat/low-volume drift contributes ~0. 5D > 22D means recent "
                "activity is outpacing the trailing-month baseline (accelerating). breadth_5d = count of "
                "constituents up over the trailing 5 sessions. turnover_surge_pct = 5D avg turnover vs "
                "22D avg turnover, % change. avg_delivery_pct = mean NSE DELIV_PER across constituents "
                "with a print today. acc_dis_ab_pct = % of rated constituents (acc_dis_rated) whose our "
                "own A-E accumulation/distribution rating is A or B. pe_percentile = this sector's "
                "pe_median ranked against every other sector's pe_median in this same snapshot (0 = "
                "cheapest, 100 = most expensive) -- a cross-sectional read, not historical (we don't "
                "warehouse a PE time series per sector). Not a copy of any competitor's black-box score."
            ),
            sectors=[
                SectorOverviewRowSchema(
                    sector=r.sector,
                    member_count=r.member_count,
                    close=r.close,
                    chg_1d_pct=r.chg_1d_pct,
                    chg_5d_pct=r.chg_5d_pct,
                    chg_22d_pct=r.chg_22d_pct,
                    chg_66d_pct=r.chg_66d_pct,
                    rsi14=r.rsi14,
                    pe_median=r.pe_median,
                    avg_turnover_5d_cr=r.avg_turnover_5d_cr,
                    avg_turnover_22d_cr=r.avg_turnover_22d_cr,
                    turnover_surge_pct=r.turnover_surge_pct,
                    breadth_5d_up=r.breadth_5d_up,
                    breadth_5d_total=r.breadth_5d_total,
                    conviction_score_5d=r.conviction_score_5d,
                    conviction_score_22d=r.conviction_score_22d,
                    avg_delivery_pct=r.avg_delivery_pct,
                    acc_dis_ab_pct=r.acc_dis_ab_pct,
                    acc_dis_rated=r.acc_dis_rated,
                    pe_percentile=r.pe_percentile,
                )
                for r in rows
            ],
        )

    return await cached(f"aether:v1:overview:{level}", SectorOverviewResponse, compute)


@router.get("/analytics/business-cycle", response_model=BusinessCycleResponse)
async def business_cycle(
    benchmark: str = Query("NIFTY500", description="Cap-segment/breadth benchmark code, e.g. NIFTY500"),
    session=Depends(get_db_session),
) -> BusinessCycleResponse:
    """Business-cycle sector read: static Early/Mid/Late/Recession phase
    affinities (adapted from the published Fidelity Business Cycle Approach,
    config/business_cycle_map.csv) cross-referenced against which sectors are
    *currently* Leading/Improving in our real Sector Rotation data. Does not
    claim to know the true current phase of the Indian economy -- that would
    need real macro data (GDP/PMI/yield curve) this app doesn't ingest. See
    business_cycle_service.py."""
    from app.application.services.business_cycle_service import BusinessCycleService
    from app.application.services.sector_rotation_service import SectorRotationService

    result = await BusinessCycleService(SectorRotationService(session), session).read(benchmark=benchmark)
    return BusinessCycleResponse(
        asof=result.asof,
        benchmark=result.benchmark,
        dominant_phase=result.dominant_phase,
        phase_tally=result.phase_tally,
        leading_count=result.leading_count,
        unclassified_leading=result.unclassified_leading,
        sectors=[
            SectorCycleTagSchema(
                sector=t.sector, quadrant=t.quadrant, phases=t.phases, gics_analogue=t.gics_analogue
            )
            for t in result.sectors
        ],
        fii_net_cr=result.fii_net_cr,
        dii_net_cr=result.dii_net_cr,
        flow_days=result.flow_days,
        flow_asof=result.flow_asof,
        methodology=(
            "Static reference framework adapted from Fidelity's published Business Cycle Approach to "
            "Sector Investing (GICS sectors x Early/Mid/Late/Recession), mapped onto NSE's sector "
            "taxonomy via a disclosed GICS-analogue table. 'Dominant phase' is which phase label is most "
            "represented among sectors currently Leading/Improving in real Sector Rotation data -- a read "
            "on what the market's current leadership resembles, not a macro-economic phase determination. "
            "fii_net_cr/dii_net_cr = real NSE cash-tape net buy/sell, summed over the trailing flow_days "
            "sessions on file (up to 10) -- shown as context on whether real institutional money backs the "
            "current leadership, deliberately NOT folded into dominant_phase itself."
        ),
    )


@router.get("/analytics/ma-breadth", response_model=MaBreadthResponse)
async def ma_breadth(
    universe: str = Query("nifty500", description="nifty500 · all"),
    session=Depends(get_db_session),
) -> MaBreadthResponse:
    """% of names above their own EMA20/50 and SMA50/200. Not session Adv/Dec."""
    from app.application.services.ma_breadth_service import MaBreadthService

    snap = await MaBreadthService(session).snapshot(universe)
    return MaBreadthResponse(
        asof=snap.asof,
        universe=snap.universe,
        universe_n=snap.universe_n,
        read=snap.read,
        formula=snap.formula,
        lines=[MaBreadthLineSchema.model_validate(ln, from_attributes=True) for ln in snap.lines],
        sectors=[MaBreadthSectorSchema.model_validate(s, from_attributes=True) for s in snap.sectors],
    )


@router.get("/analytics/group-rank", response_model=GroupRankResponse)
async def group_rank(
    min_stocks: int = Query(5, ge=1, le=50),
    limit: int = Query(80, ge=1, le=200),
    leaders: int = Query(8, ge=1, le=25),
    min_market_cap_cr: float = Query(0.0, ge=0.0),
    date: date | None = Query(None),
    service: MarketDataService = Depends(get_market_data_service),
) -> GroupRankResponse:
    """6-month industry group rank — METHODOLOGY.md §3c. Not Pulse, not stock RS."""
    try:
        result = await service.get_group_ranks(
            date,
            min_stocks=min_stocks,
            limit=limit,
            leaders=leaders,
            min_market_cap_cr=min_market_cap_cr,
        )
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    n = len(result.industries)
    groups = [
        GroupRankRowSchema(
            rank=r.rank,
            industry=r.industry,
            sector=r.sector,
            median_return_pct=r.median_change_pct,
            stock_count=r.stock_count,
            group_count=n,
            leaders=[IndustryStockSchema.model_validate(s) for s in r.top_gainers],
        )
        for r in result.industries
    ]
    return GroupRankResponse(
        trading_date=result.asof,
        lookback_sessions=result.lookback_sessions,
        window="6m",
        min_stocks=min_stocks,
        formula=(
            "rank = 1 is best; score = median of member 6m returns; "
            "6m = (close_asof / close_126_sessions) - 1; min members = "
            f"{min_stocks}. Inspired by MarketSmith group rank (6m), not their curve-fit."
        ),
        groups=groups,
    )


@router.get("/analytics/group-rotation", response_model=GroupRotationResponse)
async def group_rotation(
    sort_window: str = Query("6m", description="1d · 1w · 1m · 3m · 6m · ytd"),
    min_stocks: int = Query(5, ge=1, le=50),
    min_market_cap_cr: float = Query(0.0, ge=0.0),
    min_avg_volume: int = Query(0, ge=0),
    min_rvol: float = Query(0.0, ge=0.0),
    sector: str | None = Query(None, description="Narrow to one NSE sector (~22)"),
    leaders: int = Query(8, ge=1, le=25),
    limit: int = Query(80, ge=1, le=200),
    session=Depends(get_db_session),
) -> GroupRotationResponse:
    """Rotation Groups: median 1D/1W/1M/3M/6M/YTD return + volume profile per
    Screener industry, built on the same per-stock computation the Scanner
    uses (ScannerService.universe_rows) -- see group_rotation_service.py."""
    from app.application.services.group_rotation_service import GroupRotationService

    async def compute() -> GroupRotationResponse:
        result = await GroupRotationService(session).rotation(
            sort_window=sort_window,
            min_stocks=min_stocks,
            min_market_cap_cr=min_market_cap_cr,
            min_avg_volume=min_avg_volume,
            min_rvol=min_rvol,
            sector=sector,
            leaders_n=leaders,
            limit=limit,
        )
        return GroupRotationResponse(
            asof=result.asof,
            sort_window=result.sort_window,
            group_count=result.group_count,
            formula=(
                "rank = 1 is best, ranked by the selected sort_window's median member return. "
                "All windows and the volume/RVOL block use the same per-stock computation the "
                "Scanner uses (adj_factor-correct close, 20D avg volume, RVOL) -- see "
                "group_rotation_service.py. ytd = close_asof vs close on the first trading day "
                "on/after Jan 1 of asof's year. conviction_score_5d/22d reuses Sector Indices' own "
                "volume-weighted formula verbatim (sum of daily_return% x day's volume / trailing-"
                "window avg volume, per stock, summed across the group) -- same definition, computed "
                "here at this table's own fine industry grouping rather than Sector Indices' coarser one."
            ),
            groups=[
                GroupRotationRowSchema(
                    rank=r.rank,
                    industry=r.industry,
                    sector=r.sector,
                    member_count=r.member_count,
                    chg_1d_pct=r.chg_1d_pct,
                    chg_1w_pct=r.chg_1w_pct,
                    chg_1m_pct=r.chg_1m_pct,
                    chg_3m_pct=r.chg_3m_pct,
                    chg_6m_pct=r.chg_6m_pct,
                    chg_ytd_pct=r.chg_ytd_pct,
                    median_volume=r.median_volume,
                    median_avg_volume_20d=r.median_avg_volume_20d,
                    median_rvol=r.median_rvol,
                    turnover_cr=r.turnover_cr,
                    avg_turnover_20d_cr=r.avg_turnover_20d_cr,
                    conviction_score_5d=r.conviction_score_5d,
                    conviction_score_22d=r.conviction_score_22d,
                    leaders=[IndustryStockSchema.model_validate(s, from_attributes=True) for s in r.leaders],
                )
                for r in result.rows
            ],
        )

    return await cached(
        f"aether:v1:group-rotation:{sort_window}:{min_stocks}:{min_market_cap_cr}:"
        f"{min_avg_volume}:{min_rvol}:{sector}:{leaders}:{limit}",
        GroupRotationResponse,
        compute,
    )


@router.get("/analytics/industry-day", response_model=IndustryDayResponse)
async def industry_day(
    window: str = Query("1d", description="1d | 1w | 1m (1/5/21 trading sessions)"),
    min_pct: float = Query(5.0, ge=0.0, le=100.0, description="Stock return threshold %"),
    rank_by: str = Query("hot", description="hot = % above threshold | median = group median"),
    min_stocks: int = Query(3, ge=1, le=50, description="Min qualifiers (hot) or members (median)"),
    limit: int = Query(40, ge=1, le=100),
    top: int = Query(8, ge=1, le=25, description="Top gainers/losers per industry"),
    min_volume: int = Query(0, ge=0),
    min_traded_value_cr: float = Query(
        0.0, ge=0.0, description="Min session traded value ₹ Cr (close×vol/1e7)"
    ),
    min_market_cap_cr: float = Query(
        0.0, ge=0.0, description="Min market cap ₹ Cr (Yahoo); excludes null mcap when > 0"
    ),
    date: date | None = Query(None),
    service: MarketDataService = Depends(get_market_data_service),
) -> IndustryDayResponse:
    """Industry pulse — hot breadth and/or median; METHODOLOGY.md §3."""

    async def compute() -> IndustryDayResponse:
        try:
            result = await service.get_industry_day(
                date,
                window=window,
                min_pct=min_pct,
                rank_by=rank_by,
                min_stocks=min_stocks,
                limit=limit,
                top_per_industry=top,
                min_volume=min_volume,
                min_traded_value_cr=min_traded_value_cr,
                min_market_cap_cr=min_market_cap_cr,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except NoMarketDataError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        lookback = result.lookback_sessions
        if lookback == 1:
            base = "%Δ=(close-prev_close)/prev_close*100"
        else:
            base = f"return=(close_asof/close_{lookback})-1"
        if rank_by.lower() == "hot":
            formula = (
                f"rank by hot_pct=% members with return≥{min_pct}; {base}; "
                f"bar length=max qualifier return; need ≥{min_stocks} qualifiers"
            )
        else:
            formula = f"rank by median member return; {base}; min members={min_stocks}"

        def _ind(r) -> IndustryDaySchema:
            return IndustryDaySchema(
                rank=r.rank,
                industry=r.industry,
                sector=r.sector,
                median_change_pct=r.median_change_pct,
                avg_change_pct=r.avg_change_pct,
                hot_pct=r.hot_pct,
                hot_count=r.hot_count,
                advancers=r.advancers,
                decliners=r.decliners,
                stock_count=r.stock_count,
                max_return_pct=r.max_return_pct,
                top_gainers=[IndustryStockSchema.model_validate(s) for s in r.top_gainers],
                top_losers=[IndustryStockSchema.model_validate(s) for s in r.top_losers],
                qualifiers=[IndustryStockSchema.model_validate(s) for s in r.qualifiers],
            )

        return IndustryDayResponse(
            trading_date=result.asof,
            window=window.lower(),
            lookback_sessions=lookback,
            min_pct=min_pct,
            rank_by=rank_by.lower(),
            formula=formula,
            min_stocks=min_stocks,
            min_volume=min_volume,
            min_traded_value_cr=min_traded_value_cr,
            min_market_cap_cr=min_market_cap_cr,
            industries=[_ind(r) for r in result.industries],
            overall_gainers=[IndustryStockSchema.model_validate(s) for s in result.overall_gainers],
            overall_losers=[IndustryStockSchema.model_validate(s) for s in result.overall_losers],
        )

    return await cached(
        f"aether:v1:industry-day:{window}:{min_pct}:{rank_by}:{min_stocks}:{limit}:{top}:{min_volume}:{min_traded_value_cr}:{min_market_cap_cr}:{date}",
        IndustryDayResponse,
        compute,
    )


@router.get("/industry", response_model=IndustryResponse)
async def get_industry(
    threshold: float = Query(5.0, ge=0.5, le=50),
    min_stocks: int = Query(3, ge=1, le=50),
    date: date | None = Query(None),
    service: MarketDataService = Depends(get_market_data_service),
) -> IndustryResponse:
    try:
        trading_date, groups = await service.get_industry(date, threshold, min_stocks)
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return IndustryResponse(
        trading_date=trading_date,
        threshold=threshold,
        min_stocks=min_stocks,
        groups=[
            IndustryGroupSchema(
                industry=g.industry,
                avg_change_pct=g.avg_change_pct,
                stock_count=g.stock_count,
                stocks=[IndustryStockSchema.model_validate(s) for s in g.stocks],
            )
            for g in groups
        ],
    )


@router.get("/sectors", response_model=SectorsResponse)
async def get_sectors(
    date: date | None = Query(None),
    service: MarketDataService = Depends(get_market_data_service),
) -> SectorsResponse:
    try:
        trading_date, sectors = await service.get_sectors(date)
    except NoMarketDataError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return SectorsResponse(
        trading_date=trading_date,
        sectors=[
            SectorRowSchema(
                sector=s.sector,
                avg_change_pct=s.avg_change_pct,
                advancers=s.advancers,
                decliners=s.decliners,
                total=s.total,
                top_stocks=[IndustryStockSchema.model_validate(t) for t in s.top_stocks],
            )
            for s in sectors
        ],
    )


@router.get("/meta/last-sync", response_model=SyncMetaResponse)
async def get_last_sync(
    service: MarketDataService = Depends(get_market_data_service),
) -> SyncMetaResponse:
    run = await service.get_sync_meta()
    if not run or not run.finished_at:
        return SyncMetaResponse(job_type="eod_prices", status="never_run")
    return SyncMetaResponse(
        job_type=run.job_type,
        last_sync_at=run.finished_at.date(),
        records_processed=run.records_processed,
        status=run.status,
    )


_JOB_LABELS = (
    ("eod_prices", "EOD"),
    ("daily_metrics", "RS"),
    ("nse_results", "NSE"),
    ("yahoo_fundamentals", "Mcap"),
    ("yahoo_statements", "Yahoo"),
)


@router.get("/meta/data-health")
async def get_data_health(session=Depends(get_db_session)) -> dict:
    """What each data source last produced; problems = sources that went quiet."""
    from app.application.services.data_health import data_health

    return await data_health(session)


@router.get("/meta/jobs", response_model=SyncJobsResponse)
async def get_sync_jobs(
    service: MarketDataService = Depends(get_market_data_service),
) -> SyncJobsResponse:
    from app.core.config import settings

    types = [j for j, _ in _JOB_LABELS]
    runs = await service.get_sync_jobs(types)
    jobs: list[SyncJobSchema] = []
    for (job_type, label), run in zip(_JOB_LABELS, runs, strict=True):
        if not run:
            jobs.append(SyncJobSchema(job_type=job_type, label=label, status="never"))
            continue
        jobs.append(
            SyncJobSchema(
                job_type=job_type,
                label=label,
                status=run.status,
                last_sync_at=run.finished_at or run.started_at,
                records_processed=run.records_processed,
            )
        )
    return SyncJobsResponse(scheduler_enabled=settings.scheduler_enabled, jobs=jobs)


# Every job_type the scheduler actually creates sync_runs for (kept in sync
# with app/application/scheduler.py + the ingest services it calls) --
# unlike _JOB_LABELS above (a curated subset for the small header stamp),
# this admin view shows everything, including failures, so a broken job
# doesn't stay invisible just because it wasn't on the original shortlist.
_ALL_JOB_LABELS = (
    ("eod_prices", "EOD Prices"),
    ("sector_map", "Sector Map"),
    ("universe", "Universe Sync"),
    ("daily_metrics", "Daily Metrics (RS)"),
    ("yahoo_fundamentals", "Yahoo Mcap"),
    ("yahoo_statements", "Yahoo Statements"),
    ("nse_results", "NSE Results (XBRL)"),
    ("bse_results", "BSE Results"),
    ("stock_events", "Stock events"),
    ("nse_catalysts", "NSE catalysts"),
    ("news", "News headlines"),
    ("nse_indices", "NSE Indices"),
    ("nse_deals", "Bulk/Block Deals"),
    ("nse_docs", "Corp Documents"),
    ("nse_fii", "FII/DII (cash)"),
    ("corp_actions", "Corp Actions"),
    ("nse_delivery", "Delivery %"),
    ("nse_issued", "Issued Shares"),
    ("nse_fno", "F&O OI"),
    ("nse_shp", "Shareholding Pattern"),
    ("nse_universe", "NSE Universe"),
    ("nse_board_meetings", "Board Meetings"),
    ("nse_fno_ban", "F&O Ban List"),
    ("sector_index", "Sector Indices"),
    ("nse_insider_trading", "Insider Trading"),
)


@router.get("/meta/me", response_model=MeResponse)
async def get_me(user_id: str = Depends(get_current_user_id)) -> MeResponse:
    from app.core.config import settings

    return MeResponse(user_id=user_id, is_admin=user_id in settings.admin_user_id_set)


@router.get("/meta/jobs/detail", response_model=SyncJobsDetailResponse)
async def get_sync_jobs_detail(
    service: MarketDataService = Depends(get_market_data_service),
    _user_id: str = Depends(require_admin),
) -> SyncJobsDetailResponse:
    from app.core.config import settings

    types = [j for j, _ in _ALL_JOB_LABELS]
    runs = await service.get_sync_jobs(types)
    jobs: list[SyncJobDetailSchema] = []
    for (job_type, label), run in zip(_ALL_JOB_LABELS, runs, strict=True):
        if not run:
            jobs.append(SyncJobDetailSchema(job_type=job_type, label=label, status="never"))
            continue
        jobs.append(
            SyncJobDetailSchema(
                job_type=job_type,
                label=label,
                status=run.status,
                started_at=run.started_at,
                finished_at=run.finished_at,
                records_processed=run.records_processed,
                error_message=run.error_message,
            )
        )
    return SyncJobsDetailResponse(scheduler_enabled=settings.scheduler_enabled, jobs=jobs)


def _api_key_schema(r: ApiKeyRecord) -> ApiKeySchema:
    return ApiKeySchema(
        id=r.id,
        key_prefix=r.key_prefix,
        label=r.label,
        scopes=list(r.scopes),
        rate_limit_per_minute=r.rate_limit_per_minute,
        created_at=r.created_at,
        last_used_at=r.last_used_at,
        revoked_at=r.revoked_at,
    )


@router.post("/admin/api-keys", response_model=ApiKeyCreatedResponse)
async def create_api_key(
    body: ApiKeyCreateRequest,
    user_id: str = Depends(require_admin),
    service: ApiKeyService = Depends(get_api_key_service),
) -> ApiKeyCreatedResponse:
    record, raw_key = await service.create(
        owner_user_id=user_id,
        label=body.label,
        scopes=body.scopes,
        rate_limit_per_minute=body.rate_limit_per_minute,
    )
    return ApiKeyCreatedResponse(key=_api_key_schema(record), raw_key=raw_key)


@router.get("/admin/api-keys", response_model=ApiKeyListResponse)
async def list_api_keys(
    user_id: str = Depends(require_admin),
    service: ApiKeyService = Depends(get_api_key_service),
) -> ApiKeyListResponse:
    records = await service.list_for_owner(user_id)
    return ApiKeyListResponse(keys=[_api_key_schema(r) for r in records])


@router.delete("/admin/api-keys/{key_id}")
async def revoke_api_key(
    key_id: str,
    user_id: str = Depends(require_admin),
    service: ApiKeyService = Depends(get_api_key_service),
) -> dict:
    ok = await service.revoke(key_id, owner_user_id=user_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Key not found")
    return {"revoked": True}


@router.get("/external/ping")
async def external_ping(key: ApiKeyRecord = Depends(require_api_key)) -> dict:
    """Proves the API-key layer end-to-end. First real external-facing route."""
    return {"ok": True, "label": key.label, "scopes": list(key.scopes)}


@router.get("/earnings/calendar", response_model=EarningsCalendarResponse)
async def get_earnings_calendar(
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    session=Depends(get_db_session),
) -> EarningsCalendarResponse:
    from app.application.services.earnings_calendar_service import EarningsCalendarService

    today = date.today()
    start = date_from or today.replace(day=1)
    if date_to:
        end = date_to
    elif start.month == 12:
        end = date(start.year + 1, 1, 1) - timedelta(days=1)
    else:
        end = date(start.year, start.month + 1, 1) - timedelta(days=1)

    async def compute() -> EarningsCalendarResponse:
        cal = await EarningsCalendarService(session).calendar(start, end)
        return EarningsCalendarResponse(
            date_from=cal.date_from,
            date_to=cal.date_to,
            formula=cal.formula,
            counts=cal.counts,
            events=[
                EarningsEventSchema(
                    symbol=e.symbol,
                    name=e.name,
                    broadcast_date=e.broadcast_date,
                    broadcast_at=e.broadcast_at.isoformat() if e.broadcast_at else None,
                    period_end=e.period_end,
                    fiscal_quarter=e.fiscal_quarter,
                    sector=e.sector,
                    industry=e.industry,
                    market_cap_cr=e.market_cap_cr,
                    sales_cr=e.sales_cr,
                    operating_profit_cr=e.operating_profit_cr,
                    pat_cr=e.pat_cr,
                    eps_basic=e.eps_basic,
                    opm_pct=e.opm_pct,
                    sales_yoy=e.sales_yoy,
                    pat_yoy=e.pat_yoy,
                    eps_yoy=e.eps_yoy,
                    sales_qoq=e.sales_qoq,
                    pat_qoq=e.pat_qoq,
                    opm_yoy_pp=e.opm_yoy_pp,
                    quality=e.quality,
                    source=e.source,
                    status=e.status,
                    rs_rating=e.rs_rating,
                    pct_from_52w_high=e.pct_from_52w_high,
                    delivery_pct=e.delivery_pct,
                )
                for e in cal.events
            ],
        )

    return await cached(f"aether:v1:earnings:{start}:{end}", EarningsCalendarResponse, compute)


@router.post("/earnings/ingest", response_model=EarningsIngestResponse)
async def post_earnings_ingest(
    days: int = Query(7, ge=1, le=90),
    limit: int | None = Query(None, ge=1, le=500),
    session=Depends(get_db_session),
    _user_id: str = Depends(require_admin),
) -> EarningsIngestResponse:
    from app.application.services.nse_results_service import NseResultsService
    from app.infrastructure.persistence.repositories import (
        SqlAlchemyFundamentalsPeriodRepository,
        SqlAlchemyNseFilingRepository,
        SqlAlchemySymbolRepository,
        SqlAlchemySyncRunRepository,
    )

    svc = NseResultsService(
        session=session,
        symbols=SqlAlchemySymbolRepository(session),
        periods=SqlAlchemyFundamentalsPeriodRepository(session),
        filings=SqlAlchemyNseFilingRepository(session),
        sync_runs=SqlAlchemySyncRunRepository(session),
        delay_s=0.25,
    )
    since = date.today() - timedelta(days=days)
    result = await svc.ingest(since=since, limit=limit, force=False)
    return EarningsIngestResponse(
        listed=result.listed,
        new_filings=result.new_filings,
        upserted=result.upserted,
        skipped_unknown=result.skipped_unknown,
        failed=result.failed,
    )


@router.get("/stocks/search", response_model=StockSearchResponse)
async def search_stocks(
    q: str = Query("", min_length=0, max_length=40),
    session=Depends(get_db_session),
) -> StockSearchResponse:
    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    hits = await SqlAlchemySymbolRepository(session).search(q, limit=12)
    return StockSearchResponse(
        q=q,
        hits=[StockHitSchema(symbol=s.symbol, name=s.name) for s in hits],
    )


def _period_schema(p) -> StatementPeriodSchema:
    return StatementPeriodSchema(
        period_end=p.period_end,
        period_type=p.period_type,
        fiscal_quarter=p.fiscal_quarter,
        source=p.source,
        sales_cr=p.sales_cr,
        operating_profit_cr=p.operating_profit_cr,
        opm_pct=p.opm_pct,
        ebit_cr=p.ebit_cr,
        ebitda_cr=p.ebitda_cr,
        pat_cr=p.pat_cr,
        eps_basic=p.eps_basic,
        equity_cr=p.equity_cr,
        total_debt_cr=p.total_debt_cr,
        total_assets_cr=p.total_assets_cr,
        cash_cr=p.cash_cr,
        cfo_cr=p.cfo_cr,
        capex_cr=p.capex_cr,
        fcf_cr=p.fcf_cr,
    )


@router.get("/stocks/{symbol}", response_model=StockDossierResponse)
async def get_stock_dossier(
    symbol: str,
    session=Depends(get_db_session),
) -> StockDossierResponse:
    from app.application.services.stock_dossier_service import StockDossierService
    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    row = await SqlAlchemySymbolRepository(session).get_by_symbol(symbol)
    if row is None:
        raise HTTPException(status_code=404, detail=f"{symbol.upper()} not in NSE universe")
    d = await StockDossierService(session).get(row)
    return StockDossierResponse(
        symbol=d.symbol,
        name=d.name,
        isin=d.isin,
        sector=d.sector,
        industry=d.industry,
        trading_date=d.trading_date,
        close=d.close,
        change_pct=d.change_pct,
        volume=d.volume,
        delivery_pct=d.delivery_pct,
        high_52w=d.high_52w,
        low_52w=d.low_52w,
        pct_from_52w_high=d.pct_from_52w_high,
        market_cap_cr=d.market_cap_cr,
        mcap_divergence_pct=d.mcap_divergence_pct,
        trailing_pe=d.trailing_pe,
        price_to_book=d.price_to_book,
        dividend_yield=d.dividend_yield,
        beta=d.beta,
        book_value=d.book_value,
        rs_rating=d.rs_rating,
        acc_dis=d.acc_dis,
        acc_dis_ratio=d.acc_dis_ratio,
        sma_50=d.sma_50,
        sma_200=d.sma_200,
        above_sma50=d.above_sma50,
        above_sma200=d.above_sma200,
        peer_rank=d.peer_rank,
        peer_count=d.peer_count,
        held_insiders_pct=d.held_insiders_pct,
        held_institutions_pct=d.held_institutions_pct,
        shp_period_end=d.shp_period_end,
        shp_promoter_pct=d.shp_promoter_pct,
        shp_promoter_pledge_pct=d.shp_promoter_pledge_pct,
        shp_fii_pct=d.shp_fii_pct,
        shp_dii_pct=d.shp_dii_pct,
        shp_public_pct=d.shp_public_pct,
        shp_prior_period_end=d.shp_prior_period_end,
        shp_promoter_qoq_pp=d.shp_promoter_qoq_pp,
        shp_fii_qoq_pp=d.shp_fii_qoq_pp,
        shp_dii_qoq_pp=d.shp_dii_qoq_pp,
        shp_fii_holder_count=d.shp_fii_holder_count,
        shp_dii_holder_count=d.shp_dii_holder_count,
        is_fno=d.is_fno,
        fno_futures_oi=d.fno_futures_oi,
        fno_options_oi=d.fno_options_oi,
        fno_total_oi=d.fno_total_oi,
        fno_futures_oi_chg=d.fno_futures_oi_chg,
        fno_call_oi=d.fno_call_oi,
        fno_put_oi=d.fno_put_oi,
        fno_pcr=d.fno_pcr,
        fno_in_ban=d.fno_in_ban,
        fno_rollover_pct=d.fno_rollover_pct,
        fno_max_pain_strike=d.fno_max_pain_strike,
        fno_max_pain_expiry=d.fno_max_pain_expiry,
        nse_sector=d.nse_sector,
        cycle_phases=d.cycle_phases,
        cycle_gics_analogue=d.cycle_gics_analogue,
        rotation_quadrant=d.rotation_quadrant,
        rotation_rs_ratio=d.rotation_rs_ratio,
        rotation_rs_momentum=d.rotation_rs_momentum,
        fuel=d.fuel,
        shariah=d.shariah,
        fundamentals_read=d.fundamentals_read,
        concall=d.concall,
        setups=d.setups,
        next_board_meeting_date=d.next_board_meeting_date,
        next_board_meeting_purpose=d.next_board_meeting_purpose,
        insider_buy_value_90d=d.insider_buy_value_90d,
        insider_sell_value_90d=d.insider_sell_value_90d,
        insider_net_value_90d=d.insider_net_value_90d,
        insider_buyer_count_90d=d.insider_buyer_count_90d,
        insider_seller_count_90d=d.insider_seller_count_90d,
        insider_last_date=d.insider_last_date,
        insider_last_transaction_type=d.insider_last_transaction_type,
        insider_last_person_category=d.insider_last_person_category,
        insider_last_acquirer_name=d.insider_last_acquirer_name,
        insider_cluster_count_15d=d.insider_cluster_count_15d,
        insider_recent=[
            InsiderTradeSchema(
                intimation_date=r.intimation_date,
                acquirer_name=r.acquirer_name,
                person_category=r.person_category,
                transaction_type=r.transaction_type,
                acq_mode=r.acq_mode,
                security_quantity=r.security_quantity,
                security_value=r.security_value,
            )
            for r in d.insider_recent
        ],
        quarters=[_period_schema(p) for p in d.quarters],
        annuals=[_period_schema(p) for p in d.annuals],
        ttm=_period_schema(d.ttm) if d.ttm else None,
        sales_growth=GrowthBoxSchema.model_validate(d.sales_growth) if d.sales_growth else None,
        profit_growth=GrowthBoxSchema.model_validate(d.profit_growth) if d.profit_growth else None,
        price_cagr=GrowthBoxSchema.model_validate(d.price_cagr) if d.price_cagr else None,
        roce_last=d.roce_last,
        roe_last=d.roe_last,
        de_last=d.de_last,
        note=d.note,
    )


@router.get("/stocks/{symbol}/timeline", response_model=StockTimelineResponse)
async def get_stock_timeline(
    symbol: str,
    days: int = Query(365, ge=30, le=2500),
    session=Depends(get_db_session),
) -> StockTimelineResponse:
    from app.application.services.stock_timeline_service import StockTimelineService
    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    row = await SqlAlchemySymbolRepository(session).get_by_symbol(symbol)
    if row is None:
        raise HTTPException(status_code=404, detail=f"{symbol.upper()} not in NSE universe")
    events = await StockTimelineService(session).get(row.id, row.symbol, days=days)
    return StockTimelineResponse(symbol=row.symbol, days=days, events=events)


@router.get("/stocks/{symbol}/signal-history", response_model=SignalHistoryResponse)
async def get_stock_signal_history(
    symbol: str,
    sessions: int = Query(252, ge=20, le=2000),
    session=Depends(get_db_session),
) -> SignalHistoryResponse:
    from sqlalchemy import text as sql_text

    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    row = await SqlAlchemySymbolRepository(session).get_by_symbol(symbol)
    if row is None:
        raise HTTPException(status_code=404, detail=f"{symbol.upper()} not in NSE universe")
    points = (
        await session.execute(
            sql_text(
                "SELECT d, rs, rs_1m FROM (SELECT d, rs, rs_1m FROM signal_history "
                "WHERE symbol_id = :sid ORDER BY d DESC LIMIT :n) t ORDER BY d"
            ),
            {"sid": row.id, "n": sessions},
        )
    ).all()
    return SignalHistoryResponse(
        symbol=row.symbol, points=[{"d": p.d, "rs": p.rs, "rs_1m": p.rs_1m} for p in points]
    )


@router.get("/analytics/signal-studies", response_model=SignalStudiesResponse)
async def get_signal_studies(
    years: int = Query(3, ge=1, le=7),
    session=Depends(get_db_session),
) -> SignalStudiesResponse:
    from app.application.services.signal_study_service import SignalStudyService

    return SignalStudiesResponse(**await SignalStudyService(session).get(years=years))


@router.get("/analytics/combo-study", response_model=ComboStudyResponse)
async def get_combo_study(session=Depends(get_db_session)) -> ComboStudyResponse:
    from sqlalchemy import text as sql_text

    row = (
        await session.execute(
            sql_text("SELECT payload, computed_at FROM study_cache WHERE key = 'combo_study'")
        )
    ).first()
    if row is None:
        return ComboStudyResponse()
    return ComboStudyResponse(computed_at=row.computed_at, **row.payload)


@router.get("/shariah/symbols", response_model=ShariahSymbolsResponse)
async def get_shariah_symbols(session=Depends(get_db_session)) -> ShariahSymbolsResponse:
    from sqlalchemy import text as sql_text

    rows = (
        await session.execute(
            sql_text(
                "SELECT s.symbol, x.tasis_status, x.aaoifi_status "
                "FROM shariah_screen x JOIN symbols s ON s.id = x.symbol_id"
            )
        )
    ).all()
    return ShariahSymbolsResponse(
        count=len(rows),
        symbols={r.symbol: r.tasis_status[0] + r.aaoifi_status[0] for r in rows},
        methodology=(
            "TASIS (Nifty Shariah indices): debt <= 25% of total assets; interest income + 7.5% "
            "of interest-based investments <= 3% of total income; receivables + cash <= 90% of "
            "total assets. AAOIFI Standard 21: debt < 30% of market cap; cash + interest-bearing "
            "securities < 30% of market cap; interest income < 5% of total income. Business "
            "screen per TASIS. Latest annual statement; a missing input is doubtful, never compliant. "
            "A screening aid, not a fatwa."
        ),
    )


@router.get("/analytics/burst-monitor", response_model=BurstMonitorResponse)
async def get_burst_monitor(
    sessions: int = Query(30, ge=10, le=120),
    min_mcap_cr: float = Query(500, ge=0),
    limit: int = Query(15, ge=1, le=60),
    session=Depends(get_db_session),
) -> BurstMonitorResponse:
    from app.application.services.burst_monitor_service import BurstMonitorService

    data = await BurstMonitorService(session).get(
        sessions=sessions, min_mcap_cr=min_mcap_cr, limit=limit
    )
    try:
        from app.news_plugs.queries import stories_for_symbols

        stories = await stories_for_symbols(session, [m["symbol"] for m in data.get("movers", [])], days=4)
        for m in data.get("movers", []):
            m["story"] = stories.get(m["symbol"])
    except Exception:  # noqa: BLE001 -- the movers still show without the news engine
        await session.rollback()
    return BurstMonitorResponse(**data)


@router.get("/stocks/{symbol}/rs-line", response_model=RsLineResponse)
async def get_rs_line(
    symbol: str,
    sessions: int = Query(126, ge=21, le=252),
    index: str = Query("NIFTY50", min_length=2, max_length=64),
    session=Depends(get_db_session),
) -> RsLineResponse:
    from app.application.services.rs_line_service import RsLineService
    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    row = await SqlAlchemySymbolRepository(session).get_by_symbol(symbol)
    if row is None:
        raise HTTPException(status_code=404, detail=f"{symbol.upper()} not in NSE universe")
    series = await RsLineService(session).series(
        row.id, row.symbol, sessions=sessions, index_code=index
    )
    return RsLineResponse(
        symbol=series.symbol,
        index_code=series.index_code,
        index_name=series.index_name,
        formula=series.formula,
        rising=series.rising,
        points=[RsLinePointSchema.model_validate(p, from_attributes=True) for p in series.points],
        indices=[{"code": c, "name": n} for c, n in series.indices],
    )


@router.get("/stocks/{symbol}/price-history", response_model=PriceHistoryResponse)
async def get_price_history(
    symbol: str,
    sessions: int = Query(252, ge=30, le=1000),
    session=Depends(get_db_session),
) -> PriceHistoryResponse:
    from app.application.services.price_history_service import PriceHistoryService
    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    row = await SqlAlchemySymbolRepository(session).get_by_symbol(symbol)
    if row is None:
        raise HTTPException(status_code=404, detail=f"{symbol.upper()} not in NSE universe")
    hist = await PriceHistoryService(session).series(row.id, row.symbol, sessions=sessions)
    return PriceHistoryResponse(
        symbol=row.symbol,
        points=[PricePointSchema.model_validate(p, from_attributes=True) for p in hist.points],
        week52_high=hist.week52_high,
        week52_low=hist.week52_low,
        earnings=[EarningsMarkerSchema.model_validate(e, from_attributes=True) for e in hist.earnings],
        corp_actions=[CorpActionMarkerSchema.model_validate(c, from_attributes=True) for c in hist.corp_actions],
        hve=HighestVolumeMarkerSchema.model_validate(hist.hve, from_attributes=True) if hist.hve else None,
        hvy=HighestVolumeMarkerSchema.model_validate(hist.hvy, from_attributes=True) if hist.hvy else None,
        hvq=HighestVolumeMarkerSchema.model_validate(hist.hvq, from_attributes=True) if hist.hvq else None,
    )


@router.get("/stocks/{symbol}/quarterly-snapshot", response_model=QuarterlySnapshotResponse)
async def get_quarterly_snapshot(
    symbol: str,
    quarters: int = Query(5, ge=1, le=12),
    session=Depends(get_db_session),
) -> QuarterlySnapshotResponse:
    from app.application.services.quarterly_snapshot_service import QuarterlySnapshotService
    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    row = await SqlAlchemySymbolRepository(session).get_by_symbol(symbol)
    if row is None:
        raise HTTPException(status_code=404, detail=f"{symbol.upper()} not in NSE universe")
    snap = await QuarterlySnapshotService(session).get(row.id, row.symbol, quarters=quarters)
    return QuarterlySnapshotResponse(
        symbol=snap.symbol,
        sector=snap.sector,
        industry=snap.industry,
        market_cap_cr=snap.market_cap_cr,
        rs_rating=snap.rs_rating,
        free_float_pct=snap.free_float_pct,
        rows=[QuarterlySnapshotRowSchema.model_validate(r, from_attributes=True) for r in snap.rows],
    )


@router.get("/stocks/{symbol}/peers", response_model=PeersResponse)
async def get_peers(
    symbol: str,
    limit: int = Query(8, ge=1, le=20),
    session=Depends(get_db_session),
) -> PeersResponse:
    from app.application.services.peers_service import PeersService
    from app.infrastructure.persistence.repositories import SqlAlchemySymbolRepository

    row = await SqlAlchemySymbolRepository(session).get_by_symbol(symbol)
    if row is None:
        raise HTTPException(status_code=404, detail=f"{symbol.upper()} not in NSE universe")
    result = await PeersService(session).get(row.id, limit=limit)
    return PeersResponse(
        industry=result.industry,
        peers=[PeerRowSchema.model_validate(p, from_attributes=True) for p in result.peers],
    )


@router.get("/analytics/shortlist")
async def get_shortlist(session=Depends(get_db_session)) -> dict:
    """The tested leader-near-high setup, ranked and split into ready / moving / late."""
    from app.application.services.shortlist_service import ShortlistService

    return await ShortlistService(session).get()


@router.get("/scanner/taxonomy", response_model=ScanTaxonomyResponse)
async def scanner_taxonomy(session=Depends(get_db_session)) -> ScanTaxonomyResponse:
    from app.application.services.scanner_service import ScannerService

    sectors, pairs = await ScannerService(session).taxonomy()
    return ScanTaxonomyResponse(
        sectors=sectors,
        industries=[{"industry": i, "sector": s} for i, s in pairs],
    )


@router.post("/scanner/run", response_model=ScanRunResponse)
async def run_scanner(
    body: ScanRunRequest,
    session=Depends(get_db_session),
) -> ScanRunResponse:
    from app.application.services.scanner_service import ScanClause, ScanGroup, ScannerService

    raw = body.groups
    if not raw:
        raw = [ScanGroupSchema(mode="all", clauses=body.clauses)]
    groups = [
        ScanGroup(
            mode="any" if g.mode == "any" else "all",
            clauses=[ScanClause(id=c.id, value=c.value) for c in g.clauses],
        )
        for g in raw
    ]
    try:
        result = await ScannerService(session).run(
            groups,
            limit=body.limit,
            index=body.index,
            compare_sessions_back=body.compare_sessions_back,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return ScanRunResponse(
        asof=result.asof,
        universe=result.universe,
        hit_count=result.hit_count,
        shown=result.shown,
        windows=result.windows,
        sectors=[ScanSliceSchema.model_validate(s, from_attributes=True) for s in result.sectors],
        industries=[ScanSliceSchema.model_validate(s, from_attributes=True) for s in result.industries],
        rows=[ScanHitSchema.model_validate(r, from_attributes=True) for r in result.rows],
        compare_asof=result.compare_asof,
        entered=[ScanHitSchema.model_validate(r, from_attributes=True) for r in result.entered],
    )


def _index_svc(session):
    from app.application.services.index_ingest_service import IndexIngestService
    from app.infrastructure.persistence.repositories import (
        SqlAlchemySymbolRepository,
        SqlAlchemySyncRunRepository,
    )

    return IndexIngestService(
        session,
        SqlAlchemySymbolRepository(session),
        SqlAlchemySyncRunRepository(session),
    )


@router.get("/indices", response_model=IndexTapeResponse)
async def list_indices(
    kind: str = Query("all", description="all · broad · sectoral · thematic · vol · rates · other"),
    window: str = Query("1d", description="1d · 1w · 1m · 3m · 6m · ytd — sort key"),
    session=Depends(get_db_session),
) -> IndexTapeResponse:
    async def compute() -> IndexTapeResponse:
        asof, rows = await _index_svc(session).tape(kind=kind, window=window)
        return IndexTapeResponse(
            asof=asof,
            window=window,
            kind=kind,
            rows=[IndexTapeRowSchema.model_validate(r, from_attributes=True) for r in rows],
        )

    return await cached(f"aether:v1:indices:{kind}:{window}", IndexTapeResponse, compute)


@router.get("/indices/universes", response_model=IndexUniversesResponse)
async def list_index_universes(session=Depends(get_db_session)) -> IndexUniversesResponse:
    rows = await _index_svc(session).listed_universes()
    return IndexUniversesResponse(
        universes=[IndexUniverseSchema(code=c, name=n, members=k) for c, n, k in rows]
    )


@router.get("/indices/{code}/members", response_model=IndexMembersResponse)
async def list_index_members(code: str, session=Depends(get_db_session)) -> IndexMembersResponse:
    asof, members = await _index_svc(session).members(code)
    return IndexMembersResponse(
        code=code.upper(),
        asof=asof,
        members=[IndexMemberSchema.model_validate(m, from_attributes=True) for m in members],
    )


@router.post("/indices/ingest", response_model=IndexIngestResponse)
async def post_indices_ingest(
    days: int = Query(21, ge=1, le=120),
    members: bool = Query(True),
    session=Depends(get_db_session),
    _user_id: str = Depends(require_admin),
) -> IndexIngestResponse:
    from app.application.services.index_ingest_service import default_index_window

    from_date, to_date = default_index_window(calendar_days=days)
    result = await _index_svc(session).ingest(from_date, to_date, members=members)
    return IndexIngestResponse(
        from_date=result.from_date,
        to_date=result.to_date,
        sessions=result.sessions,
        closes=result.closes,
        members=result.members,
        unmatched=result.unmatched,
    )


def _deals_svc(session):
    from app.application.services.nse_deals_service import NseDealsService
    from app.infrastructure.persistence.repositories import (
        SqlAlchemySymbolRepository,
        SqlAlchemySyncRunRepository,
    )

    return NseDealsService(session, SqlAlchemySymbolRepository(session), SqlAlchemySyncRunRepository(session))


def _docs_svc(session):
    from app.application.services.nse_documents_service import NseDocumentsService
    from app.infrastructure.persistence.repositories import (
        SqlAlchemySymbolRepository,
        SqlAlchemySyncRunRepository,
    )

    return NseDocumentsService(
        session, SqlAlchemySymbolRepository(session), SqlAlchemySyncRunRepository(session)
    )


def _fii_svc(session):
    from app.application.services.fii_flow_service import FiiFlowService
    from app.infrastructure.persistence.repositories import SqlAlchemySyncRunRepository

    return FiiFlowService(session, SqlAlchemySyncRunRepository(session))


@router.get("/deals", response_model=DealsResponse)
async def get_deals(
    trade_date: date | None = Query(None),
    kind: str = Query("all"),
    symbol: str | None = Query(None),
    hide_hft: bool = Query(False),
    limit: int = Query(400, ge=20, le=1000),
    session=Depends(get_db_session),
) -> DealsResponse:
    async def compute() -> DealsResponse:
        tape = await _deals_svc(session).tape(
            trade_date=trade_date, kind=kind, symbol=symbol, hide_hft=hide_hft, limit=limit
        )
        return DealsResponse(
            asof=tape.asof,
            formula=tape.formula,
            buy_cr=tape.buy_cr,
            sell_cr=tape.sell_cr,
            net_cr=tape.net_cr,
            rows=[DealRowSchema.model_validate(r, from_attributes=True) for r in tape.rows],
        )

    return await cached(
        f"aether:v1:deals:{trade_date}:{kind}:{symbol}:{hide_hft}:{limit}",
        DealsResponse,
        compute,
    )


@router.post("/deals/ingest", response_model=DealsIngestResponse)
async def post_deals_ingest(
    session=Depends(get_db_session), _user_id: str = Depends(require_admin)
) -> DealsIngestResponse:
    r = await _deals_svc(session).ingest()
    return DealsIngestResponse(upserted=r.upserted, asof=r.asof)


@router.get("/documents", response_model=DocumentsResponse)
async def get_documents(
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    kind: str | None = Query(None),
    symbol: str | None = Query(None),
    limit: int = Query(300, ge=1, le=800),
    session=Depends(get_db_session),
) -> DocumentsResponse:
    rows = await _docs_svc(session).list(
        date_from=date_from, date_to=date_to, kind=kind, symbol=symbol, limit=limit
    )
    return DocumentsResponse(
        date_from=date_from,
        date_to=date_to,
        rows=[CorpDocSchema.model_validate(r, from_attributes=True) for r in rows],
    )


@router.post("/documents/ingest", response_model=DocumentsIngestResponse)
async def post_documents_ingest(
    days: int = Query(7, ge=1, le=45),
    session=Depends(get_db_session),
    _user_id: str = Depends(require_admin),
) -> DocumentsIngestResponse:
    from datetime import date, timedelta

    r = await _docs_svc(session).ingest(since=date.today() - timedelta(days=days))
    return DocumentsIngestResponse(listed=r.listed, upserted=r.upserted, joins=r.joins)


@router.get("/flows", response_model=FlowsResponse)
async def get_flows(
    sessions: int = Query(63, ge=10, le=252),
    session=Depends(get_db_session),
) -> FlowsResponse:
    async def compute() -> FlowsResponse:
        tape = await _fii_svc(session).tape(sessions=sessions)
        return FlowsResponse(
            asof=tape.asof,
            formula=tape.formula,
            today=FiiDaySchema.model_validate(tape.today, from_attributes=True) if tape.today else None,
            series=[FiiDaySchema.model_validate(d, from_attributes=True) for d in tape.series],
        )

    return await cached(f"aether:v1:flows:{sessions}", FlowsResponse, compute)


@router.post("/flows/ingest", response_model=FlowsIngestResponse)
async def post_flows_ingest(
    session=Depends(get_db_session), _user_id: str = Depends(require_admin)
) -> FlowsIngestResponse:
    r = await _fii_svc(session).ingest()
    return FlowsIngestResponse(asof=r.asof, upserted=r.upserted)


@router.post("/corp-actions/ingest", response_model=CorpActionsIngestResponse)
async def post_corp_actions_ingest(
    from_year: int = Query(2015, ge=2000, le=2100),
    session=Depends(get_db_session),
    _user_id: str = Depends(require_admin),
) -> CorpActionsIngestResponse:
    from app.application.services.corp_actions_service import CorpActionsService
    from app.infrastructure.persistence.repositories import (
        SqlAlchemySymbolRepository,
        SqlAlchemySyncRunRepository,
    )

    r = await CorpActionsService(
        session,
        SqlAlchemySymbolRepository(session),
        SqlAlchemySyncRunRepository(session),
    ).ingest(from_year=from_year)
    return CorpActionsIngestResponse(
        actions=r.actions, symbols_touched=r.symbols_touched, rows_updated=r.rows_updated
    )


@router.post("/delivery/ingest", response_model=DeliveryIngestResponse)
async def post_delivery_ingest(
    days: int = Query(5, ge=1, le=60),
    session=Depends(get_db_session),
    _user_id: str = Depends(require_admin),
) -> DeliveryIngestResponse:
    from datetime import date, timedelta

    from app.application.services.delivery_ingest_service import DeliveryIngestService
    from app.infrastructure.persistence.repositories import (
        SqlAlchemySymbolRepository,
        SqlAlchemySyncRunRepository,
    )

    to_date = date.today()
    from_date = to_date - timedelta(days=days)
    r = await DeliveryIngestService(
        session,
        SqlAlchemySymbolRepository(session),
        SqlAlchemySyncRunRepository(session),
    ).ingest_range(from_date, to_date)
    return DeliveryIngestResponse(sessions=r.sessions, rows=r.rows)


@router.post("/mcap/audit", response_model=McapAuditResponse)
async def post_mcap_audit(
    diverge_pct: float = Query(5.0, ge=0.5, le=50),
    session=Depends(get_db_session),
    _user_id: str = Depends(require_admin),
) -> McapAuditResponse:
    from app.application.services.mcap_audit_service import McapAuditService
    from app.infrastructure.persistence.repositories import SqlAlchemySyncRunRepository

    r = await McapAuditService(session, SqlAlchemySyncRunRepository(session)).run(
        diverge_pct=diverge_pct
    )
    return McapAuditResponse(checked=r.checked, flagged=r.flagged)


@router.post("/fno/ingest", response_model=FnoIngestResponse)
async def post_fno_ingest(
    days: int = Query(5, ge=1, le=30),
    session=Depends(get_db_session),
    _user_id: str = Depends(require_admin),
) -> FnoIngestResponse:
    from datetime import date, timedelta

    from app.application.services.fno_ingest_service import FnoIngestService
    from app.infrastructure.persistence.repositories import (
        SqlAlchemySymbolRepository,
        SqlAlchemySyncRunRepository,
    )

    to_date = date.today()
    from_date = to_date - timedelta(days=days)
    r = await FnoIngestService(
        session,
        SqlAlchemySymbolRepository(session),
        SqlAlchemySyncRunRepository(session),
    ).ingest_range(from_date, to_date)
    return FnoIngestResponse(sessions=r.sessions, rows=r.rows)
