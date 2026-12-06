export type ScanClause = {
  id: string;
  value: number | boolean | string | null;
  uid?: string;
};
export type ScanGroup = { id: string; mode: "all" | "any"; clauses: ScanClause[] };

export const CATS = ["Price & volume", "Technicals", "Print", "Quality", "Events"] as const;

export const JOBS = [
  { id: "liq", letter: "L", name: "Liquidity", hint: "Can you trade it?", primary: ["band:mcap", "min:tv20_min", "band:price"] },
  { id: "tre", letter: "T", name: "Trend", hint: "Is it going?", primary: ["ret", "band:rs", "ma"] },
  { id: "str", letter: "S", name: "Stretch", hint: "How extended?", primary: ["band:from_high", "band:adr", "flag:new_52w"] },
  { id: "pri", letter: "P", name: "Print", hint: "Is the business?", primary: ["growth", "streak", "min:opm_ttm_min"] },
  { id: "qua", letter: "Q", name: "Quality", hint: "Is it clean?", primary: ["min:roe_min", "band:pe", "pick:sector_eq"] },
  { id: "cat", letter: "C", name: "Catalyst", hint: "What just happened?", primary: ["flag:ev_order_large_30d", "flag:ev_results_good", "flag:ev_promoter_buy_30d", "flag:ev_no_bad_news_30d"] },
] as const;

export function widgetKey(w: Widget): string {
  if (w.kind === "band") return `band:${w.field}`;
  if (w.kind === "min") return `min:${w.clause}`;
  if (w.kind === "flag") return `flag:${w.clause}`;
  if (w.kind === "text") return `text:${w.clause}`;
  if (w.kind === "pick") return `pick:${w.clause}`;
  if (w.kind === "ma") return "ma";
  return w.kind;
}

export function widgetsForJob(jobId: string): { primary: Widget[]; more: Widget[] } {
  const job = JOBS.find((j) => j.id === jobId);
  if (!job) return { primary: [], more: [] };
  const prim = new Set<string>(job.primary);
  const assigned = new Set<string>();
  // map leftover widgets to jobs by original cat
  const catOf: Record<string, string> = {
    liq: "Price & volume",
    tre: "Technicals",
    str: "Price & volume",
    pri: "Print",
    qua: "Quality",
    cat: "Events",
  };
  const stretchKeys = new Set(["band:from_high", "band:from_low", "band:adr", "flag:new_52w"]);
  const liqExtra = new Set([
    "band:rvol",
    "min:vol_min",
    "min:delivery_pct_min",
    "min:gap_min",
    "flag:no_circuit",
    "band:price",
    "band:mcap",
    "min:tv20_min",
  ]);
  const pool = DESK_WIDGETS.filter((w) => {
    const k = widgetKey(w);
    if (jobId === "str") return stretchKeys.has(k);
    if (jobId === "liq") return liqExtra.has(k) || (w.cat === "Price & volume" && !stretchKeys.has(k) && w.kind !== "ret");
    if (jobId === "tre") return w.cat === "Technicals" || w.kind === "ret";
    return w.cat === catOf[jobId];
  });
  const primary: Widget[] = [];
  const more: Widget[] = [];
  for (const w of pool) {
    const k = widgetKey(w);
    if (assigned.has(k)) continue;
    assigned.add(k);
    (prim.has(k) ? primary : more).push(w);
  }
  // keep primary order from job.primary
  const order = [...job.primary] as string[];
  primary.sort((a, b) => order.indexOf(widgetKey(a)) - order.indexOf(widgetKey(b)));
  return { primary, more };
}

export const TFS = ["1d", "1w", "1m", "3m", "6m", "1y"] as const;
export const OPS = ["ge", "le", "between"] as const;
export const GROWTH_METRICS = ["sales", "pat", "eps", "opm"] as const;
export const GROWTH_PERIODS = ["yoy", "qoq"] as const;
export const STREAK_METRICS = ["sales", "pat", "eps", "opm", "pat_pos"] as const;

