/** RenderCore on Lightweight Charts. The only folder in the project that may import
 * "lightweight-charts" once the old chart code is retired (step E6). */

import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Logical,
  type MouseEventParams,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { DEFAULT_STYLE, type Bar, type ChartStyle, type EngineTheme, type ScaleMode, type ValuePoint } from "../types";
import { withAlpha } from "../util/color";
import type {
  Marker,
  PointFor,
  PointerInfo,
  RenderCore,
  RenderCoreFactory,
  SeriesHandle,
  SeriesKind,
  SeriesOptions,
} from "./renderCore";

const DEFINITIONS = {
  candle: CandlestickSeries,
  bar: BarSeries,
  line: LineSeries,
  area: AreaSeries,
  histogram: HistogramSeries,
  baseline: BaselineSeries,
} as const;

const SCALE_MODES: Record<ScaleMode, PriceScaleMode> = {
  linear: PriceScaleMode.Normal,
  log: PriceScaleMode.Logarithmic,
  percent: PriceScaleMode.Percentage,
  indexed: PriceScaleMode.IndexedTo100,
};

const LINE_STYLES = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted } as const;

const ts = (time: number) => time as UTCTimestamp;
const compactFmt = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 2 });
const plainFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const compactPrice = (v: number) => (Math.abs(v) >= 100_000 ? compactFmt.format(v) : plainFmt.format(v));
const RIGHT_OFFSET = 6;

function toLibPoint(kind: SeriesKind, p: Bar | ValuePoint) {
  if (kind === "candle" || kind === "bar") {
    const b = p as Bar;
    return { time: ts(b.time), open: b.open, high: b.high, low: b.low, close: b.close };
  }
  const v = p as ValuePoint;
  if (!Number.isFinite(v.value)) return { time: ts(v.time) }; // whitespace: a gap in the line
  return v.color ? { time: ts(v.time), value: v.value, color: v.color } : { time: ts(v.time), value: v.value };
}

function chartOptions(theme: EngineTheme, style: ChartStyle) {
  return {
    layout: {
      background: { type: ColorType.Solid, color: style.background || theme.background },
      textColor: theme.text,
      fontFamily: theme.fontFamily,
      fontSize: 11,
      attributionLogo: false,
      panes: { separatorColor: theme.border, separatorHoverColor: theme.grid },
    },
    grid: { vertLines: { color: theme.grid, visible: style.gridVertical }, horzLines: { color: theme.grid, visible: style.gridHorizontal } },
    rightPriceScale: { borderColor: theme.border },
    timeScale: { borderColor: theme.border, rightOffset: RIGHT_OFFSET, barSpacing: style.barSpacing, minBarSpacing: 0.5 },
    crosshair: {
      mode: style.crosshairMagnet ? CrosshairMode.Magnet : CrosshairMode.Normal,
      vertLine: { color: theme.crosshair, labelBackgroundColor: theme.crosshair, style: LineStyle.Dashed, width: 1 as const },
      horzLine: { color: theme.crosshair, labelBackgroundColor: theme.crosshair, style: LineStyle.Dashed, width: 1 as const },
    },
  };
}

function themedColors(kind: SeriesKind, theme: EngineTheme, style: ChartStyle, hollow: boolean) {
  const up = style.upColor || theme.up;
  const down = style.downColor || theme.down;
  switch (kind) {
    case "candle":
      return {
        upColor: hollow ? "rgba(0,0,0,0)" : up,
        downColor: down,
        borderVisible: style.borders || hollow,
        borderUpColor: up,
        borderDownColor: down,
        wickVisible: style.wicks,
        wickUpColor: up,
        wickDownColor: down,
      };
    case "bar":
      return { upColor: up, downColor: down, thinBars: false };
    case "line":
      return { color: theme.textStrong ?? theme.text };
    case "area":
      return colorOptions("area", theme.accent ?? theme.up);
    case "baseline":
      return {
        topLineColor: up,
        topFillColor1: withAlpha(up, 0.28),
        topFillColor2: withAlpha(up, 0.04),
        bottomLineColor: down,
        bottomFillColor1: withAlpha(down, 0.04),
        bottomFillColor2: withAlpha(down, 0.28),
      };
    default:
      return {};
  }
}

function colorOptions(kind: SeriesKind, color: string) {
  if (kind === "area") return { lineColor: color, topColor: withAlpha(color, 0.25), bottomColor: withAlpha(color, 0.02) };
  if (kind === "candle" || kind === "bar") return {};
  return { color };
}

const SHAPES = { circle: "circle", square: "square", arrowUp: "arrowUp", arrowDown: "arrowDown" } as const;

