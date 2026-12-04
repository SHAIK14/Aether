/** The drawing surface the engine renders onto. Implementations live next to this
 * file and are the only code allowed to import a chart library. */

import type { Bar, ChartStyle, EngineTheme, ScaleMode, ValuePoint } from "../types";

export type SeriesKind = "candle" | "bar" | "line" | "area" | "histogram" | "baseline";

export type PointFor<K extends SeriesKind> = K extends "candle" | "bar" ? Bar : ValuePoint;

export interface SeriesOptions {
  /** 0 is the price pane; higher numbers stack panes below it. */
  pane?: number;
  color?: string;
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: "solid" | "dashed" | "dotted";
  /** Draw on its own hidden scale inside the pane (volume under candles). */
  overlay?: boolean;
  /** Fractions of the pane height left empty above and below the series. */
  margins?: { top: number; bottom: number };
  /** Show the last-value label on the price axis. */
  lastValue?: boolean;
  /** Horizontal guide lines at fixed values (RSI 30/70). */
  guides?: number[];
  title?: string;
  /** Draw on a named scale of its own (background tints) instead of the pane's main scale. */
  scaleId?: string;
  /** Hold each value until the next point (step line). */
  step?: boolean;
  /** Draw behind every other series in its pane. */
  behind?: boolean;
}

export interface Marker {
  time: number;
  position: "above" | "below" | "inBar";
  shape: "circle" | "square" | "arrowUp" | "arrowDown";
  color: string;
  text?: string;
}

export interface SeriesHandle<P> {
  setData(points: P[]): void;
  update(point: P): void;
  setMarkers(markers: Marker[]): void;
  /** Labelled horizontal lines on this series' scale (alerts). Replaces the previous set. */
  setPriceLines(lines: { price: number; color: string; title: string }[]): void;
  setVisible(visible: boolean): void;
  setColor(color: string): void;
  /** Price → y pixel within the series' pane; null when off-scale. */
  priceToY(price: number): number | null;
  yToPrice(y: number): number | null;
  remove(): void;
}

export interface PlotRect {
  /** Pixels from the container's top-left. */
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PointerInfo {
  /** Bar time under the pointer, or null off the bars. */
  time: number | null;
  /** Logical bar index under the pointer (fractional; may run past the data). */
  logical: number | null;
  x: number;
  y: number;
}

export interface RenderCore {
  addSeries<K extends SeriesKind>(kind: K, options?: SeriesOptions): SeriesHandle<PointFor<K>>;
  setTheme(theme: EngineTheme): void;
  /** Candle colours, borders, wicks, grid, spacing, last-price line, crosshair. */
  setStyle(style: ChartStyle): void;
  /** Hollow up-candles on candle series. */
  setHollow(on: boolean): void;
  /** PNG of the chart canvas (no DOM legend). */
  snapshot(): HTMLCanvasElement | null;
  setScaleMode(mode: ScaleMode): void;
  /** Relative heights of the panes, top to bottom. Missing entries default to 1. */
  setPaneWeights(weights: number[]): void;
  /** Lock the chart's own pan/zoom (while a drawing tool is dragging). */
  setInteractive(on: boolean): void;
  fitContent(): void;
  /** Re-enable automatic price scaling (after the user dragged the axis). */
  autoScale(): void;
  /** Show the last `bars` bars. */
  showLatest(bars: number): void;
  /** Show logical bar indices from..to. */
  showRange(from: number, to: number): void;
  /** Logical bar index → x pixel, and back. */
  logicalToX(logical: number): number | null;
  xToLogical(x: number): number | null;
  /** The price pane's plot area (excluding the price axis). */
  pricePlotRect(): PlotRect;
  /** Called on pan, zoom, resize and price-scale changes. */
  onViewChange(listener: () => void): () => void;
  onCrosshairMove(listener: (p: PointerInfo | null) => void): () => void;
  onClick(listener: (p: PointerInfo) => void): () => void;
  /** Move the crosshair to a bar programmatically (linked charts). */
  setCrosshair(time: number | null, price: number | null): void;
  destroy(): void;
}

export type RenderCoreFactory = (container: HTMLElement, theme: EngineTheme) => RenderCore;
