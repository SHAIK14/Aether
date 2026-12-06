/** Every number Aether shows, defined once: label, group, how it is computed, and how
 * to print it. Used by the chart's data panel (hover a row), the scanner columns and
 * the /glossary page. Keys are the scanner's field names (server: ScanHit). */

export type Fmt = "price" | "pct" | "signedPct" | "num" | "int" | "cr" | "bool" | "text" | "x" | "pp" | "vol";

export interface DataDef {
  key: string;
  label: string;
  group: DataGroup;
  def: string;
  fmt: Fmt;
  /** For signed numbers: green when above 0. */
  tone?: boolean;
}

export const DATA_GROUPS = ["Price", "Trend & strength", "Momentum & setups", "Volume & delivery", "Volatility", "Fundamentals", "Ownership", "F&O", "Catalysts"] as const;
export type DataGroup = (typeof DATA_GROUPS)[number];

const D = (key: string, label: string, group: DataGroup, fmt: Fmt, def: string, tone = false): DataDef => ({ key, label, group, fmt, def, tone });

export const DATA: DataDef[] = [
  // Price
  D("close", "Close", "Price", "price", "Last end-of-day close (NSE), adjusted for splits and bonuses."),
  D("change_pct", "Day change", "Price", "signedPct", "Close vs the previous close, in %.", true),
  D("chg_1w", "1 week", "Price", "signedPct", "Return over the last 5 sessions.", true),
  D("chg_1m", "1 month", "Price", "signedPct", "Return over the last 21 sessions.", true),
  D("chg_3m", "3 months", "Price", "signedPct", "Return over the last 63 sessions.", true),
  D("chg_6m", "6 months", "Price", "signedPct", "Return over the last 126 sessions.", true),
  D("pct_from_52w", "From 52-week high", "Price", "signedPct", "How far the close is below the highest high of the last 252 sessions. 0 = at the high.", true),
  D("market_cap_cr", "Market cap", "Price", "cr", "Shares outstanding × close, in ₹ crore."),
  D("tv_cr", "Traded value", "Price", "cr", "Close × volume today, in ₹ crore: can you trade it without moving the price?"),
  // Trend & strength
  D("rs_rating", "RS rating", "Trend & strength", "int", "Relative strength 1–99: weighted 3/6/9/12-month return (latest quarter counted twice) ranked against every NSE stock. 80+ = top fifth."),
  D("rs_1m", "RS 1-month", "Trend & strength", "int", "The same ranking on the last 21 sessions only: who is leading right now."),
  D("rs_chg_1m", "RS change (1M)", "Trend & strength", "int", "RS rating today minus a month ago. Rising = gaining on the market.", true),
  D("rs_line_high", "RS line at a new high", "Trend & strength", "bool", "The stock ÷ Nifty 500 line is at its 52-week high: outperforming at its best."),
  D("rs_line_leads", "RS line leads price", "Trend & strength", "bool", "The RS line made a new high before the price did: a classic sign of strength under the surface."),
  D("above_sma50", "Above 50-day average", "Trend & strength", "bool", "Close above its 50-session simple moving average."),
  D("above_sma150", "Above 150-day average", "Trend & strength", "bool", "Close above its 150-session simple moving average."),
  D("above_sma200", "Above 200-day average", "Trend & strength", "bool", "Close above its 200-session simple moving average: the long-term trend."),
  D("above_ema20", "Above 20-day EMA", "Trend & strength", "bool", "Close above its 20-session exponential average: the short-term trend."),
  D("trend_stack", "Trend stack", "Trend & strength", "bool", "50 > 150 > 200-day averages, all in order: a clean uptrend (Minervini's template)."),
  D("sma150_rising", "150-day rising", "Trend & strength", "bool", "The 150-day average is higher than a month ago."),
  D("stage2_breakout_recent", "Recent stage-2 breakout", "Trend & strength", "bool", "Moved from a base (stage 1) into an uptrend (stage 2) in recent sessions."),
  D("stage2_days_since", "Days since stage-2 start", "Trend & strength", "int", "Sessions since the stage-2 transition."),
  D("down_capture", "Down capture", "Trend & strength", "num", "Average move on days the Nifty 500 fell ÷ the index's average move on those days. Below 1 = falls less than the market."),
  D("peer_rank", "Rank in its industry", "Trend & strength", "int", "Position by RS rating among stocks of the same industry (1 = strongest)."),
  // Momentum & setups
  D("fuel_state", "Fuel", "Momentum & setups", "text", "Where the stock is in its move: coiled, resting, basing, just started, running or extended (from range, stretch and recent bursts)."),
  D("run_pct", "Run from 3-month low", "Momentum & setups", "signedPct", "How far above the lowest low of the last 63 sessions.", true),
  D("ext_atr", "Stretch above 50-day (ATR)", "Momentum & setups", "num", "(Close − 50-day average) ÷ ATR(14). Above ~4 is extended; buying there has a poor track record."),
  D("bursts_3m", "Bursts (3 months)", "Momentum & setups", "int", "Days up 4%+ on rising volume in the last 63 sessions."),
  D("days_since_burst", "Days since last burst", "Momentum & setups", "int", "Sessions since the last 4%+ day on rising volume."),
  D("vcp_ready", "VCP ready", "Momentum & setups", "bool", "Volatility contraction pattern: each pullback in the base smaller than the last, now tight near the pivot."),
  D("vcp_contractions", "VCP contractions", "Momentum & setups", "int", "Number of shrinking pullbacks in the current base."),
  D("pocket_pivot", "Pocket pivot", "Momentum & setups", "bool", "An up day whose volume beats every down day's volume of the last 10 sessions."),
  D("buyable_gap_up", "Buyable gap up", "Momentum & setups", "bool", "Gapped up on heavy volume and held the gap."),
  D("bb_squeeze", "Bollinger squeeze", "Momentum & setups", "bool", "Bollinger bands at their narrowest in months: a quiet spell that often ends in a big move."),
  D("group_hot_pct", "Group movers", "Momentum & setups", "pct", "Share of its industry (₹500 Cr+ stocks) with a 4% up-burst in the last 10 sessions. High = the group is moving."),
  D("conviction_5d", "Conviction 5d", "Momentum & setups", "num", "Sum of daily % move × volume ÷ average volume over 5 sessions: moves made on volume count more.", true),
  D("conviction_22d", "Conviction 22d", "Momentum & setups", "num", "The same over 22 sessions.", true),
  // Volume & delivery
  D("volume", "Volume", "Volume & delivery", "vol", "Shares traded today."),
  D("rvol", "Relative volume", "Volume & delivery", "x", "Today's volume ÷ the 20-session average. 2× = twice the usual."),
  D("updown_vol_ratio", "Up/down volume", "Volume & delivery", "num", "Volume on up days ÷ volume on down days, last 50 sessions. Above 1 = accumulation."),
  D("acc_dis", "Acc/Dis grade", "Volume & delivery", "text", "A (heavy buying) to E (heavy selling), from price-volume action over 13 weeks."),
  D("no_demand", "No demand bar", "Volume & delivery", "bool", "An up bar on lower volume than the last two: buyers are not stepping up."),
  D("no_supply", "No supply bar", "Volume & delivery", "bool", "A down bar on lower volume than the last two: sellers are drying up."),
  D("delivery_pct", "Delivery", "Volume & delivery", "pct", "Share of today's volume taken as delivery (not squared off the same day)."),
  D("deliv_avg_pct", "Delivery 20-day avg", "Volume & delivery", "pct", "Average delivery % over 20 sessions."),
  D("deliv_ratio", "Delivery vs own norm", "Volume & delivery", "x", "20-day delivery % ÷ the stock's 90-day delivery %. Above 1.3 = unusually strong holding."),
  // Volatility
  D("adr", "ADR", "Volatility", "pct", "Average daily range over 20 sessions: (high − low) ÷ close. How much it usually moves in a day."),
  D("atr14", "ATR (14)", "Volatility", "price", "Average true range over 14 sessions, in rupees: includes gaps."),
  D("atr_pct", "ATR %", "Volatility", "pct", "ATR(14) ÷ close."),
  D("bb_width_pct", "Bollinger width", "Volatility", "pct", "Distance between the bands ÷ the middle band."),
  D("beta", "Beta", "Volatility", "num", "Sensitivity to the market: 1.5 = moves about 1.5× the index."),
  // Fundamentals
  D("sales_yoy", "Sales growth (YoY)", "Fundamentals", "signedPct", "Latest quarter's sales vs the same quarter a year ago.", true),
  D("pat_yoy", "Profit growth (YoY)", "Fundamentals", "signedPct", "Latest quarter's net profit vs the same quarter a year ago.", true),
  D("opm_pct", "Operating margin", "Fundamentals", "pct", "Operating profit ÷ sales, latest quarter."),
  D("roe", "ROE", "Fundamentals", "pct", "Net profit ÷ shareholders' equity, last full year."),
  D("roce", "ROCE", "Fundamentals", "pct", "Operating profit (EBIT) ÷ (equity + debt − cash), last full year."),
  D("de", "Debt / equity", "Fundamentals", "num", "Total debt ÷ shareholders' equity."),
  D("trailing_pe", "P/E", "Fundamentals", "num", "Price ÷ the last four quarters' earnings per share."),
  D("order_pct", "Orders won (30d)", "Fundamentals", "pct", "Order wins announced in the last 30 days ÷ yearly sales. 10%+ = large for its size."),
  D("order_book_years", "Order book", "Fundamentals", "x", "Order book stated on the last concall ÷ yearly sales: years of work in hand."),
  // Ownership
  D("promoter_pledge_pct", "Promoter pledge", "Ownership", "pct", "Share of promoter holding pledged with lenders. High pledge = forced-selling risk."),
  D("public_pct", "Public holding", "Ownership", "pct", "Share held by the public (not promoters or institutions)."),
  D("inst_qoq_pp", "Institutions (QoQ)", "Ownership", "pp", "Change in FII + DII holding vs the previous quarter, in percentage points.", true),
  D("fii_holder_count", "FII holders", "Ownership", "int", "Number of foreign institutions holding, from the shareholding filing."),
  D("dii_holder_count", "DII holders", "Ownership", "int", "Number of domestic institutions (mutual funds, insurers…) holding."),
  D("insider_net_90d_cr", "Insider net (90d)", "Ownership", "cr", "Market buys minus sells by promoters and insiders in 90 days (SEBI filings), ₹ crore.", true),
  D("insider_cluster_count", "Insiders buying", "Ownership", "int", "Distinct insiders who bought in the last 90 days."),
  // F&O
  D("is_fno", "In F&O", "F&O", "bool", "Has futures and options on NSE."),
  D("fno_ban", "In F&O ban", "F&O", "bool", "Open interest crossed 95% of the limit: no new positions until it falls."),
  D("pcr", "Put/call ratio", "F&O", "num", "Put open interest ÷ call open interest, nearest expiry."),
  D("rollover_pct", "Rollover", "F&O", "pct", "Share of futures open interest already in next month's contract."),
  D("max_pain_strike", "Max pain", "F&O", "price", "The strike where option buyers lose the most at expiry."),
  // Catalysts
  D("story", "Top story (30d)", "Catalysts", "text", "The most important news-engine story of the last 30 days (filings, orders, results, deals, ratings)."),
  D("story_priority", "Story priority (7d)", "Catalysts", "int", "Highest story priority of the last 7 days, 0–100: base for the type + size + source trust. 50+ is worth reading."),
];