export const createLightweightCore: RenderCoreFactory = (container, initialTheme) => {
  let theme = initialTheme;
  let style: ChartStyle = DEFAULT_STYLE;
  let hollow = false;
  const chart: IChartApi = createChart(container, { autoSize: true, ...chartOptions(theme, style) });
  // Series that take their colours from the theme, so a theme switch can repaint them.
  const themed = new Map<ISeriesApi<SeriesType>, SeriesKind>();
  // Bar count of the price series, for logical-range maths in showLatest.
  let priceBars = 0;
  const viewListeners = new Set<() => void>();
  const emitView = () => viewListeners.forEach((l) => l());

  chart.timeScale().subscribeVisibleLogicalRangeChange(emitView);
  chart.timeScale().subscribeSizeChange(emitView);

  // Price-scale drags and autoscale changes have no event; watch a cheap signature per frame.
  let raf = 0;
  let removed = false;
  let lastSig = "";
  const priceSeriesRef: { current: ISeriesApi<SeriesType> | null } = { current: null };
  const watch = () => {
    const s = priceSeriesRef.current;
    if (s && viewListeners.size) {
      const sig = `${s.priceToCoordinate(1)}|${s.priceToCoordinate(100)}|${container.clientWidth}|${container.clientHeight}|${chart.panes()[0]?.getHeight()}`;
      if (sig !== lastSig) {
        lastSig = sig;
        emitView();
      }
    }
    raf = requestAnimationFrame(watch);
  };
  raf = requestAnimationFrame(watch);

  const pointer = (p: MouseEventParams<Time>): PointerInfo | null => {
    if (!p.point) return null;
    const logical = chart.timeScale().coordinateToLogical(p.point.x);
    return {
      time: typeof p.time === "number" ? p.time : null,
      logical: logical == null ? null : Number(logical),
      x: p.point.x,
      y: p.point.y,
    };
  };

  const core: RenderCore = {
    addSeries<K extends SeriesKind>(kind: K, options: SeriesOptions = {}): SeriesHandle<PointFor<K>> {
      const own: Record<string, unknown> = {
        priceLineVisible: (options.lastValue ?? kind !== "histogram") && style.lastPriceLine,
        lastValueVisible: options.lastValue ?? kind !== "histogram",
      };
      if (options.lineWidth) own.lineWidth = options.lineWidth;
      if (options.lineStyle) own.lineStyle = LINE_STYLES[options.lineStyle];
      if (options.overlay) own.priceScaleId = "";
      if (options.scaleId) own.priceScaleId = options.scaleId;
      if (options.step) own.lineType = LineType.WithSteps;
      if (options.title) own.title = options.title;
      // Lower panes (indicators) get compact labels: 27.36Cr instead of 273582604.28.
      if ((options.pane ?? 0) > 0 && kind !== "candle" && kind !== "bar") own.priceFormat = { type: "custom", formatter: compactPrice, minMove: 0.01 };
      const series = chart.addSeries(
        DEFINITIONS[kind] as never,
        { ...themedColors(kind, theme, style, hollow), ...(options.color ? colorOptions(kind, options.color) : {}), ...own } as never,
        options.pane ?? 0
      ) as ISeriesApi<SeriesType>;
      if (options.margins) series.priceScale().applyOptions({ scaleMargins: options.margins });
      if (options.behind) series.setSeriesOrder(0);
      if (!options.color) themed.set(series, kind);
      if ((kind === "candle" || kind === "bar" || kind === "line" || kind === "area") && (options.pane ?? 0) === 0 && !options.overlay && !priceSeriesRef.current) {
        priceSeriesRef.current = series;
      }
      const guides: IPriceLine[] = (options.guides ?? []).map((price) =>
        series.createPriceLine({ price, color: theme.border, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false })
      );
      let markers: ISeriesMarkersPluginApi<Time> | null = null;
      let userLines: IPriceLine[] = [];
      const isPrice = kind === "candle" || kind === "bar";

      return {
        setData: (points) => {
          series.setData(points.map((p) => toLibPoint(kind, p)) as never);
          // Baseline charts split above/below the first value on screen.
          if (kind === "baseline" && points.length) series.applyOptions({ baseValue: { type: "price", price: (points[0] as ValuePoint).value } } as never);
          if (isPrice || series === priceSeriesRef.current) priceBars = points.length;
        },
        update: (point) => series.update(toLibPoint(kind, point) as never),
        setMarkers: (list: Marker[]) => {
          const mapped: SeriesMarker<Time>[] = list.map((m) => ({
            time: ts(m.time),
            position: m.position === "above" ? "aboveBar" : m.position === "inBar" ? "inBar" : "belowBar",
            shape: SHAPES[m.shape],
            color: m.color,
            text: m.text,
          }));
          if (!markers) markers = createSeriesMarkers(series, mapped);
          else markers.setMarkers(mapped);
        },
        setPriceLines: (lines) => {
          userLines.forEach((l) => series.removePriceLine(l));
          userLines = lines.map((l) =>
            series.createPriceLine({ price: l.price, color: l.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: l.title })
          );
        },
        setVisible: (visible) => series.applyOptions({ visible }),
        setColor: (color) => {
          themed.delete(series);
          series.applyOptions(colorOptions(kind, color) as never);
        },
        priceToY: (price) => series.priceToCoordinate(price),
        yToPrice: (y) => series.coordinateToPrice(y),
        remove: () => {
          themed.delete(series);
          guides.forEach((g) => series.removePriceLine(g));
          markers?.detach();
          if (priceSeriesRef.current === series) priceSeriesRef.current = null;
          chart.removeSeries(series);
        },
      };
    },

    setTheme(next) {
      theme = next;
      chart.applyOptions(chartOptions(theme, style));
      for (const [series, kind] of themed) series.applyOptions(themedColors(kind, theme, style, hollow) as never);
    },

    setStyle(next) {
      const spacingChanged = next.barSpacing !== style.barSpacing;
      style = next;
      const opts = chartOptions(theme, style);
      if (!spacingChanged) delete (opts.timeScale as { barSpacing?: number }).barSpacing; // keep the user's zoom
      chart.applyOptions(opts);
      for (const [series, kind] of themed) series.applyOptions(themedColors(kind, theme, style, hollow) as never);
      if (priceSeriesRef.current) priceSeriesRef.current.applyOptions({ priceLineVisible: style.lastPriceLine });
    },

    setHollow(on) {
      hollow = on;
      for (const [series, kind] of themed) if (kind === "candle") series.applyOptions(themedColors(kind, theme, style, hollow) as never);
    },

    snapshot: () => {
      try {
        return chart.takeScreenshot();
      } catch {
        return null;
      }
    },

    setScaleMode(mode) {
      chart.priceScale("right").applyOptions({ mode: SCALE_MODES[mode] });
    },

    setPaneWeights(weights) {
      chart.panes().forEach((pane, i) => pane.setStretchFactor(weights[i] ?? 1));
    },

    setInteractive(on) {
      chart.applyOptions({ handleScroll: on, handleScale: on });
    },

    fitContent: () => chart.timeScale().fitContent(),
    autoScale: () => {
      chart.priceScale("right").applyOptions({ autoScale: true });
      chart.panes().forEach((pane) => pane.priceScale("right").applyOptions({ autoScale: true }));
    },

    showLatest(bars) {
      if (priceBars <= bars) return chart.timeScale().fitContent();
      chart.timeScale().setVisibleLogicalRange({ from: priceBars - bars, to: priceBars - 1 + RIGHT_OFFSET });
    },

    showRange: (from, to) => chart.timeScale().setVisibleLogicalRange({ from, to }),

    logicalToX: (logical) => chart.timeScale().logicalToCoordinate(logical as Logical),
    xToLogical: (x) => {
      const l = chart.timeScale().coordinateToLogical(x);
      return l == null ? null : Number(l);
    },

    pricePlotRect() {
      if (removed) return { left: 0, top: 0, width: 0, height: 0 };
      const axis = chart.priceScale("right").width();
      return { left: 0, top: 0, width: Math.max(0, container.clientWidth - axis), height: chart.panes()[0]?.getHeight() ?? container.clientHeight };
    },

    onViewChange(listener) {
      viewListeners.add(listener);
      return () => viewListeners.delete(listener);
    },

    onCrosshairMove(listener) {
      const handler = (p: MouseEventParams<Time>) => listener(pointer(p));
      chart.subscribeCrosshairMove(handler);
      return () => chart.unsubscribeCrosshairMove(handler);
    },

    onClick(listener) {
      const handler = (p: MouseEventParams<Time>) => {
        const info = pointer(p);
        if (info) listener(info);
      };
      chart.subscribeClick(handler);
      return () => chart.unsubscribeClick(handler);
    },

    setCrosshair(time, price) {
      const s = priceSeriesRef.current;
      if (time == null || price == null || !s) chart.clearCrosshairPosition();
      else chart.setCrosshairPosition(price, ts(time), s);
    },

    destroy() {
      removed = true;
      cancelAnimationFrame(raf);
      viewListeners.clear();
      themed.clear();
      chart.remove();
    },
  };
  return core;
};
