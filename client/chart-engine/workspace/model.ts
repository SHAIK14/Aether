/** Workspace state that is saved through the Storage plug. */

import type { IndicatorInstance } from "../engine";
import type { EventCategory } from "../connectors";
import { DEFAULT_STYLE, type ChartStyle, type ChartType, type Interval, type ScaleMode } from "../types";

export interface Watchlist {
  id: string;
  name: string;
  symbols: string[];
}

export type AlertKind = "above" | "below" | "changeUp" | "changeDown";

export interface PriceAlert {
  id: string;
  symbol: string;
  kind: AlertKind;
  /** Price for above/below; percent for change alerts. */
  value: number;
  note?: string;
  active: boolean;
  createdAt: number;
  triggeredAt?: number;
  triggeredPrice?: number;
}

/** A script's alert() lines (and new scan() matches) watched for some stocks, or every
 * liquid stock (symbols = null, checked by the host's server after the close). */
export interface ScriptAlert {
  id: string;
  scriptId: string;
  name: string;
  code: string;
  symbols: string[] | null;
  active: boolean;
  createdAt: number;
  /** Written by the server: last trading date checked, hits then, and any script error. */
  lastRun?: string;
  lastHits?: number;
  error?: string;
}

/** One line in the alert log (newest first). The server adds to it too. */
export interface AlertLogEntry {
  time: number;
  symbol: string;
  text: string;
  source: "price" | "script" | "scan";
  name?: string;
  note?: string;
}

export interface ChartConfig {
  symbol: string;
  interval: Interval;
  chartType: ChartType;
  scaleMode: ScaleMode;
  indicators: IndicatorInstance[];
  compare: string[];
  /** Insight layers switched on (ids from the host's InsightFeed). */
  layers: string[];
}

/** Charts on screen: 1, 2 (side by side), 3, 4 (2×2), 6 (3×2), 8 (4×2). */
export type GridSize = 1 | 2 | 3 | 4 | 6 | 8;
export const GRID_SIZES: GridSize[] = [1, 2, 3, 4, 6, 8];
export const MAX_CHARTS = 8;

export type WatchColumn = "last" | "chg" | "chgPct" | "volume";

export interface LayoutState {
  cols: GridSize;
  active: number;
  /** Changing the symbol in one chart changes it in all. */
  linkSymbol: boolean;
  linkCrosshair: boolean;
  charts: ChartConfig[];
  listId: string | null;
  /** "list", "alerts", or the id of a host tab. */
  sideTab: string;
  magnet: boolean;
  /** Event categories drawn as badges on every chart. */
  badges: EventCategory[];
  style: ChartStyle;
  showVolume: boolean;
  favoriteIntervals: string[];
  favoriteTools: string[];
  /** Last tool used in each drawing group (the rail shows it). */
  groupTool: Record<string, string>;
  watchColumns: WatchColumn[];
}

/** A named, saved copy of the whole workspace layout. */
export interface SavedLayout {
  id: string;
  name: string;
  savedAt: number;
  layout: LayoutState;
}

/** Watchlist entries starting with this are section headers (TradingView convention). */
export const SECTION_PREFIX = "###";
export const isSection = (entry: string) => entry.startsWith(SECTION_PREFIX);
export const sectionName = (entry: string) => entry.slice(SECTION_PREFIX.length).trim();

export const FLAG_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#a855f7", "#f59e0b", "#06b6d4", "#ec4899"] as const;

export const EVENT_LABELS: Record<EventCategory, string> = {
  catalyst: "Catalysts (orders, deals, approvals…)",
  results: "Results and concalls",
  signal: "Signals (pocket pivots, breakouts, volume records)",
  insider: "Insider trades",
  deal: "Bulk / block deals",
  corporate: "Corporate (dividends, management…)",
  news: "News",
  price: "Price events (bursts, gaps, highs)",
  other: "Press releases",
};