export type BandField = "rs" | "price" | "mcap" | "pe" | "rvol" | "from_high" | "from_low" | "float_pct" | "adr" | "atr_pct";

export type Widget =
  | { kind: "ret"; cat: string; label: string; hint: string; sort?: string }
  | { kind: "growth"; cat: string; label: string; hint: string }
  | { kind: "streak"; cat: string; label: string; hint: string }
  | { kind: "band"; cat: string; field: BandField; label: string; hint: string; lo: number; hi: number; unit?: string; sort?: string }
  | { kind: "min"; cat: string; clause: string; label: string; hint: string; suggest: number | string; unit?: string; sort?: string }
  | { kind: "text"; cat: string; clause: string; label: string; hint: string }
  | { kind: "pick"; cat: string; clause: string; label: string; hint: string; pick: "sector" | "industry" }
  | { kind: "ma"; cat: string; label: string; hint: string }
  | { kind: "flag"; cat: string; clause: string; label: string; hint: string; sort?: string };

// News engine events (docs/NEWS_ENGINE.md). Point in time: a past-date scan only sees
// what had been published by that date.
const EVENT_WIDGETS: Widget[] = [
  { kind: "flag", cat: "Events", clause: "ev_order_large_30d", label: "Large order win · 30d", hint: "An order worth 10% or more of yearly sales, announced in the last 30 days" },
  { kind: "flag", cat: "Events", clause: "ev_results_good", label: "Last results good", hint: "The latest results (within 100 days) graded good or excellent: sales and profit growth, margins" },
  { kind: "flag", cat: "Events", clause: "ev_promoter_buy_30d", label: "Promoter bought · 30d", hint: "Promoters bought shares in the market in the last 30 days (SEBI insider filings)" },
  { kind: "flag", cat: "Events", clause: "ev_insider_buy_30d", label: "Insider bought · 30d", hint: "Directors or employees bought shares in the market in the last 30 days" },
  { kind: "flag", cat: "Events", clause: "ev_rating_up_90d", label: "Rating upgrade · 90d", hint: "A credit rating upgrade in the last 90 days" },
  { kind: "flag", cat: "Events", clause: "ev_capacity_90d", label: "Capacity added · 90d", hint: "New capacity commissioned or commercial production started in the last 90 days" },
  { kind: "flag", cat: "Events", clause: "ev_approval_90d", label: "Approval / licence · 90d", hint: "A regulatory approval (USFDA, licence, clean inspection) in the last 90 days" },
  { kind: "flag", cat: "Events", clause: "ev_index_add_60d", label: "Added to an index · 60d", hint: "Included in a Nifty index in the last 60 days" },
  { kind: "flag", cat: "Events", clause: "ev_fund_raise_30d", label: "Fund raise · 30d", hint: "QIP, preferential, rights or NCD in the last 30 days" },
  { kind: "flag", cat: "Events", clause: "ev_results_soon", label: "Results within 7 days", hint: "A board meeting for results in the next 7 days (event risk)" },
  { kind: "flag", cat: "Events", clause: "ev_lockin_soon", label: "IPO lock-in ends · 30d", hint: "An IPO lock-in expiry in the next 30 days (more shares free to sell)" },
  { kind: "flag", cat: "Events", clause: "ev_no_bad_news_30d", label: "No bad news · 30d", hint: "No negative story of priority 55+ (downgrade, penalty, resignation, disruption…) in the last 30 days" },
  { kind: "min", cat: "Events", clause: "ev_story_priority_7d_min", label: "Story priority 7d ≥", hint: "The most important story of the last 7 days scores at least this (0-100; 50+ is worth reading)", suggest: 60, sort: "storyPri" },
];