export const DATA_BY_KEY: Record<string, DataDef> = Object.fromEntries(DATA.map((d) => [d.key, d]));

const nf = (d: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d });

/** Print a value the way its definition says. */
export function formatValue(def: DataDef, v: unknown): string {
  if (v == null || v === "") return "—";
  if (def.fmt === "bool") return v ? "Yes" : "No";
  if (def.fmt === "text") return String(v);
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  switch (def.fmt) {
    case "price":
      return nf(2).format(n);
    case "pct":
      return `${nf(1).format(n)}%`;
    case "signedPct":
      return `${n > 0 ? "+" : ""}${nf(1).format(n)}%`;
    case "pp":
      return `${n > 0 ? "+" : ""}${nf(1).format(n)} pp`;
    case "cr":
      return `₹${nf(Math.abs(n) >= 100 ? 0 : 1).format(n)} Cr`;
    case "x":
      return `${nf(2).format(n)}×`;
    case "vol":
      return n >= 1e7 ? `${nf(2).format(n / 1e7)} Cr` : n >= 1e5 ? `${nf(2).format(n / 1e5)} L` : nf(0).format(n);
    case "int":
      return nf(0).format(n);
    default:
      return nf(2).format(n);
  }
}

/** Default data-panel rows (the rest are one click away in "Customise"). */
export const DEFAULT_PANEL = [
  "close", "change_pct", "pct_from_52w", "market_cap_cr",
  "rs_rating", "rs_line_high", "trend_stack", "above_sma50",
  "fuel_state", "ext_atr", "group_hot_pct",
  "rvol", "updown_vol_ratio", "delivery_pct", "deliv_ratio",
  "adr", "atr_pct",
  "sales_yoy", "pat_yoy", "opm_pct", "roe", "trailing_pe",
  "promoter_pledge_pct", "inst_qoq_pp", "insider_net_90d_cr",
  "is_fno", "pcr",
  "story", "story_priority",
];
