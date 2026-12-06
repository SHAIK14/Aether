/** Workspace state that is saved through the Storage plug. */

import type { IndicatorInstance } from "../engine";
import type { EventCategory } from "../connectors";
import {
  DEFAULT_STYLE,
  type ChartStyle,
  type ChartType,
  type Interval,
  type ScaleMode,
} from "../types";

export interface Watchlist {
  id: string;
  name: string;
  symbols: string[];
}

export type AlertKind =
  "above" | "below" | "changeUp" | "changeDown" | "lineCross";

/** A drawn line (trendline, ray or horizontal line): two points, extended both ways. */
export interface AlertLine {
  t1: number;
  p1: number;
  t2: number;
  p2: number;
}

/** The line's price at time t (seconds): straight-line extension through its two points. */
export function lineValue(l: AlertLine, t: number): number {
  if (l.t2 === l.t1) return l.p1;
  return l.p1 + ((l.p2 - l.p1) * (t - l.t1)) / (l.t2 - l.t1);
}

export interface PriceAlert {
  id: string;
  symbol: string;
  kind: AlertKind;
  /** Price for above/below; percent for change alerts; the line's price when set for lineCross. */
  value: number;
  /** lineCross: the drawn line, and which side of it price must reach. */
  line?: AlertLine;
  side?: "above" | "below";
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
  /** Changing the timeframe in one chart changes it in all. */
  linkInterval?: boolean;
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
export const sectionName = (entry: string) =>
  entry.slice(SECTION_PREFIX.length).trim();

export const FLAG_COLORS = [
  "#ef4444",
  "#3b82f6",
  "#22c55e",
  "#a855f7",
  "#f59e0b",
  "#06b6d4",
  "#ec4899",
] as const;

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
  dataPanel: "dataPanel",
  templates: "templates",
  drawings: (symbol: string) => `drawings:${symbol}`,
} as const;

export const DEFAULT_INDICATORS: Omit<IndicatorInstance, "uid">[] = [
  {
    id: "ema",
    params: { length: 21, source: "close", color: "#f59e0b" },
    visible: true,
  },
  {
    id: "sma",
    params: { length: 50, source: "close", color: "#2962ff" },
    visible: true,
  },
  {
    id: "sma",
    params: { length: 200, source: "close", color: "#ef4444" },
    visible: true,
  },
];