export const WIDGETS: Widget[] = [
  ...EVENT_WIDGETS,
  { kind: "ret", cat: "Price & volume", label: "Return", hint: "Pick window, then ≥ / ≤ / between", sort: "w" },
  { kind: "band", cat: "Price & volume", field: "price", label: "Price", hint: "EOD close", lo: 20, hi: 5000, sort: "close" },
  { kind: "band", cat: "Price & volume", field: "mcap", label: "Mcap", hint: "Yahoo ₹ Cr", lo: 500, hi: 50000, unit: "Cr", sort: "mcap" },
  { kind: "band", cat: "Price & volume", field: "from_high", label: "% from 52W high", hint: "0 = at high", lo: 0, hi: 25, unit: "%", sort: "vs52" },
  { kind: "band", cat: "Price & volume", field: "from_low", label: "% from 52W low", hint: "% above low", lo: 0, hi: 40, unit: "%", sort: "vs52" },
  { kind: "band", cat: "Price & volume", field: "rvol", label: "RVOL", hint: "Vol / 20d avg", lo: 1, hi: 10, sort: "rvol" },
  { kind: "band", cat: "Price & volume", field: "adr", label: "ADR", hint: "20d avg (H−L)/C", lo: 2, hi: 12, unit: "%", sort: "adr" },
  { kind: "band", cat: "Price & volume", field: "atr_pct", label: "ATR%", hint: "ATR14 / close — true-range volatility, gap-aware unlike ADR", lo: 1, hi: 8, unit: "%", sort: "atr_pct" },
  { kind: "min", cat: "Price & volume", clause: "tv20_min", label: "20d turnover ≥", hint: "Avg close×vol / 1e7", suggest: 5, unit: "Cr", sort: "tv" },
  { kind: "min", cat: "Price & volume", clause: "vol_min", label: "Volume ≥", hint: "Shares today", suggest: 100000, sort: "vol" },
  { kind: "min", cat: "Price & volume", clause: "delivery_pct_min", label: "Delivery % ≥", hint: "NSE DELIV_PER", suggest: 40, unit: "%", sort: "deliv" },
  { kind: "min", cat: "Price & volume", clause: "deliv_avg_min", label: "Avg delivery % ≥", hint: "~1-month average deliverable %. NSE market average sits ~45–50%.", suggest: 50, unit: "%" },
  { kind: "min", cat: "Price & volume", clause: "deliv_ratio_min", label: "Delivery vs own norm ≥", hint: "~1-month avg delivery ÷ ~3-month avg — 1.3 = delivery running 30% above this stock's usual", suggest: 1.3, unit: "×" },
  { kind: "min", cat: "Technicals", clause: "acc_dis_min", label: "Acc/Dis ≥", hint: "Our A–E (65d up-vol share)", suggest: "C", unit: "" },
  { kind: "flag", cat: "Price & volume", clause: "is_fno", label: "F&O stock", hint: "In NSE F&O UDiFF underlyings" },
  { kind: "min", cat: "Price & volume", clause: "pcr_max", label: "PCR ≤", hint: "Put OI / Call OI — call-heavy below 0.7", suggest: 0.7 },
  { kind: "min", cat: "Price & volume", clause: "pcr_min", label: "PCR ≥", hint: "Put OI / Call OI — put-heavy above 1.3", suggest: 1.3 },
  { kind: "min", cat: "Price & volume", clause: "gap_min", label: "Gap up ≥", hint: "Open vs prev close", suggest: 2, unit: "%", sort: "chg" },
  { kind: "flag", cat: "Price & volume", clause: "new_52w", label: "New 52W high", hint: "Close ≥ 52W high", sort: "vs52" },
  { kind: "flag", cat: "Price & volume", clause: "no_circuit", label: "Exclude 5% circuit", hint: "|1D| < 4.85", sort: "chg" },
  { kind: "flag", cat: "Price & volume", clause: "fno_ban", label: "F&O ban", hint: "Currently in NSE's F&O ban period — near position limits" },

  { kind: "band", cat: "Technicals", field: "rs", label: "RS", hint: "Our 1–99", lo: 70, hi: 99, sort: "rs" },
  { kind: "ma", cat: "Technicals", label: "Moving average", hint: "SMA/EMA · length we store · vs price (TV grammar)" },
  { kind: "flag", cat: "Technicals", clause: "above_ema20", label: "Above EMA20", hint: "Close > EMA20" },
  { kind: "flag", cat: "Technicals", clause: "above_ema50", label: "Above EMA50", hint: "Close > EMA50 — we do not store EMA200" },
  { kind: "flag", cat: "Technicals", clause: "above_sma50", label: "Above SMA50", hint: "Close > SMA50" },
  { kind: "flag", cat: "Technicals", clause: "above_sma150", label: "Above SMA150", hint: "Close > SMA150" },
  { kind: "flag", cat: "Technicals", clause: "above_sma200", label: "Above SMA200", hint: "Close > SMA200" },
  { kind: "flag", cat: "Technicals", clause: "ma_stack", label: "MA stack", hint: "EMA20 ≥ EMA50 ≥ SMA200" },
  { kind: "flag", cat: "Technicals", clause: "trend_stack", label: "Trend stack (Minervini)", hint: "SMA50 > SMA150 > SMA200 — Stage 2 trend structure criterion" },
  { kind: "min", cat: "Technicals", clause: "updown_vol_ratio_min", label: "Up/Down Vol ≥", hint: "Sum(up-day volume) / Sum(down-day volume), trailing 50 sessions — IBD convention, >1 = net buying pressure", suggest: 1.5 },
  { kind: "flag", cat: "Price & volume", clause: "pocket_pivot", label: "Pocket Pivot", hint: "Kacher & Morales — today's up-volume beats the highest down-day volume of the last 10 sessions, fires while still inside the base" },
  { kind: "flag", cat: "Price & volume", clause: "buyable_gap_up", label: "Buyable Gap-Up", hint: "Kacher & Morales — gap ≥0.75× ATR14 on ≥1.5x volume, holds the gap" },
  { kind: "flag", cat: "Price & volume", clause: "bb_squeeze", label: "Volatility Squeeze", hint: "Bollinger band-width at/near a 6-month low — volatility contraction, direction-agnostic" },
  { kind: "flag", cat: "Price & volume", clause: "no_demand", label: "No-Demand day", hint: "Up-day on below-average volume — real demand didn't show up" },
  { kind: "flag", cat: "Price & volume", clause: "no_supply", label: "No-Supply day", hint: "Down-day on below-average volume — real supply pressure absent" },
  { kind: "min", cat: "Technicals", clause: "peer_rank_max", label: "Industry rank ≤", hint: "1 = best vs peers (RS)", suggest: 10, sort: "peer" },
  { kind: "flag", cat: "Technicals", clause: "sma150_rising", label: "SMA150 rising", hint: "Weinstein Stage 2 — 150-SMA today higher than 20 sessions ago, i.e. the 30-week MA is actually turning up, not flat/declining" },
  { kind: "min", cat: "Technicals", clause: "vs_sma150_max", label: "Extension above SMA150 ≤", hint: "(close/SMA150 − 1)×100 — caps how far price has already run, avoids chasing a Stage-3 blow-off", suggest: 25, unit: "%" },
  { kind: "flag", cat: "Technicals", clause: "vcp_ready", label: "VCP ready", hint: "Real contraction-count detector — ≥2 successive legs each tighter in range AND lighter in volume than the last, final leg <10% deep" },
  { kind: "min", cat: "Technicals", clause: "vcp_contractions_min", label: "VCP contractions ≥", hint: "Count of successive tightening legs detected (0 = none found)", suggest: 2 },
  { kind: "min", cat: "Technicals", clause: "group_hot_min", label: "Group movers % ≥", hint: "Share of the stock's industry (mcap ≥ ₹500 Cr, 6+ members) with a 4% burst in the last 10 sessions. 30+ = a hot group — the most consistent add-on in the track record", suggest: 30, unit: "%", sort: "groupHot" },
  { kind: "min", cat: "Quality", clause: "order_pct_min", label: "Orders won 30d % of sales ≥", hint: "Order wins announced in the last 30 days, added up, as a share of the company's yearly sales. 10+ = large for its size. Only orders whose value is stated in the filing, its letter or a headline are counted", suggest: 10, unit: "%", sort: "orderPct" },
  { kind: "min", cat: "Quality", clause: "order_book_years_min", label: "Order book ÷ yearly sales ≥", hint: "Order book management stated on the latest concall (last 200 days), divided by yearly sales. 2 = two years of current sales already in hand. Only companies whose transcript states an order book", suggest: 2, unit: "×", sort: "orderBook" },
  { kind: "min", cat: "Technicals", clause: "rs_1m_min", label: "1-month RS ≥", hint: "1–99 percentile of the 21-session return — short-term strength, moves before the 3–12 month RS does", suggest: 80, sort: "rs1m" },
  { kind: "min", cat: "Technicals", clause: "rs_chg_1m_min", label: "RS change (1M) ≥", hint: "RS today minus RS 21 sessions ago — names climbing the ranks", suggest: 10, sort: "rsChg" },
  { kind: "flag", cat: "Technicals", clause: "rs_line_high", label: "RS line at new high", hint: "Stock ÷ Nifty 500 at its highest in 252 sessions" },
  { kind: "flag", cat: "Technicals", clause: "rs_line_leads", label: "RS line leads price", hint: "RS line at a 252-session high while price is still below its own high — strength showing before the breakout" },
  { kind: "min", cat: "Technicals", clause: "ext_atr_max", label: "Extension ≤ (ATR)", hint: "(close − SMA50) ÷ ATR14. Under 4 = not stretched; 7+ = extended", suggest: 4, unit: "ATR", sort: "ext" },
  { kind: "min", cat: "Technicals", clause: "bursts_3m_min", label: "Burst days (3M) ≥", hint: "Days up 4%+ on rising volume in the last 63 sessions — stocks that move tend to move again", suggest: 2, sort: "bursts" },
  { kind: "min", cat: "Technicals", clause: "down_capture_max", label: "Down-capture ≤", hint: "Avg stock return ÷ avg Nifty 500 return on index down-days (6 months). Under 1 = falls less than the market", suggest: 0.6, unit: "×", sort: "downCap" },
  { kind: "flag", cat: "Technicals", clause: "stage2_breakout_recent", label: "Stage 1→2 breakout (10d)", hint: "Price crossed from below to fully above SMA50/150/200 within the last 10 sessions, on ≥1.5× volume the reclaim day — catches the turn as it happens" },

  { kind: "growth", cat: "Print", label: "Growth", hint: "Sales / PAT / EPS / OPM · YoY or QoQ" },
  { kind: "streak", cat: "Print", label: "Streak", hint: "Rising last N quarters, or PAT +ve" },
  { kind: "min", cat: "Print", clause: "opm_ttm_min", label: "OPM TTM ≥", hint: "Last 4Q OP / sales", suggest: 12, unit: "%" },
  { kind: "min", cat: "Print", clause: "sales_cagr_min", label: "Sales CAGR ≥", hint: "From stored annuals (~3–5Y)", suggest: 10, unit: "%" },
  { kind: "flag", cat: "Print", clause: "turnaround", label: "PAT turnaround", hint: "Prior Q −ve → last Q +ve" },
  { kind: "flag", cat: "Print", clause: "accel_sales", label: "Sales accelerating", hint: "YoY now > YoY last Q" },
  { kind: "flag", cat: "Print", clause: "accel_eps", label: "EPS accelerating", hint: "YoY now > YoY last Q" },
  { kind: "flag", cat: "Print", clause: "accel_opm", label: "OPM accelerating", hint: "YoY now > YoY last Q" },
  { kind: "flag", cat: "Print", clause: "year_eps_up", label: "EPS last year > prior", hint: "Annual EPS" },
  { kind: "flag", cat: "Print", clause: "latest_q", label: "Latest Q on file", hint: "Period end within ~140d" },

  { kind: "min", cat: "Quality", clause: "roe_min", label: "ROE ≥", hint: "Last year PAT / equity", suggest: 15, unit: "%", sort: "roe" },
  { kind: "min", cat: "Quality", clause: "roce_min", label: "ROCE ≥", hint: "EBIT / capital", suggest: 15, unit: "%", sort: "roce" },
  { kind: "min", cat: "Quality", clause: "de_max", label: "D/E ≤", hint: "Last year", suggest: 1 },
  { kind: "band", cat: "Quality", field: "pe", label: "PE", hint: "Trailing PE", lo: 0, hi: 40, sort: "pe" },
  { kind: "min", cat: "Quality", clause: "peg_max", label: "PEG ≤", hint: "PE / EPS YoY %", suggest: 1 },
  { kind: "band", cat: "Quality", field: "float_pct", label: "Free float", hint: "Float / shares", lo: 20, hi: 100, unit: "%" },
  { kind: "min", cat: "Quality", clause: "mcap_div_max", label: "Mcap diverge ≤", hint: "|our close×shares − Yahoo mcap| / Yahoo", suggest: 10, unit: "%" },
  { kind: "min", cat: "Quality", clause: "pledge_pct_max", label: "Pledge % ≤", hint: "NSE SHP promoter pledge — missing data fails clause", suggest: 5, unit: "%" },
  { kind: "min", cat: "Quality", clause: "inst_qoq_min", label: "Inst QoQ ≥", hint: "FII+DII pp change vs prior quarter — needs 2 quarters on file", suggest: 0, unit: "pp" },
  { kind: "min", cat: "Quality", clause: "insider_net_90d_min", label: "Insider net buy ≥", hint: "SEBI PIT Reg. 7 promoter/insider Buy − Sell value, trailing 90 days", suggest: 0, unit: "Cr" },
  { kind: "min", cat: "Quality", clause: "insider_cluster_min", label: "Insider cluster ≥", hint: "Distinct insiders on genuine open-market purchases, trailing 15 days — Lakonishok & Lee 2001: 3+ predicts ~2x the abnormal return of a single buyer", suggest: 3 },
  { kind: "min", cat: "Quality", clause: "rollover_pct_min", label: "F&O rollover ≥", hint: "% of near+next futures OI already in next-month contract", suggest: 30, unit: "%" },
  { kind: "min", cat: "Quality", clause: "max_pain_dist_pct_max", label: "Max pain dist ≤", hint: "|close − max pain strike| / close, nearest options expiry", suggest: 3, unit: "%" },
  { kind: "min", cat: "Quality", clause: "fii_holder_min", label: "FII holders ≥", hint: "Distinct FII/FPI entities, from the latest SHP filing's own shareholder count", suggest: 20 },
  { kind: "min", cat: "Quality", clause: "dii_holder_min", label: "DII holders ≥", hint: "Distinct domestic institutional entities (MF/insurance/banks/AIF), latest SHP filing", suggest: 10 },
  { kind: "min", cat: "Quality", clause: "public_pct_max", label: "Public holding ≤", hint: "NSE SHP — low public float = concentrated ownership", suggest: 50, unit: "%" },
  { kind: "min", cat: "Quality", clause: "beta_max", label: "Beta ≤", hint: "Volatility vs Nifty", suggest: 1.2 },
  { kind: "flag", cat: "Quality", clause: "fcf_pos", label: "FCF positive", hint: "CFO − |capex|" },
  { kind: "pick", cat: "Quality", clause: "sector_eq", label: "Sector", hint: "Our symbol_meta list", pick: "sector" },
  { kind: "pick", cat: "Quality", clause: "industry_eq", label: "Industry", hint: "Our symbol_meta list", pick: "industry" },
  { kind: "text", cat: "Quality", clause: "sector_has", label: "Sector contains", hint: "Case-insensitive substring, e.g. \"chem\"" },
  { kind: "text", cat: "Quality", clause: "industry_has", label: "Industry contains", hint: "Case-insensitive substring" },
];

