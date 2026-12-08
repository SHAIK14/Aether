/** Same-origin in browser (via next.config rewrites). Direct URL on server. */
function apiBase(): string {
  if (typeof window !== "undefined") return "";
  return process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8001";
}

export type ExploreView = "nse" | "screener";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function withParams(path: string, params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, v);
  }
  const s = qs.toString();
  return s ? `${path}?${s}` : path;
}

async function fetchApi<T>(
  path: string,
  init?: RequestInit,
  opts?: { cached?: boolean }
): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const res = await fetch(`${apiBase()}${path}`, {
    // Default is no-store: most endpoints reflect "latest" ingested data and
    // must never show what was true whenever they first got fetched. Only
    // genuinely static reference tables (taxonomies, universe lists) opt in
    // to the 24h cache with { cached: true }.
    ...(method === "GET" && opts?.cached
      ? { cache: "force-cache", next: { revalidate: 86400 } }
      : { cache: "no-store" }),
    ...init,
  });
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    const detail =
      body && typeof body === "object" && "detail" in body
        ? (body as { detail?: unknown }).detail
        : null;
    const message =
      typeof detail === "string"
        ? detail
        : detail != null
          ? JSON.stringify(detail)
          : `API request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return res.json();
}

export type SectorSummary = {
  sector: string;
  avg_change_pct: string;
  advancers: number;
  decliners: number;
  total: number;
  industry_count: number;
};

export type IndustrySummary = {
  industry: string;
  sector: string;
  avg_change_pct: string;
  stock_count: number;
  advancers: number;
  decliners: number;
};

export type StockRow = {
  symbol: string;
  name: string;
  change_pct: string | null;
  close: string | null;
  volume: number | null;
  pct_from_52w_high?: string | null;
};

export type DatesResponse = {
  dates: string[];
  latest: string | null;
};

export type BrowseResponse = {
  trading_date: string | null;
  source?: string;
  view?: ExploreView;
  sectors: SectorSummary[];
  industries: IndustrySummary[];
};

export type Near52wSector = {
  sector: string;
  near_pct: string;
  near_count: number;
  total: number;
  industry_count: number;
};

export type Near52wIndustry = {
  industry: string;
  sector: string;
  near_pct: string;
  near_count: number;
  stock_count: number;
};

export type Near52wStock = {
  symbol: string;
  name: string;
  sector: string;
  industry: string;
  close: string | null;
  change_pct: string | null;
  pct_from_52w_high: string | null;
  high_52w: string | null;
};

export type StructureLens = "near52w" | "rs" | "ma";

export type StructureSector = {
  sector: string;
  score_pct: string;
  hit_count: number;
  total: number;
  industry_count: number;
  median_rs: number | null;
};

export type StructureIndustry = {
  industry: string;
  sector: string;
  score_pct: string;
  hit_count: number;
  stock_count: number;
  median_rs: number | null;
};

export type StructureStock = {
  symbol: string;
  name: string;
  sector: string;
  industry: string;
  close: string | null;
  change_pct_1d: string | null;
  change_pct_1w: string | null;
  change_pct_1m: string | null;
  pct_from_52w_high: string | null;
  high_52w: string | null;
  rs_rating: number | null;
  peer_rank: number | null;
  peer_count: number | null;
  sma_50: string | null;
  sma_200: string | null;
  above_sma50: boolean | null;
  above_sma200: boolean | null;
  pct_vs_sma50: string | null;
  pct_vs_sma200: string | null;
};

export type Mover = {
  rank: number;
  symbol: string;
  name: string;
  sector: string | null;
  industry?: string | null;
  change_pct: string;
  volume: number;
  close: string;
  circuit?: boolean;
  delivery_pct?: string | null;
};

export type PulseResponse = {
  trading_date: string;
  formula?: string;
  source?: string;
  min_volume?: number;
  breadth: {
    advancers: number;
    decliners: number;
    unchanged: number;
    avg_change_pct: string;
  };
  gainers: Mover[];
  losers: Mover[];
};

export type IndustryDayStock = {
  symbol: string;
  name: string;
  change_pct: string;
  volume?: number | null;
  close?: string | null;
  circuit?: boolean;
  rs_rating?: number | null;
};

export type IndustryDay = {
  rank: number;
  industry: string;
  sector: string | null;
  median_change_pct: string;
  avg_change_pct: string;
  hot_pct: string;
  hot_count: number;
  advancers: number;
  decliners: number;
  stock_count: number;
  max_return_pct: string;
  top_gainers: IndustryDayStock[];
  top_losers: IndustryDayStock[];
  qualifiers: IndustryDayStock[];
};

export type IndustryDayResponse = {
  trading_date: string;
  window?: string;
  lookback_sessions?: number;
  min_pct?: number;
  rank_by?: string;
  formula: string;
  source: string;
  note?: string;
  min_stocks: number;
  min_volume: number;
  min_traded_value_cr?: number;
  min_market_cap_cr?: number;
  industries: IndustryDay[];
  overall_gainers?: IndustryDayStock[];
  overall_losers?: IndustryDayStock[];
};

export type GroupRankRow = {
  rank: number;
  industry: string;
  sector: string | null;
  median_return_pct: string;
  stock_count: number;
  group_count: number;
  leaders: IndustryDayStock[];
};

export type GroupRankResponse = {
  trading_date: string;
  lookback_sessions: number;
  window: string;
  min_stocks: number;
  formula: string;
  source: string;
  note?: string;
  groups: GroupRankRow[];
};

export type GroupRotationRow = {
  rank: number;
  industry: string;
  sector: string | null;
  member_count: number;
  chg_1d_pct: string | null;
  chg_1w_pct: string | null;
  chg_1m_pct: string | null;
  chg_3m_pct: string | null;
  chg_6m_pct: string | null;
  chg_ytd_pct: string | null;
  median_volume: number | null;
  median_avg_volume_20d: number | null;
  median_rvol: string | null;
  turnover_cr: string | null;
  avg_turnover_20d_cr: string | null;
  conviction_score_5d: string | null;
  conviction_score_22d: string | null;
  leaders: IndustryDayStock[];
};

export type GroupRotationResponse = {
  asof: string | null;
  sort_window: string;
  group_count: number;
  formula: string;
  groups: GroupRotationRow[];
};

export const api = {
  dates: () => fetchApi<DatesResponse>("/api/v1/dates"),

  sectors: (opts?: { date?: string; view?: ExploreView }) =>
    fetchApi<{ trading_date: string | null; source?: string; view?: ExploreView; sectors: SectorSummary[] }>(
      withParams("/api/v1/explore/sectors", { date: opts?.date, view: opts?.view ?? "nse" })
    ),

  industries: (sector: string, opts?: { date?: string; view?: ExploreView }) =>
    fetchApi<{
      trading_date: string | null;
      source?: string;
      view?: ExploreView;
      sector: string;
      industries: IndustrySummary[];
    }>(withParams("/api/v1/explore/industries", { sector, date: opts?.date, view: opts?.view ?? "nse" })),

  stocks: (sector: string, industry: string, opts?: { date?: string; view?: ExploreView }) =>
    fetchApi<{
      trading_date: string | null;
      source?: string;
      view?: ExploreView;
      sector: string;
      industry: string;
      stocks: StockRow[];
    }>(
      withParams("/api/v1/explore/stocks", {
        sector,
        industry,
        date: opts?.date,
        view: opts?.view ?? "nse",
      })
    ),

  browse: (opts?: { date?: string; view?: ExploreView }) =>
    fetchApi<BrowseResponse>(withParams("/api/v1/browse", { date: opts?.date, view: opts?.view ?? "nse" })),

  taxonomy: () => fetchApi<TaxonomyResponse>("/api/v1/explore/taxonomy", undefined, { cached: true }),

  near52wSectors: (opts?: { threshold?: number; view?: ExploreView; date?: string }) =>
    fetchApi<{ trading_date: string; threshold: number; view: ExploreView; sectors: Near52wSector[] }>(
      withParams("/api/v1/analytics/near-52w/sectors", {
        threshold: opts?.threshold != null ? String(opts.threshold) : "5",
        view: opts?.view ?? "nse",
        date: opts?.date,
      })
    ),

  near52wIndustries: (sector: string, opts?: { threshold?: number; view?: ExploreView; date?: string }) =>
    fetchApi<{
      trading_date: string;
      threshold: number;
      view: ExploreView;
      sector: string;
      industries: Near52wIndustry[];
    }>(
      withParams("/api/v1/analytics/near-52w/industries", {
        sector,
        threshold: opts?.threshold != null ? String(opts.threshold) : "5",
        view: opts?.view ?? "nse",
        date: opts?.date,
      })
    ),

  near52wStocks: (
    sector: string,
    opts?: { industry?: string; threshold?: number; view?: ExploreView; date?: string; nearOnly?: boolean }
  ) =>
    fetchApi<{
      trading_date: string;
      threshold: number;
      view: ExploreView;
      sector: string;
      industry: string | null;
      stocks: Near52wStock[];
    }>(
      withParams("/api/v1/analytics/near-52w/stocks", {
        sector,
        industry: opts?.industry,
        threshold: opts?.threshold != null ? String(opts.threshold) : "5",
        view: opts?.view ?? "nse",
        date: opts?.date,
        near_only: opts?.nearOnly === false ? "false" : "true",
      })
    ),

  structureSectors: (opts?: {
    lens?: StructureLens;
    threshold?: number;
    rsMin?: number;
    maPeriod?: 50 | 200;
    view?: ExploreView;
    date?: string;
  }) =>
    fetchApi<{
      trading_date: string;
      lens: StructureLens;
      threshold: number;
      rs_min: number;
      ma_period: number;
      view: ExploreView;
      formula: string;
      sectors: StructureSector[];
    }>(
      withParams("/api/v1/analytics/structure/sectors", {
        lens: opts?.lens ?? "near52w",
        threshold: opts?.threshold != null ? String(opts.threshold) : "5",
        rs_min: opts?.rsMin != null ? String(opts.rsMin) : "70",
        ma_period: opts?.maPeriod != null ? String(opts.maPeriod) : "200",
        view: opts?.view ?? "nse",
        date: opts?.date,
      })
    ),

  structureIndustries: (
    sector: string,
    opts?: {
      lens?: StructureLens;
      threshold?: number;
      rsMin?: number;
      maPeriod?: 50 | 200;
      view?: ExploreView;
      date?: string;
    }
  ) =>
    fetchApi<{
      trading_date: string;
      lens: StructureLens;
      threshold: number;
      rs_min: number;
      ma_period: number;
      view: ExploreView;
      sector: string;
      formula: string;
      industries: StructureIndustry[];
    }>(
      withParams("/api/v1/analytics/structure/industries", {
        sector,
        lens: opts?.lens ?? "near52w",
        threshold: opts?.threshold != null ? String(opts.threshold) : "5",
        rs_min: opts?.rsMin != null ? String(opts.rsMin) : "70",
        ma_period: opts?.maPeriod != null ? String(opts.maPeriod) : "200",
        view: opts?.view ?? "nse",
        date: opts?.date,
      })
    ),

  structureStocks: (
    sector: string,
    opts?: {
      industry?: string;
      lens?: StructureLens;
      threshold?: number;
      rsMin?: number;
      maPeriod?: 50 | 200;
      view?: ExploreView;
      date?: string;
      hitsOnly?: boolean;
    }
  ) =>
    fetchApi<{
      trading_date: string;
      lens: StructureLens;
      threshold: number;
      rs_min: number;
      ma_period: number;
      view: ExploreView;
      sector: string;
      industry: string | null;
      hits_only: boolean;
      formula: string;
      stocks: StructureStock[];
    }>(
      withParams("/api/v1/analytics/structure/stocks", {
        sector,
        industry: opts?.industry,
        lens: opts?.lens ?? "near52w",
        threshold: opts?.threshold != null ? String(opts.threshold) : "5",
        rs_min: opts?.rsMin != null ? String(opts.rsMin) : "70",
        ma_period: opts?.maPeriod != null ? String(opts.maPeriod) : "200",
        view: opts?.view ?? "nse",
        date: opts?.date,
        hits_only: opts?.hitsOnly === false ? "false" : "true",
      })
    ),

  movers: (opts?: { date?: string; limit?: number; minVolume?: number }) =>
    fetchApi<PulseResponse>(
      withParams("/api/v1/movers", {
        date: opts?.date,
        limit: opts?.limit != null ? String(opts.limit) : "25",
        min_volume: opts?.minVolume != null ? String(opts.minVolume) : "0",
      })
    ),

  industryDay: (opts?: {
    date?: string;
    window?: "1d" | "1w" | "1m";
    minPct?: number;
    rankBy?: "hot" | "median";
    minStocks?: number;
    limit?: number;
    top?: number;
    minVolume?: number;
    minTradedValueCr?: number;
    minMarketCapCr?: number;
  }) =>
    fetchApi<IndustryDayResponse>(
      withParams("/api/v1/analytics/industry-day", {
        date: opts?.date,
        window: opts?.window ?? "1d",
        min_pct: opts?.minPct != null ? String(opts.minPct) : "5",
        rank_by: opts?.rankBy ?? "hot",
        min_stocks: opts?.minStocks != null ? String(opts.minStocks) : "3",
        limit: opts?.limit != null ? String(opts.limit) : "30",
        top: opts?.top != null ? String(opts.top) : "8",
        min_volume: opts?.minVolume != null ? String(opts.minVolume) : "0",
        min_traded_value_cr:
          opts?.minTradedValueCr != null ? String(opts.minTradedValueCr) : "0",
        min_market_cap_cr:
          opts?.minMarketCapCr != null ? String(opts.minMarketCapCr) : "0",
      })
    ),

  groupRank: (opts?: {
    date?: string;
    minStocks?: number;
    limit?: number;
    leaders?: number;
    minMarketCapCr?: number;
  }) =>
    fetchApi<GroupRankResponse>(
      withParams("/api/v1/analytics/group-rank", {
        date: opts?.date,
        min_stocks: opts?.minStocks != null ? String(opts.minStocks) : "5",
        limit: opts?.limit != null ? String(opts.limit) : "80",
        leaders: opts?.leaders != null ? String(opts.leaders) : "8",
        min_market_cap_cr:
          opts?.minMarketCapCr != null ? String(opts.minMarketCapCr) : "0",
      })
    ),

  groupRotation: (opts?: {
    sortWindow?: string;
    minStocks?: number;
    minMarketCapCr?: number;
    minAvgVolume?: number;
    minRvol?: number;
    sector?: string;
    leaders?: number;
    limit?: number;
  }) =>
    fetchApi<GroupRotationResponse>(
      withParams("/api/v1/analytics/group-rotation", {
        sort_window: opts?.sortWindow ?? "6m",
        min_stocks: opts?.minStocks != null ? String(opts.minStocks) : "5",
        min_market_cap_cr: opts?.minMarketCapCr != null ? String(opts.minMarketCapCr) : "0",
        min_avg_volume: opts?.minAvgVolume != null ? String(opts.minAvgVolume) : "0",
        min_rvol: opts?.minRvol != null ? String(opts.minRvol) : "0",
        sector: opts?.sector,
        leaders: opts?.leaders != null ? String(opts.leaders) : "8",
        limit: opts?.limit != null ? String(opts.limit) : "80",
      })
    ),

  syncJobs: () => fetchApi<SyncJobsResponse>("/api/v1/meta/jobs"),
  syncJobsDetail: (token: string | null) =>
    fetchApi<SyncJobsDetailResponse>("/api/v1/meta/jobs/detail", { headers: authHeaders(token) }),

  me: (token: string | null) => fetchApi<Me>("/api/v1/meta/me", { headers: authHeaders(token) }),

  listApiKeys: (token: string | null) =>
    fetchApi<{ keys: ApiKey[] }>("/api/v1/admin/api-keys", { headers: authHeaders(token) }),

  createApiKey: (token: string | null, body: { label: string; scopes: string[]; rate_limit_per_minute: number }) =>
    fetchApi<ApiKeyCreated>("/api/v1/admin/api-keys", {
      method: "POST",
      headers: { ...authHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  revokeApiKey: (token: string | null, id: string) =>
    fetchApi<{ revoked: boolean }>(`/api/v1/admin/api-keys/${id}`, {
      method: "DELETE",
      headers: authHeaders(token),
    }),

  earningsCalendar: (opts?: { from?: string; to?: string }) =>
    fetchApi<EarningsCalendarResponse>(
      withParams("/api/v1/earnings/calendar", {
        date_from: opts?.from,
        date_to: opts?.to,
      })
    ),

  earningsIngest: (token: string | null, opts?: { days?: number; limit?: number }) =>
    fetchApi<EarningsIngestResponse>(
      withParams("/api/v1/earnings/ingest", {
        days: opts?.days != null ? String(opts.days) : "14",
        limit: opts?.limit != null ? String(opts.limit) : undefined,
      }),
      { method: "POST", headers: authHeaders(token) }
    ),

  stock: (symbol: string) => fetchApi<StockDossier>(`/api/v1/stocks/${encodeURIComponent(symbol)}`),
  comboStudy: () => fetchApi<ComboStudy>("/api/v1/analytics/combo-study"),
  signalStudies: (years = 3) =>
    fetchApi<SignalStudies>(withParams("/api/v1/analytics/signal-studies", { years: String(years) })),
  stockSignalHistory: (symbol: string, sessions = 252) =>
    fetchApi<SignalHistory>(
      withParams(`/api/v1/stocks/${encodeURIComponent(symbol)}/signal-history`, { sessions: String(sessions) })
    ),
  shariahSymbols: () => fetchApi<ShariahSymbols>("/api/v1/shariah/symbols"),
  stockTimeline: (symbol: string, days = 365) =>
    fetchApi<StockTimeline>(
      withParams(`/api/v1/stocks/${encodeURIComponent(symbol)}/timeline`, { days: String(days) })
    ),
  shortlist: () => fetchApi<Shortlist>("/api/v1/analytics/shortlist"),

  marketRead: () => fetchApi<MarketRead>("/api/v1/market/read"),
  marketToday: () => fetchApi<MarketToday>("/api/v1/market/today"),
  ipos: (days = 365) => fetchApi<IpoCatalogue>(withParams("/api/v1/ipos", { days: String(days) })),
  resultsSeason: (quarter?: string) => fetchApi<ResultsSeason>(withParams("/api/v1/results/season", { quarter })),
  resultsSeasonRows: (opts: { quarter?: string; grade?: string; industry?: string }) =>
    fetchApi<{ quarter: string; count: number; rows: SeasonRow[] }>(withParams("/api/v1/results/season/rows", opts)),
  marketTodayList: (key: string) => fetchApi<MarketStageList & { key: string }>(`/api/v1/market/today/${key}`),
  marketStage: (stage: number, from?: number) =>
    fetchApi<MarketStageList>(withParams(`/api/v1/market/stage/${stage}`, { from: from != null ? String(from) : undefined })),
  dataHealth: () => fetchApi<DataHealth>("/api/v1/meta/data-health"),
  burstMonitor: (opts?: { sessions?: number; minMcapCr?: number; limit?: number }) =>
    fetchApi<BurstMonitor>(
      withParams("/api/v1/analytics/burst-monitor", {
        sessions: opts?.sessions != null ? String(opts.sessions) : undefined,
        min_mcap_cr: opts?.minMcapCr != null ? String(opts.minMcapCr) : undefined,
        limit: opts?.limit != null ? String(opts.limit) : undefined,
      })
    ),
  rsLine: (symbol: string, sessions = 126, index = "NIFTY50") =>
    fetchApi<RsLineResponse>(
      withParams(`/api/v1/stocks/${encodeURIComponent(symbol)}/rs-line`, {
        sessions: String(sessions),
        index,
      })
    ),

  priceHistory: (symbol: string, sessions = 252) =>
    fetchApi<PriceHistoryResponse>(
      withParams(`/api/v1/stocks/${encodeURIComponent(symbol)}/price-history`, {
        sessions: String(sessions),
      })
      // `cached: true` -> browser `force-cache` -- fine for the static
      // taxonomy/universe lists below, wrong here: it froze every chart at
      // whatever candle was last fetched (some symbols showed weeks-old
      // data next to a same-day scan result). New EOD bars land daily, so
      // this stays no-store and always hits the API for the latest close.
    ),

  quarterlySnapshot: (symbol: string, quarters = 5) =>
    fetchApi<QuarterlySnapshotResponse>(
      withParams(`/api/v1/stocks/${encodeURIComponent(symbol)}/quarterly-snapshot`, {
        quarters: String(quarters),
      })
    ),

  peers: (symbol: string, limit = 8) =>
    fetchApi<PeersResponse>(
      withParams(`/api/v1/stocks/${encodeURIComponent(symbol)}/peers`, { limit: String(limit) })
    ),

  stockSearch: (q: string) =>
    fetchApi<StockSearchResponse>(withParams("/api/v1/stocks/search", { q })),

  scanTaxonomy: () => fetchApi<ScanTaxonomy>("/api/v1/scanner/taxonomy", undefined, { cached: true }),

  scanRun: (body: {
    groups: { mode: "all" | "any"; clauses: { id: string; value: number | boolean | string | null }[] }[];
    limit?: number;
    index?: string | null;
    /** also diff the same clause set vs ~N trading sessions ago */
    compare_sessions_back?: number | null;
  }) =>
    fetchApi<ScanRunResponse>("/api/v1/scanner/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  maBreadth: (universe: "nifty500" | "all" = "nifty500") =>
    fetchApi<MaBreadthResponse>(withParams("/api/v1/analytics/ma-breadth", { universe })),

  internals: (opts?: { universe?: string; sessions?: number }) =>
    fetchApi<InternalsResponse>(
      withParams("/api/v1/analytics/internals", {
        universe: opts?.universe,
        sessions: opts?.sessions != null ? String(opts.sessions) : undefined,
      })
    ),

  sectorRotation: (opts?: {
    windowSessions?: number;
    momentumSessions?: number;
    trailPoints?: number;
    emaPeriods?: number;
    interval?: string;
    benchmark?: string;
    level?: string;
  }) =>
    fetchApi<SectorRotationResponse>(
      withParams("/api/v1/analytics/sector-rotation", {
        window_sessions: opts?.windowSessions != null ? String(opts.windowSessions) : undefined,
        momentum_sessions: opts?.momentumSessions != null ? String(opts.momentumSessions) : undefined,
        trail_points: opts?.trailPoints != null ? String(opts.trailPoints) : undefined,
        ema_periods: opts?.emaPeriods != null ? String(opts.emaPeriods) : undefined,
        interval: opts?.interval,
        benchmark: opts?.benchmark,
        level: opts?.level,
      })
    ),

  sectorRotationStocks: (opts: {
    parent: string;
    parentLevel?: string;
    windowSessions?: number;
    momentumSessions?: number;
    trailPoints?: number;
    emaPeriods?: number;
    interval?: string;
    benchmark?: string;
  }) =>
    fetchApi<SectorRotationResponse>(
      withParams("/api/v1/analytics/sector-rotation/stocks", {
        parent: opts.parent,
        parent_level: opts.parentLevel,
        window_sessions: opts.windowSessions != null ? String(opts.windowSessions) : undefined,
        momentum_sessions: opts.momentumSessions != null ? String(opts.momentumSessions) : undefined,
        trail_points: opts.trailPoints != null ? String(opts.trailPoints) : undefined,
        ema_periods: opts.emaPeriods != null ? String(opts.emaPeriods) : undefined,
        interval: opts.interval,
        benchmark: opts.benchmark,
      })
    ),

  businessCycle: (opts?: { benchmark?: string }) =>
    fetchApi<BusinessCycleResponse>(
      withParams("/api/v1/analytics/business-cycle", { benchmark: opts?.benchmark })
    ),

  sectorOverview: (opts?: { level?: string }) =>
    fetchApi<SectorOverviewResponse>(
      withParams("/api/v1/analytics/sector-overview", { level: opts?.level })
    ),

  indices: (opts?: { kind?: string; window?: string }) =>
    fetchApi<IndexTapeResponse>(
      withParams("/api/v1/indices", { kind: opts?.kind, window: opts?.window })
    ),

  indexUniverses: () =>
    fetchApi<IndexUniversesResponse>("/api/v1/indices/universes", undefined, { cached: true }),

  indexMembers: (code: string) =>
    fetchApi<IndexMembersResponse>(`/api/v1/indices/${encodeURIComponent(code)}/members`),

  indicesIngest: (token: string | null, opts?: { days?: number }) =>
    fetchApi<IndexIngestResponse>(
      withParams("/api/v1/indices/ingest", {
        days: opts?.days != null ? String(opts.days) : "21",
      }),
      { method: "POST", headers: authHeaders(token) }
    ),

  deals: (opts?: { date?: string; kind?: string; symbol?: string; hideHft?: boolean }) =>
    fetchApi<DealsResponse>(
      withParams("/api/v1/deals", {
        trade_date: opts?.date,
        kind: opts?.kind,
        symbol: opts?.symbol,
        hide_hft: opts?.hideHft ? "true" : undefined,
      })
    ),

  dealsIngest: (token: string | null) =>
    fetchApi<DealsIngestResponse>("/api/v1/deals/ingest", {
      method: "POST",
      headers: authHeaders(token),
    }),

  documents: (opts?: { from?: string; to?: string; kind?: string; symbol?: string }) =>
    fetchApi<DocumentsResponse>(
      withParams("/api/v1/documents", {
        date_from: opts?.from,
        date_to: opts?.to,
        kind: opts?.kind,
        symbol: opts?.symbol,
      })
    ),

  documentsIngest: (token: string | null, opts?: { days?: number }) =>
    fetchApi<DocumentsIngestResponse>(
      withParams("/api/v1/documents/ingest", {
        days: opts?.days != null ? String(opts.days) : "7",
      }),
      { method: "POST", headers: authHeaders(token) }
    ),

  flows: (sessions?: number) =>
    fetchApi<FlowsResponse>(
      withParams("/api/v1/flows", {
        sessions: sessions != null ? String(sessions) : undefined,
      })
    ),

  flowsIngest: (token: string | null) =>
    fetchApi<FlowsIngestResponse>("/api/v1/flows/ingest", {
      method: "POST",
      headers: authHeaders(token),
    }),
};

export type EarningsEvent = {
  symbol: string;
  name: string;
  broadcast_date: string;
  broadcast_at: string | null;
  period_end: string;
  fiscal_quarter: string | null;
  sector: string | null;
  industry: string | null;
  market_cap_cr: string | null;
  sales_cr: string | null;
  operating_profit_cr: string | null;
  pat_cr: string | null;
  eps_basic: string | null;
  opm_pct: string | null;
  sales_yoy: string | null;
  pat_yoy: string | null;
  eps_yoy: string | null;
  sales_qoq: string | null;
  pat_qoq: string | null;
  opm_yoy_pp: string | null;
  quality: string | null;
  source: string;
  status: string;
  rs_rating: number | null;
  pct_from_52w_high: string | null;
  delivery_pct: string | null;
};

export type EarningsCalendarResponse = {
  date_from: string;
  date_to: string;
  formula: string;
  counts: Record<string, number>;
  events: EarningsEvent[];
};

export type SyncJob = {
  job_type: string;
  label: string;
  status: string;
  last_sync_at: string | null;
  records_processed: number;
};

export type SyncJobsResponse = {
  scheduler_enabled: boolean;
  jobs: SyncJob[];
};

export type SyncJobDetail = {
  job_type: string;
  label: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  records_processed: number;
  error_message: string | null;
};

export type SyncJobsDetailResponse = {
  scheduler_enabled: boolean;
  jobs: SyncJobDetail[];
};

export type Me = {
  user_id: string;
  is_admin: boolean;
};

export type ApiKey = {
  id: string;
  key_prefix: string;
  label: string;
  scopes: string[];
  rate_limit_per_minute: number;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type ApiKeyCreated = {
  key: ApiKey;
  raw_key: string;
};

function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export type EarningsIngestResponse = {
  listed: number;
  new_filings: number;
  upserted: number;
  skipped_unknown: number;
  failed: number;
};

export type StatementPeriod = {
  period_end: string;
  period_type: string;
  fiscal_quarter: string | null;
  source: string;
  sales_cr: string | null;
  operating_profit_cr: string | null;
  opm_pct: string | null;
  ebit_cr: string | null;
  ebitda_cr: string | null;
  pat_cr: string | null;
  eps_basic: string | null;
  equity_cr: string | null;
  total_debt_cr: string | null;
  total_assets_cr: string | null;
  cash_cr: string | null;
  cfo_cr: string | null;
  capex_cr: string | null;
  fcf_cr: string | null;
};

export type GrowthBox = {
  label: string;
  y1: string | null;
  y3: string | null;
  y5: string | null;
};

export type InsiderTrade = {
  intimation_date: string;
  acquirer_name: string;
  person_category: string | null;
  transaction_type: string | null;
  acq_mode: string | null;
  security_quantity: string | null;
  security_value: string | null;
};

export type StockDossier = {
  symbol: string;
  name: string;
  isin: string | null;
  sector: string | null;
  industry: string | null;
  trading_date: string | null;
  close: string | null;
  change_pct: string | null;
  volume: number | null;
  delivery_pct?: string | null;
  high_52w: string | null;
  low_52w: string | null;
  pct_from_52w_high: string | null;
  market_cap_cr: string | null;
  mcap_divergence_pct?: string | null;
  trailing_pe: string | null;
  price_to_book: string | null;
  dividend_yield: string | null;
  beta: string | null;
  book_value: string | null;
  rs_rating: number | null;
  acc_dis?: string | null;
  acc_dis_ratio?: string | null;
  sma_50: string | null;
  sma_200: string | null;
  above_sma50: boolean | null;
  above_sma200: boolean | null;
  peer_rank: number | null;
  peer_count: number | null;
  held_insiders_pct?: string | null;
  held_institutions_pct?: string | null;
  shp_period_end?: string | null;
  shp_promoter_pct?: string | null;
  shp_promoter_pledge_pct?: string | null;
  shp_fii_pct?: string | null;
  shp_dii_pct?: string | null;
  shp_public_pct?: string | null;
  shp_prior_period_end?: string | null;
  shp_promoter_qoq_pp?: string | null;
  shp_fii_qoq_pp?: string | null;
  shp_dii_qoq_pp?: string | null;
  shp_fii_holder_count?: number | null;
  shp_dii_holder_count?: number | null;
  fno_in_ban?: boolean;
  is_fno?: boolean;
  fno_futures_oi?: number | null;
  fno_options_oi?: number | null;
  fno_total_oi?: number | null;
  fno_futures_oi_chg?: number | null;
  fno_call_oi?: number | null;
  fno_put_oi?: number | null;
  fno_pcr?: string | null;
  fno_rollover_pct?: string | null;
  fno_max_pain_strike?: string | null;
  fno_max_pain_expiry?: string | null;
  nse_sector?: string | null;
  cycle_phases?: string[];
  cycle_gics_analogue?: string | null;
  rotation_quadrant?: "leading" | "weakening" | "lagging" | "improving" | null;
  rotation_rs_ratio?: string | null;
  rotation_rs_momentum?: string | null;
  fuel?: FuelRead | null;
  shariah?: ShariahScreen | null;
  fundamentals_read?: FundamentalsRead | null;
  concall?: Concall | null;
  setups?: SetupMatch[] | null;
  next_board_meeting_date?: string | null;
  next_board_meeting_purpose?: string | null;
  insider_buy_value_90d?: string | null;
  insider_sell_value_90d?: string | null;
  insider_net_value_90d?: string | null;
  insider_buyer_count_90d?: number;
  insider_seller_count_90d?: number;
  insider_last_date?: string | null;
  insider_last_transaction_type?: string | null;
  insider_last_person_category?: string | null;
  insider_last_acquirer_name?: string | null;
  insider_cluster_count_15d?: number;
  insider_recent?: InsiderTrade[];
  quarters: StatementPeriod[];
  annuals: StatementPeriod[];
  ttm: StatementPeriod | null;
  sales_growth: GrowthBox | null;
  profit_growth: GrowthBox | null;
  price_cagr: GrowthBox | null;
  roce_last: string | null;
  roe_last: string | null;
  de_last: string | null;
  note: string;
};

export type PricePoint = {
  trading_date: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: number;
  sma_50: string | null;
  sma_150: string | null;
  sma_200: string | null;
  ema_20: string | null;
  ema_50: string | null;
  pocket_pivot: boolean;
  buyable_gap_up: boolean;
  stage2_breakout: boolean;
};

export type EarningsMarkerPoint = {
  trading_date: string;
  period_end: string | null;
};

export type CorpActionMarkerPoint = {
  trading_date: string;
  kind: string;
  ratio_num: string | null;
  ratio_den: string | null;
  face_from: string | null;
  face_to: string | null;
  cash_amount: string | null;
  issue_price: string | null;
};

export type HighestVolumeMarkerPoint = {
  trading_date: string;
  volume: number;
};

export type QuarterlySnapshotRow = {
  period_end: string;
  fiscal_quarter: string | null;
  eps_basic: string | null;
  eps_qoq: string | null;
  eps_yoy: string | null;
  sales_cr: string | null;
  sales_qoq: string | null;
  sales_yoy: string | null;
  opm_pct: string | null;
  roe_pct: string | null;
};

export type QuarterlySnapshotResponse = {
  symbol: string;
  sector: string | null;
  industry: string | null;
  market_cap_cr: string | null;
  rs_rating: number | null;
  free_float_pct: string | null;
  rows: QuarterlySnapshotRow[];
};

export type PeerRow = {
  symbol: string;
  name: string;
  close: string | null;
  change_pct: string | null;
  market_cap_cr: string | null;
  trailing_pe: string | null;
  rs_rating: number | null;
};

export type PeersResponse = {
  industry: string | null;
  peers: PeerRow[];
};

export type PriceHistoryResponse = {
  symbol: string;
  points: PricePoint[];
  week52_high: string | null;
  week52_low: string | null;
  earnings: EarningsMarkerPoint[];
  corp_actions: CorpActionMarkerPoint[];
  hve: HighestVolumeMarkerPoint | null;
  hvy: HighestVolumeMarkerPoint | null;
  hvq: HighestVolumeMarkerPoint | null;
};

export type RsLinePoint = {
  date: string;
  ratio: string;
  stock_close: string;
  index_close: string;
  stock_rebased: string;
  index_rebased: string;
};

export type RsLineResponse = {
  symbol: string;
  index_code: string;
  index_name: string;
  formula: string;
  rising: boolean | null;
  points: RsLinePoint[];
  indices: { code: string; name: string }[];
};

export type ScanHit = {
  symbol: string;
  name: string;
  sector: string | null;
  industry: string | null;
  close: string | null;
  change_pct: string | null;
  chg_1w: string | null;
  chg_1m: string | null;
  chg_3m: string | null;
  chg_6m: string | null;
  rs_rating: number | null;
  pct_from_52w: string | null;
  market_cap_cr: string | null;
  trailing_pe: string | null;
  volume: number | null;
  rvol: string | null;
  tv_cr: string | null;
  adr: string | null;
  beta: string | null;
  peer_rank: number | null;
  above_sma50: boolean | null;
  above_sma200: boolean | null;
  above_ema20: boolean | null;
  sales_yoy: string | null;
  pat_yoy: string | null;
  opm_pct: string | null;
  roe: string | null;
  roce: string | null;
  de: string | null;
  delivery_pct?: string | null;
  deliv_avg_pct?: string | null;
  deliv_ratio?: string | null;
  mcap_divergence_pct?: string | null;
  acc_dis?: string | null;
  is_fno?: boolean | null;
  promoter_pledge_pct?: string | null;
  public_pct?: string | null;
  pcr?: string | null;
  fno_ban?: boolean | null;
  inst_qoq_pp?: string | null;
  insider_net_90d_cr?: string | null;
  rollover_pct?: string | null;
  max_pain_strike?: string | null;
  fii_holder_count?: number | null;
  dii_holder_count?: number | null;
  insider_cluster_count?: number;
  above_sma150?: boolean | null;
  trend_stack?: boolean | null;
  updown_vol_ratio?: string | null;
  atr14?: string | null;
  no_demand?: boolean;
  no_supply?: boolean;
  pocket_pivot?: boolean;
  buyable_gap_up?: boolean;
  bb_width_pct?: string | null;
  bb_squeeze?: boolean;
  atr_pct?: string | null;
  sma150_rising?: boolean;
  vcp_contractions?: number;
  vcp_ready?: boolean;
  stage2_breakout_recent?: boolean;
  stage2_days_since?: number | null;
  rs_1m?: number | null;
  rs_chg_1m?: number | null;
  rs_line_high?: boolean;
  rs_line_leads?: boolean;
  ext_atr?: string | null;
  bursts_3m?: number | null;
  days_since_burst?: number | null;
  run_pct?: string | null;
  down_capture?: string | null;
  fuel_state?: FuelState | null;
  shariah_tasis?: ShariahStatus | null;
  shariah_aaoifi?: ShariahStatus | null;
  group_hot_pct?: string | null;
  order_pct?: string | null;
  order_book_years?: string | null;
  story?: string | null;
  story_priority?: number | null;
  conviction_5d?: string | null;
  conviction_22d?: string | null;
  conviction_accel?: boolean;
};

export type ScanTaxonomy = {
  sectors: string[];
  industries: { industry: string; sector: string }[];
};

export type ScanSlice = {
  name: string;
  count: number;
  sector?: string | null;
};

export type ScanRunResponse = {
  asof: string | null;
  universe: number;
  hit_count: number;
  shown: number;
  windows: Record<string, string | null>;
  sectors: ScanSlice[];
  industries: ScanSlice[];
  rows: ScanHit[];
  /** stocks that newly entered the screen vs compare_asof — only when
   * compare_sessions_back was sent */
  compare_asof: string | null;
  entered: ScanHit[];
};

export type StockSearchResponse = {
  q: string;
  hits: { symbol: string; name: string; sector: string | null }[];
};

export type TaxonomyBasic = {
  code: string;
  name: string;
  basics: string[];
};

export type TaxonomySector = {
  code: string;
  name: string;
  industries: TaxonomyBasic[];
  basic_count: number;
};

export type TaxonomyMacro = {
  code: string;
  name: string;
  sectors: TaxonomySector[];
};

export type TaxonomyResponse = {
  source: string;
  macros: number;
  sectors: number;
  industries: number;
  basics: number;
  tree: TaxonomyMacro[];
};

export type IndexTapeRow = {
  code: string;
  name: string;
  kind: string;
  close: string;
  change_pct: string | null;
  chg_1w: string | null;
  chg_1m: string | null;
  chg_3m: string | null;
  chg_6m: string | null;
  chg_ytd: string | null;
  volume: number | null;
  turnover_cr: string | null;
  pe: string | null;
  pb: string | null;
  members: number;
};

export type IndexTapeResponse = {
  asof: string | null;
  window: string;
  kind: string;
  rows: IndexTapeRow[];
};

export type IndexMember = {
  symbol: string;
  name: string;
  sector: string | null;
  industry: string | null;
  change_pct: string | null;
  rs_rating: number | null;
};

export type IndexMembersResponse = {
  code: string;
  asof: string | null;
  members: IndexMember[];
};

export type IndexUniversesResponse = {
  universes: { code: string; name: string; members: number }[];
};

export type InternalsToday = {
  adv: number;
  dec: number;
  unc: number;
  net: number;
  ratio: string | null;
  nh: number;
  nl: number;
};

export type InternalsDay = {
  date: string;
  adv: number;
  dec: number;
  unc: number;
  net: number;
  ad_line: number;
  nh: number;
  nl: number;
  index_close: string | null;
  mcclellan: string | null;
};

export type InternalsResponse = {
  asof: string | null;
  universe: string;
  universe_n: number;
  formula: string;
  today: InternalsToday | null;
  ma_read: string;
  ma_lines: MaBreadthLine[];
  series: InternalsDay[];
};

export type RotationPoint = {
  trading_date: string;
  rs_ratio: number;
  rs_momentum: number | null;
};

export type SectorRotation = {
  sector: string;
  quadrant: "leading" | "weakening" | "lagging" | "improving" | null;
  rs_ratio: number | null;
  rs_momentum: number | null;
  member_count: number;
  crossed: boolean;
  trail: RotationPoint[];
};

export type SectorRotationResponse = {
  asof: string | null;
  window_sessions: number;
  momentum_sessions: number;
  benchmark: string;
  available_benchmarks: string[];
  level: string;
  available_levels: string[];
  interval: string;
  available_intervals: string[];
  formula: string;
  sectors: SectorRotation[];
};

export type SectorCycleTag = {
  sector: string;
  quadrant: "leading" | "weakening" | "lagging" | "improving" | null;
  phases: string[];
  gics_analogue: string | null;
};

export type BusinessCycleResponse = {
  asof: string | null;
  benchmark: string;
  dominant_phase: string | null;
  phase_tally: Record<string, number>;
  leading_count: number;
  unclassified_leading: string[];
  sectors: SectorCycleTag[];
  fii_net_cr: string | null;
  dii_net_cr: string | null;
  flow_days: number;
  flow_asof: string | null;
  methodology: string;
};

export type SectorOverviewRow = {
  sector: string;
  member_count: number;
  close: string | null;
  chg_1d_pct: string | null;
  chg_5d_pct: string | null;
  chg_22d_pct: string | null;
  chg_66d_pct: string | null;
  rsi14: string | null;
  pe_median: string | null;
  avg_turnover_5d_cr: string | null;
  avg_turnover_22d_cr: string | null;
  turnover_surge_pct: string | null;
  breadth_5d_up: number;
  breadth_5d_total: number;
  conviction_score_5d: string | null;
  conviction_score_22d: string | null;
  avg_delivery_pct: string | null;
  acc_dis_ab_pct: string | null;
  acc_dis_rated: number;
  pe_percentile: string | null;
};

export type SectorOverviewResponse = {
  asof: string | null;
  level: string;
  methodology: string;
  sectors: SectorOverviewRow[];
};

export type MaBreadthLine = {
  id: string;
  label: string;
  above: number;
  total: number;
  pct: string | null;
};

export type MaBreadthSector = {
  sector: string;
  names: number;
  sma200_pct: string | null;
  sma50_pct: string | null;
};

export type MaBreadthResponse = {
  asof: string | null;
  universe: string;
  universe_n: number;
  read: string;
  formula: string;
  lines: MaBreadthLine[];
  sectors: MaBreadthSector[];
};

export type IndexIngestResponse = {
  from_date: string;
  to_date: string;
  sessions: number;
  closes: number;
  members: number;
  unmatched: number;
};

export type DealRow = {
  trade_date: string;
  kind: string;
  symbol: string;
  client_name: string;
  side: string;
  qty: number;
  price: string;
  value_cr: string;
  hft: boolean;
  in_universe: boolean;
};

export type DealsResponse = {
  asof: string | null;
  formula: string;
  buy_cr: string;
  sell_cr: string;
  net_cr: string;
  rows: DealRow[];
};

export type DealsIngestResponse = { upserted: number; asof: string | null };

export type CorpDoc = {
  symbol: string;
  broadcast_at: string | null;
  kind: string;
  title: string;
  nse_url: string;
  join_url: string | null;
  in_universe: boolean;
};

export type DocumentsResponse = {
  date_from: string | null;
  date_to: string | null;
  rows: CorpDoc[];
};

export type DocumentsIngestResponse = { listed: number; upserted: number; joins: number };

export type FiiDay = {
  trade_date: string;
  fii_buy_cr: string | null;
  fii_sell_cr: string | null;
  fii_net_cr: string | null;
  dii_buy_cr: string | null;
  dii_sell_cr: string | null;
  dii_net_cr: string | null;
  provisional: boolean;
};

export type FlowsResponse = {
  asof: string | null;
  formula: string;
  today: FiiDay | null;
  series: FiiDay[];
};

export type FlowsIngestResponse = { asof: string | null; upserted: number };

export type FuelState = "broken" | "base" | "coiled" | "fresh" | "resting" | "running" | "extended";

/** Where a stock is in its move, with the numbers behind the read (server: fuel.py). */
export type FuelRead = {
  state: FuelState | null;
  label: string | null;
  reasons: string[];
  rs_1m?: number | null;
  rs_chg_1m?: number | null;
  rs_line_high?: boolean | null;
  rs_line_leads?: boolean | null;
  ext_atr?: string | null;
  bursts_3m?: number | null;
  days_since_burst?: number | null;
  run_pct?: string | null;
  down_capture?: string | null;
};

export type TimelineEvent = {
  date: string;
  kind: string;
  value?: string | null;
  detail?: string | null;
  url?: string | null;
  /** Size of the catalyst: order value against yearly sales, or the quarter's growth. */
  note?: string | null;
};

export type StockTimeline = { symbol: string; days: number; events: TimelineEvent[] };

export type BurstIndustry = {
  industry: string;
  sector?: string | null;
  members: number;
  movers_1d: number;
  movers_5d: number;
  movers_10d: number;
  movers_20d: number;
  pct_10d: number;
  accelerating: boolean;
  symbols: string[];
};

/** Catalyst tags from NSE announcements (server: catalysts.py). */
export const CATALYST_LABEL: Record<string, string> = {
  order: "Order win",
  capex: "Capacity / expansion",
  acquisition: "Acquisition / deal",
  results: "Results",
  fund_raise: "Fund raise",
  rating: "Credit rating",
  approval: "Approval / launch",
  payout: "Dividend / bonus / buyback",
  stake: "Stake change",
  management: "Management change",
  auditor: "Auditor change",
  legal: "Legal / regulatory",
  press: "Press release",
};

/** A stock's latest important story from the news engine (server: news_plugs/queries.py). */
export type NewsStory = {
  story_id: string;
  type: string;
  label: string;
  line: string;
  priority: number;
  direction: number;
  url: string | null;
  published_at: string;
  confirmed: boolean;
  sources: number;
  base_rate: string | null;
  usual_20d: number | null;
  usual_n: number | null;
};

export type BurstMover = {
  story?: NewsStory | null;
  symbol: string;
  industry?: string | null;
  pct?: number | null;
  tag?: string | null;
  title?: string | null;
  url?: string | null;
  catalyst_date?: string | null;
  note?: string | null;
  news_title?: string | null;
  news_link?: string | null;
  news_source?: string | null;
  sector?: string | null;
  prior_tag?: string | null;
  prior_title?: string | null;
  prior_url?: string | null;
  prior_date?: string | null;
  prior_days?: number | null;
  sector_news_title?: string | null;
  sector_news_link?: string | null;
  sector_news_source?: string | null;
  group_move?: string | null;
};

export type BurstMonitor = {
  movers?: BurstMover[];
  asof: string | null;
  days: { date: string; up: number; down: number }[];
  up_5d: number;
  down_5d: number;
  up_10d: number;
  down_10d: number;
  regime: { state: "favourable" | "mixed" | "hostile"; label: string; ratio_5d: number; ratio_10d: number } | null;
  industries: BurstIndustry[];
  formula: string;
};

export type ShariahStatus = "compliant" | "non_compliant" | "doubtful";

export type ShariahRule = {
  standard: "tasis" | "aaoifi";
  key: string;
  label: string;
  value: number | null;
  limit: number;
  inclusive: boolean;
  passed: boolean | null;
};

export type ShariahScreen = {
  period_end: string | null;
  business_status: ShariahStatus;
  business_reason: string | null;
  tasis_status: ShariahStatus;
  aaoifi_status: ShariahStatus;
  rules: ShariahRule[];
};

/** symbol -> two letters (TASIS, AAOIFI): c compliant, n non-compliant, d doubtful. */
export type ShariahSymbols = { count: number; symbols: Record<string, string>; methodology: string };

export type SignalHistory = { symbol: string; points: { d: string; rs: number; rs_1m: number | null }[] };

export type StudyStat = {
  sessions: number;
  n: number;
  median: number | null;
  mean: number | null;
  win_pct: number | null;
};

export type StudyRow = {
  key?: string | null;
  label?: string | null;
  rule?: string | null;
  preset?: string | null;
  entries: number;
  stats: StudyStat[];
};

export type SignalStudies = {
  asof: string | null;
  start: string | null;
  years: number;
  horizons: number[];
  baseline: StudyRow | null;
  studies: StudyRow[];
  methodology: string;
  seconds: number;
};

export type ComboPeriod = {
  n: number;
  edge5?: number;
  edge20?: number;
  edge60?: number;
  avg20?: number;
  med20?: number;
  win20?: number;
  burst_next10?: number;
  base_burst_next10?: number;
  mfe5?: number;
  mae5?: number;
};

export type ComboRow = {
  key: string;
  section: string;
  label: string;
  rule: string;
  verdict: "holds" | "fails" | "mixed";
  all: ComboPeriod;
  A: ComboPeriod;
  B: ComboPeriod;
};

export type ComboStudy = {
  computed_at: string | null;
  asof: string | null;
  start: string | null;
  split: string | null;
  rows_total: number;
  combos: ComboRow[];
  methodology: string;
};

export type FundamentalsCheck = {
  key: string;
  question: string;
  status: "good" | "ok" | "bad" | "unknown";
  detail: string;
};

/** Six plain-language checks plus dated reasons to act now (server: fundamentals_read.py). */
export type FundamentalsRead = {
  verdict: string;
  quarter_end: string | null;
  year_end: string | null;
  checks: FundamentalsCheck[];
  urgency: string[];
};

/** What management said on the latest readable concall (server: concall_read.py). Quotes, not a summary. */
export type Concall = {
  date: string;
  url: string | null;
  order_book_cr: number | null;
  order_book_years: number | null;
  highlights: { topic: string; label: string; text: string }[];
};

/** One name on today's shortlist (server: shortlist.py). score and why use tested signals only. */
export type ShortlistRow = {
  symbol: string;
  name?: string | null;
  industry?: string | null;
  rs_rating?: number | null;
  pct_from_52w?: string | null;
  fuel_state?: string | null;
  group_hot_pct?: string | null;
  order_book_years?: string | null;
  score: number;
  why: string[];
  catalyst_tag?: string | null;
  catalyst_date?: string | null;
  catalyst_title?: string | null;
  catalyst_url?: string | null;
  catalyst_note?: string | null;
  next_results?: string | null;
  story?: NewsStory | null;
  /** A negative story of priority 55+ in the last 10 days (sorted last; tested in Studies). */
  bad_news?: NewsStory | null;
};

export type Shortlist = {
  asof: string | null;
  matched: number;
  ready: ShortlistRow[];
  moving: ShortlistRow[];
  late: ShortlistRow[];
  how: string;
};

/** What each data source last produced (server: data_health.py). problems = sources that went quiet. */
export type DataHealthCheck = { key: string; label: string; ok: boolean; latest: string | number | null; message: string };
export type DataHealth = { ok: boolean; checked_at: string; problems: DataHealthCheck[]; checks: DataHealthCheck[] };

/** A tested setup this stock matches today, with its track record (server: setup_match.py). */
export type SetupMatch = {
  key: string;
  label: string;
  edge60: number | null;
  win20: number | null;
  cases: number | null;
  verdict: string | null;
  tone: "good" | "bad" | "neutral";
};

/* ---- market page (server: market_read_service.py) ---- */
export type MarketReadItem = { key: string; title: string; word: string; tone: "up" | "down" | "neutral"; text: string };
export type MarketSeriesKey =
  | "part20" | "part50" | "part200" | "nh_1m" | "nl_1m" | "nhnl_1m" | "nh_52w" | "nl_52w" | "nhnl_52w"
  | "adv" | "dec" | "ad20" | "ad40" | "ad_line" | "up4" | "dn4" | "r5" | "r10" | "bo_held" | "bo_failed" | "bo_net";
export type MarketRead = {
  asof: string;
  dates: string[];
  universe_n: number;
  series: Record<MarketSeriesKey, (number | null)[]>;
  size: { large: (number | null)[]; mid: (number | null)[]; small: (number | null)[]; nifty500: (number | null)[]; ret_3m?: Record<string, number> };
  stages: {
    total: number;
    names: Record<string, string>;
    now: Record<string, number>;
    change: Record<"1d" | "1w" | "1m", Record<string, number>>;
    history: Record<string, number[]>;
    history_dates: string[];
    flow: { from: number; to: number; count: number }[];
    rule: string;
  };
  read: MarketReadItem[];
};
export type MarketStageRow = { symbol: string; name: string | null; industry: string | null; rs_rating: number | null; close: number | null; change_pct: number | null };
export type MarketStageList = { asof: string; stage: number; from: number | null; count: number; rows: MarketStageRow[] };

export type TodayIndex = { code: string; name: string; close: number; change_pct: number; from_high: number | null; above_ema50: boolean | null; above_ema200: boolean | null; spark: number[] };
export type TodayListRow = { symbol: string; name: string | null; change_pct: number; rs_rating: number | null; rvol: number | null; show: "rvol" | "rs" };
export type TodayList = { key: string; title: string; hint: string; count: number; rows: TodayListRow[] };
export type MarketToday = {
  asof: string;
  brief: string[];
  counts: { adv: number; dec: number; up4: number; dn4: number; nh52: number; nl52: number; traded: number; prev: { adv: number; dec: number; up4: number; dn4: number; nh52: number; nl52: number } };
  indices: TodayIndex[];
  size: { key: string; label: string; index: string | null; up: number; down: number; median: number | null }[];
  distribution: { count: number; dates: string[]; rule: string };
  fii: { date: string; fii_net: number; dii_net: number; fii_buy: number; fii_sell: number; dii_buy: number; dii_sell: number; mtd_sessions: number; mtd_fii: number; mtd_dii: number; series: { date: string; fii: number; dii: number }[] } | null;
  lists: TodayList[];
};

/* ---- results season (server: results_season_service.py) ---- */
export type SeasonGrade = "Blockbuster" | "Good" | "Turnaround" | "Steady" | "Mixed" | "Weak";
export type SeasonRow = { symbol: string; name: string | null; industry: string | null; grade: SeasonGrade; sales_cr: number | null; sales_g: number | null; pat_cr: number | null; pat_g: number | null; op_g: number | null; ar1: number | null; ar20: number | null; react_day: string | null };
export type ResultsSeason = {
  quarter: string | null;
  quarters: string[];
  reported: number;
  grades: { grade: SeasonGrade; rule: string; count: number; ar1: number | null; ar20: number | null; up20: number | null }[];
  trend: { quarter: string; n: number; sales: number | null; op: number | null; pat: number | null }[];
  standouts: SeasonRow[];
  punished: SeasonRow[];
  rewarded_weak: SeasonRow[];
  industries: { industry: string; sector: string | null; n: number; counts: Record<SeasonGrade, number>; good_share: number; sales_g: number | null; pat_g: number | null; ar20: number | null }[];
  rule: string;
};

/* ---- IPO catalogue (server: ipo_service.py) ---- */
export type IpoState = "New high" | "Basing" | "Pulled back" | "Below listing" | "No trades yet";
export type IpoRow = {
  symbol: string; name: string; sector: string | null; industry: string | null; listed_on: string; days_listed: number;
  market_cap_cr: number | null; rs_rating: number | null; lockin_day: string | null; lockin_title: string | null;
  state: IpoState; sessions: number; listing_price?: number; listing_day_pct?: number; close?: number; since_listing_pct?: number;
  from_high_pct?: number; sessions_since_high?: number; base_breakout?: boolean; tv20_cr?: number | null; delivery_pct?: number | null; spark?: number[];
};
export type IpoCatalogue = { days: number; count: number; states: Record<string, number>; breakouts: number; lockins_30d: number; rows: IpoRow[]; rule: string };