export const KEYS = {
  layout: "layout",
  layouts: "layouts",
  scripts: "scripts",
  flags: "flags",
  notes: (symbol: string) => `notes:${symbol}`,
  watchlists: "watchlists",
  alerts: "alerts",
  scriptAlerts: "scriptAlerts",
  alertsLog: "alertsLog",
  scans: "scans",
  drawings: (symbol: string) => `drawings:${symbol}`,
} as const;

export const DEFAULT_INDICATORS: Omit<IndicatorInstance, "uid">[] = [
  { id: "ema", params: { length: 21, source: "close", color: "#f59e0b" }, visible: true },
  { id: "sma", params: { length: 50, source: "close", color: "#2962ff" }, visible: true },
  { id: "sma", params: { length: 200, source: "close", color: "#ef4444" }, visible: true },
];

export function defaultChart(symbol: string): ChartConfig {
  return {
    symbol,
    interval: "1D",
    chartType: "candle",
    scaleMode: "linear",
    indicators: DEFAULT_INDICATORS.map((i, n) => ({ ...i, uid: `default-${n}` })),
    compare: [],
    layers: [],
  };
}

export function defaultLayout(symbol: string): LayoutState {
  return {
    cols: 1,
    active: 0,
    linkSymbol: false,
    linkCrosshair: true,
    charts: Array.from({ length: MAX_CHARTS }, () => defaultChart(symbol)),
    listId: null,
    sideTab: "list",
    magnet: true,
    badges: ["catalyst", "results", "signal", "insider", "deal"],
    style: DEFAULT_STYLE,
    showVolume: true,
    favoriteIntervals: ["5m", "15m", "1h", "1D", "1W"],
    favoriteTools: ["trendline", "hline", "fib", "rect", "long"],
    groupTool: {},
    watchColumns: ["last", "chgPct"],
  };
}

/** Saved layouts from older versions lack newer fields; fill them in. */
export function upgradeLayout(saved: Partial<LayoutState> | null, symbol: string): LayoutState {
  const base = defaultLayout(symbol);
  if (!saved) return base;
  const charts = (saved.charts ?? []).map((c) => ({ ...c, layers: c.layers ?? [] }));
  while (charts.length < MAX_CHARTS) charts.push(defaultChart(charts[0]?.symbol ?? symbol));
  return { ...base, ...saved, charts, style: { ...DEFAULT_STYLE, ...saved.style }, cols: (GRID_SIZES.includes(saved.cols as GridSize) ? saved.cols : 1) as GridSize };
}

/** "RELIANCE, tcs\nNSE:INFY  hdfcbank" → ["RELIANCE", "TCS", "INFY", "HDFCBANK"], de-duplicated. */
export function parseTickers(text: string): string[] {
  const seen = new Set<string>();
  for (const raw of text.split(/[\s,;|]+/)) {
    const t = raw.trim().toUpperCase().replace(/^(NSE|BSE):/, "").replace(/\.(NS|BO)$/, "");
    if (/^[A-Z0-9&_-]{1,20}$/.test(t)) seen.add(t);
  }
  return [...seen];
}

let n = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(n++).toString(36)}`;

export function alertText(a: Pick<PriceAlert, "kind" | "value" | "symbol">): string {
  switch (a.kind) {
    case "above":
      return `${a.symbol} crosses above ${a.value}`;
    case "below":
      return `${a.symbol} crosses below ${a.value}`;
    case "changeUp":
      return `${a.symbol} up ${a.value}% on the day`;
    case "changeDown":
      return `${a.symbol} down ${a.value}% on the day`;
  }
}

export function alertHit(a: PriceAlert, last: number, changePct: number): boolean {
  switch (a.kind) {
    case "above":
      return last >= a.value;
    case "below":
      return last <= a.value;
    case "changeUp":
      return changePct >= a.value;
    case "changeDown":
      return changePct <= -a.value;
  }
}