const DESK_HIDE = new Set([
  "flag:above_ema20",
  "flag:above_ema50",
  "flag:above_sma50",
  "flag:above_sma150",
  "flag:above_sma200",
  "flag:ma_stack",
  "flag:trend_stack",
  "flag:pocket_pivot",
  "flag:buyable_gap_up",
  "flag:bb_squeeze",
  "flag:no_demand",
  "flag:no_supply",
  "flag:sma150_rising",
  "min:vs_sma150_max",
  "flag:vcp_ready",
  "min:vcp_contractions_min",
  "flag:stage2_breakout_recent",
]);

export const DESK_WIDGETS = WIDGETS.filter((w) => !DESK_HIDE.has(widgetKey(w)));

export function stampWidget(w: Widget): ScanClause {
  const id = uid();
  if (w.kind === "ret") return { id: "ret", value: encodeRet("1w", "ge", "5"), uid: id };
  if (w.kind === "growth") return { id: "growth", value: encodeGrowth("sales", "yoy", "ge", "15"), uid: id };
  if (w.kind === "streak") return { id: "streak", value: encodeStreak("sales", "3"), uid: id };
  if (w.kind === "band") return { id: "band", value: encodeBand(w.field, String(w.lo), String(w.hi)), uid: id };
  if (w.kind === "ma") return { id: "ma", value: encodeMa("sma", "50", "below"), uid: id };
  if (w.kind === "min") return { id: w.clause, value: w.suggest, uid: id };
  if (w.kind === "text" || w.kind === "pick") return { id: w.clause, value: "", uid: id };
  return { id: w.clause, value: w.clause === "no_circuit" ? 5 : true, uid: id };
}