export function defaultChart(symbol: string): ChartConfig {
  return {
    symbol,
    interval: "1D",
    chartType: "candle",
    scaleMode: "linear",
    indicators: DEFAULT_INDICATORS.map((i, n) => ({
      ...i,
      uid: `default-${n}`,
    })),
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
    linkInterval: false,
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
export function upgradeLayout(
  saved: Partial<LayoutState> | null,
  symbol: string,
): LayoutState {
  const base = defaultLayout(symbol);
  if (!saved) return base;
  const charts = (saved.charts ?? []).map((c) => ({
    ...c,
    layers: c.layers ?? [],
  }));
  while (charts.length < MAX_CHARTS)
    charts.push(defaultChart(charts[0]?.symbol ?? symbol));
  return {
    ...base,
    ...saved,
    charts,
    style: { ...DEFAULT_STYLE, ...saved.style },
    cols: (GRID_SIZES.includes(saved.cols as GridSize)
      ? saved.cols
      : 1) as GridSize,
  };
}

/** "RELIANCE, tcs\nNSE:INFY  hdfcbank" → ["RELIANCE", "TCS", "INFY", "HDFCBANK"], de-duplicated. */
export function parseTickers(text: string): string[] {
  const seen = new Set<string>();
  for (const raw of text.split(/[\s,;|]+/)) {
    const t = raw
      .trim()
      .toUpperCase()
      .replace(/^(NSE|BSE):/, "")
      .replace(/\.(NS|BO)$/, "");
    if (/^[A-Z0-9&_-]{1,20}$/.test(t)) seen.add(t);
  }
  return [...seen];
}

let n = 0;
export const newId = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${(n++).toString(36)}`;

export function alertText(
  a: Pick<PriceAlert, "kind" | "value" | "symbol"> &
    Partial<Pick<PriceAlert, "side">>,
): string {
  switch (a.kind) {
    case "above":
      return `${a.symbol} crosses above ${a.value}`;
    case "below":
      return `${a.symbol} crosses below ${a.value}`;
    case "changeUp":
      return `${a.symbol} up ${a.value}% on the day`;
    case "changeDown":
      return `${a.symbol} down ${a.value}% on the day`;
    case "lineCross":
      return `${a.symbol} crosses ${a.side ?? "above"} the drawn line`;
  }
}

/** nowSec: the quote's time, so a sloped line is read where it is today. */
export function alertHit(
  a: PriceAlert,
  last: number,
  changePct: number,
  nowSec = Date.now() / 1000,
): boolean {
  switch (a.kind) {
    case "lineCross": {
      if (!a.line) return false;
      const v = lineValue(a.line, nowSec);
      return a.side === "below" ? last <= v : last >= v;
    }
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

// ---- indicator alerts without writing a script ---------------------------------------
// Each preset writes a one-line script with alert(...), saved as a script alert: checked
// on the open daily chart and on the server after every close (same as script alerts).

export interface IndicatorPreset {
  id: string;
  label: string;
  params: { key: string; label: string; default: number }[];
  build(p: Record<string, number>): { name: string; code: string };
}

export const INDICATOR_ALERTS: IndicatorPreset[] = [
  {
    id: "rsi_up",
    label: "RSI crosses above",
    params: [
      { key: "n", label: "Length", default: 14 },
      { key: "x", label: "Level", default: 70 },
    ],
    build: (p) => ({
      name: `RSI ${p.n} above ${p.x}`,
      code: `alert(crossover(rsi(close, ${p.n}), ${p.x}), "RSI ${p.n} crossed above ${p.x}")`,
    }),
  },
  {
    id: "rsi_dn",
    label: "RSI crosses below",
    params: [
      { key: "n", label: "Length", default: 14 },
      { key: "x", label: "Level", default: 30 },
    ],
    build: (p) => ({
      name: `RSI ${p.n} below ${p.x}`,
      code: `alert(crossunder(rsi(close, ${p.n}), ${p.x}), "RSI ${p.n} crossed below ${p.x}")`,
    }),
  },
  {
    id: "ema_up",
    label: "Close crosses above EMA",
    params: [{ key: "n", label: "EMA", default: 21 }],
    build: (p) => ({
      name: `Above EMA ${p.n}`,
      code: `alert(crossover(close, ema(close, ${p.n})), "Closed above EMA ${p.n}")`,
    }),
  },
  {
    id: "ema_dn",
    label: "Close crosses below EMA",
    params: [{ key: "n", label: "EMA", default: 21 }],
    build: (p) => ({
      name: `Below EMA ${p.n}`,
      code: `alert(crossunder(close, ema(close, ${p.n})), "Closed below EMA ${p.n}")`,
    }),
  },
  {
    id: "sma_up",
    label: "Close crosses above SMA",
    params: [{ key: "n", label: "SMA", default: 50 }],
    build: (p) => ({
      name: `Above SMA ${p.n}`,
      code: `alert(crossover(close, sma(close, ${p.n})), "Closed above SMA ${p.n}")`,
    }),
  },
  {
    id: "sma_dn",
    label: "Close crosses below SMA",
    params: [{ key: "n", label: "SMA", default: 50 }],
    build: (p) => ({
      name: `Below SMA ${p.n}`,
      code: `alert(crossunder(close, sma(close, ${p.n})), "Closed below SMA ${p.n}")`,
    }),
  },
  {
    id: "macd_up",
    label: "MACD crosses above signal",
    params: [],
    build: () => ({
      name: "MACD bullish cross",
      code: `m = ema(close, 12) - ema(close, 26)\nalert(crossover(m, ema(m, 9)), "MACD crossed above its signal")`,
    }),
  },
  {
    id: "macd_dn",
    label: "MACD crosses below signal",
    params: [],
    build: () => ({
      name: "MACD bearish cross",
      code: `m = ema(close, 12) - ema(close, 26)\nalert(crossunder(m, ema(m, 9)), "MACD crossed below its signal")`,
    }),
  },
  {
    id: "vol",
    label: "Volume spike",
    params: [{ key: "x", label: "× 50-day avg", default: 2 }],
    build: (p) => ({
      name: `Volume ${p.x}× average`,
      code: `alert(volume >= sma(volume, 50) * ${p.x}, "Volume ${p.x}× the 50-day average")`,
    }),
  },
  {
    id: "hi52",
    label: "New 52-week closing high",
    params: [],
    build: () => ({
      name: "New 52-week high",
      code: `alert(close > highest(close, 252)[1], "New 52-week closing high")`,
    }),
  },
  {
    id: "news_good",
    label: "Good news (news engine)",
    params: [],
    build: () => ({
      name: "Good news",
      code: `alert(event("good") > 0, "Good news: a positive story of priority 50+")`,
    }),
  },
  {
    id: "news_bad",
    label: "Bad news (news engine)",
    params: [],
    build: () => ({
      name: "Bad news",
      code: `alert(event("bad") > 0, "Bad news: a negative story of priority 50+")`,
    }),
  },
];

/** A saved indicator set (and insight layers) to apply to any chart in one click. */
export interface ChartTemplate {
  id: string;
  name: string;
  indicators: IndicatorInstance[];
  layers: string[];
  chartType?: ChartType;
}
