/** Insight layers: host data drawn on the chart with a few generic shapes.
 *
 * The engine knows nothing about fundamentals or sectors. A host (Aether) plugs in an
 * InsightFeed that returns LayerData; the engine draws its segments, series and markers.
 * Without an InsightFeed the chart works exactly as before. */

/** Theme tone names the engine maps to colours, or any CSS hex colour. */
export type Tone = "up" | "upSoft" | "down" | "downSoft" | "warn" | "accent" | "muted" | "market" | "sector" | "own" | (string & {});

export interface LayerInfo {
  id: string;
  name: string;
  /** Menu section, e.g. "Techno-funda", "Connect the dots". */
  group: string;
  description: string;
}

/** A time span (UTC seconds, inclusive) coloured as a strip (pane) or a background tint. */
export interface LayerSegment {
  from: number;
  to: number;
  color: Tone;
  label?: string;
  detail?: string[];
}

export interface LayerPoint {
  time: number;
  /** null = a gap. */
  value: number | null;
  color?: Tone;
  /** thread series only: draw a line from the previous point. */
  joined?: boolean;
}

export interface LayerSeries {
  key: string;
  label: string;
  color: Tone;
  /** thread: dots joined only where `joined` is set (a story lane). */
  kind: "line" | "step" | "histogram" | "thread";
  /** Not drawn; its value at the crosshair shows in the legend. */
  hidden?: boolean;
  /** Legend formatting: "pct" → +1.2%, "rank" → 40%, "num", "none". */
  format?: "pct" | "rank" | "num" | "none";
  points: LayerPoint[];
}

/** A horizontal price level over a time span (pivot, stop, max pain). Levels with the
 * same `group` share one line, so they must not overlap in time. */
export interface LayerLevel {
  group: string;
  from: number;
  to: number;
  price: number;
  color: Tone;
  style?: "solid" | "dashed" | "dotted";
  label?: string;
}

export interface LayerMarker {
  time: number;
  position: "above" | "below" | "inBar";
  shape: "circle" | "square" | "arrowUp" | "arrowDown";
  color: Tone;
  text?: string;
  detail?: string[];
}

export interface SummaryItem {
  label: string;
  value: string;
  tone?: Tone | null;
}

export interface SummaryRow {
  cells: string[];
  /** Click → scroll the chart here. */
  time?: number | null;
  /** Click → open this symbol. */
  symbol?: string;
  tone?: Tone | null;
}

export interface LayerSummary {
  headline: string;
  items: SummaryItem[];
  table?: { columns: string[]; rows: SummaryRow[] };
  footnote?: string;
}

export interface LayerData {
  id: string;
  title: string;
  /** overlay: on the candles. pane: its own strip below. background: tints behind the candles. */
  placement: "overlay" | "pane" | "background";
  segments?: LayerSegment[];
  series?: LayerSeries[];
  markers?: LayerMarker[];
  levels?: LayerLevel[];
  guides?: number[];
  summary?: LayerSummary;
  /** Shown instead when there is nothing to draw. */
  note?: string;
}

/** The plug. Layers are daily-or-slower; the engine hides them on intraday charts. */
export interface InsightFeed {
  listLayers(): Promise<LayerInfo[]>;
  getLayers(symbol: string, ids: string[]): Promise<LayerData[]>;
}

/** One legend row per active layer, for the bar under the crosshair. */
export interface LegendLayer {
  id: string;
  title: string;
  color: string;
  /** Compact text: "Q2 FY27 · Growing · Sales +15%". */
  text: string;
  /** Marker or segment details on this bar (hover card). */
  details: string[];
}