export function emptyGroup(): ScanGroup {
  return { id: crypto.randomUUID(), mode: "all", clauses: [] };
}

export function uid(): string {
  return crypto.randomUUID();
}

export function clauseCount(groups: ScanGroup[]): number {
  return groups.reduce((n, g) => n + g.clauses.length, 0);
}

export function encodeRet(tf: string, op: string, a: string, b = ""): string {
  return op === "between" ? `${tf}|between|${a}|${b}` : `${tf}|${op}|${a}`;
}

export function encodeBand(field: string, lo: string, hi: string): string {
  return `${field}|${lo}|${hi}`;
}

export function encodeMa(kind: string, period: string, op: string, a = "", b = ""): string {
  if (op === "below_pct" || op === "above_pct") return `${kind}|${period}|${op}|${a}|${b}`;
  if (op === "below_min" || op === "above_min") return `${kind}|${period}|${op}|${a}`;
  return `${kind}|${period}|${op}`;
}

export const MA_PERIODS: Record<string, string[]> = {
  sma: ["50", "150", "200"],
  ema: ["20", "50"],
};

export const MA_OPS: { id: string; label: string }[] = [
  { id: "below", label: "Below price" },
  { id: "below_pct", label: "Below price by 0–10%" },
  { id: "below_min", label: "Below price by 10%+" },
  { id: "above", label: "Above price" },
  { id: "above_pct", label: "Above price by 0–10%" },
  { id: "above_min", label: "Above price by 10%+" },
];

