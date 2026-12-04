/** Shared data shapes. Nothing here knows about Aether, a broker or a chart library. */

/** "1m", "45m", "2h", "1D", "1W", "1M" (see util/interval.ts). */
export type Interval = string;

export type ChartType = "candle" | "hollow" | "heikin" | "bar" | "line" | "area" | "renko" | "range" | "linebreak" | "baseline" | "columns" | "stepline" | "footprint";

/** How the chart looks (the gear dialog). Colours left empty follow the theme. */
export interface ChartStyle {
  upColor?: string;
  downColor?: string;
  /** Candle outlines in the body colour (TradingView default). */
  borders: boolean;
  wicks: boolean;
  gridVertical: boolean;
  gridHorizontal: boolean;
  /** Pixels per bar when a symbol loads. */
  barSpacing: number;
  /** Dotted line and label at the last price. */
  lastPriceLine: boolean;
  /** Crosshair snaps to the close. */
  crosshairMagnet: boolean;
  background?: string;
  /** Status line (legend) parts. */
  legendOhlc: boolean;
  legendIndicators: boolean;
  /** Show the events popup when hovering a bar. */
  eventPopup: boolean;
}

export const DEFAULT_STYLE: ChartStyle = {
  borders: true,
  wicks: true,
  gridVertical: true,
  gridHorizontal: true,
  barSpacing: 7,
  lastPriceLine: true,
  crosshairMagnet: false,
  legendOhlc: true,
  legendIndicators: true,
  eventPopup: true,
};

/** Linear, logarithmic, percent from the first visible bar, or indexed to 100. */
export type ScaleMode = "linear" | "log" | "percent" | "indexed";

/** One price bar. `time` is UTC seconds; for daily bars, 00:00 UTC of the session date. */
export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  /** Order flow, when the feed knows it (live ticks classified by the tick rule). */
  buyVolume?: number;
  sellVolume?: number;
  /** Pending quantity on the bid / ask side of the order book at the bar's close. */
  bidQty?: number;
  askQty?: number;
  /** Footprint: [price, buy volume, sell volume] traded inside this bar. */
  footprint?: [number, number, number][];
}

/** A single value at a time: indicator lines, histograms. A NaN value is a gap. */
export interface ValuePoint {
  time: number;
  value: number;
  color?: string;
}

export interface SymbolInfo {
  symbol: string;
  name: string;
  exchange?: string;
}

/** Latest price of a symbol for lists and watchlists. */
export interface Quote {
  symbol: string;
  last: number;
  change: number;
  changePct: number;
  volume?: number;
  /** UTC seconds of the price. */
  time: number;
}

/** Concrete colours (hex). The host app maps its own design tokens onto these. */
export interface EngineTheme {
  background: string;
  text: string;
  grid: string;
  border: string;
  crosshair: string;
  up: string;
  down: string;
  fontFamily?: string;
  /** Workspace chrome. Optional; derived from the chart colours when absent. */
  panel?: string;
  panelAlt?: string;
  textStrong?: string;
  textMuted?: string;
  hover?: string;
  selected?: string;
  accent?: string;
  accentText?: string;
}