export function encodeGrowth(metric: string, period: string, op: string, a: string, b = ""): string {
  return op === "between" ? `${metric}|${period}|between|${a}|${b}` : `${metric}|${period}|${op}|${a}`;
}

export function encodeStreak(metric: string, n: string): string {
  return `${metric}|${n}`;
}

export function parsePipe(v: unknown): string[] {
  return String(v ?? "").split("|");
}

const TF_L: Record<string, string> = { "1d": "1D", "1w": "1W", "1m": "1M", "3m": "3M", "6m": "6M", "1y": "1Y" };
const OP_L: Record<string, string> = { ge: "≥", le: "≤", between: "↔" };
const MET_L: Record<string, string> = { sales: "Sales", pat: "PAT", eps: "EPS", opm: "OPM", pat_pos: "PAT +ve" };

export function clauseCaption(c: ScanClause): string {
  if (c.id === "ret") {
    const [tf, op, a, b] = parsePipe(c.value);
    if (op === "between") return `${TF_L[tf] ?? tf} ${a}–${b}%`;
    return `${TF_L[tf] ?? tf} ${OP_L[op] ?? op} ${a}%`;
  }
  if (c.id === "ma") {
    const [kind, period, op] = parsePipe(c.value);
    const name = `${(kind ?? "sma").toUpperCase()} ${period ?? "50"}`;
    if (op === "below") return `${name} below price`;
    if (op === "above") return `${name} above price`;
    if (op === "below_pct") return `${name} below 0–10%`;
    if (op === "above_pct") return `${name} above 0–10%`;
    if (op === "below_min") return `${name} below 10%+`;
    if (op === "above_min") return `${name} above 10%+`;
    return name;
  }
  if (c.id === "band") {
    const [f, lo, hi] = parsePipe(c.value);
    const name =
      f === "from_high"
        ? "% from 52W high"
        : f === "from_low"
          ? "% from 52W low"
          : f === "float_pct"
            ? "Float"
            : f.toUpperCase();
    return `${name} ${lo}–${hi}`;
  }
  if (c.id === "growth") {
    const [m, p, op, a, b] = parsePipe(c.value);
    if (op === "between") return `${MET_L[m] ?? m} ${p.toUpperCase()} ${a}–${b}%`;
    return `${MET_L[m] ?? m} ${p.toUpperCase()} ${OP_L[op] ?? op} ${a}%`;
  }
  if (c.id === "streak") {
    const [m, n] = parsePipe(c.value);
    return m === "pat_pos" ? `PAT +ve ${n}Q` : `${MET_L[m] ?? m} up ${n}Q`;
  }
  const w = WIDGETS.find((x) => x.kind === "flag" && x.clause === c.id);
  if (w) return w.label;
  const mn = WIDGETS.find((x): x is Extract<Widget, { kind: "min" }> => x.kind === "min" && x.clause === c.id);
  if (mn) return `${mn.label} ${c.value}${mn.unit ? ` ${mn.unit}` : ""}`;
  const tx = WIDGETS.find((x): x is Extract<Widget, { kind: "text" }> => x.kind === "text" && x.clause === c.id);
  if (tx) return `${tx.label} ${c.value ?? ""}`;
  return `${c.id} ${c.value ?? ""}`;
}

/** Legacy atom ids from earlier scans still render. */
export const LEGACY_LABEL: Record<string, string> = {
  rs_min: "RS ≥",
  rs_max: "RS ≤",
  chg_1w_min: "1W % ≥",
  chg_1w_max: "1W % ≤",
  chg_1d_min: "1D % ≥",
  chg_1m_min: "1M % ≥",
  price_min: "Price ≥",
  price_max: "Price ≤",
  mcap_min: "Mcap ≥",
  mcap_max: "Mcap ≤",
  above_sma200: "Above SMA200",
  above_sma150: "Above SMA150",
  above_sma50: "Above SMA50",
  ma_stack: "MA stack",
  trend_stack: "Trend stack (Minervini)",
};
