"use client";

import { useEffect, useRef, useState } from "react";
import {
  createChart,
  createSeriesMarkers,
  CandlestickSeries,
  BarSeries,
  AreaSeries,
  HistogramSeries,
  LineSeries,
  BaselineSeries,
  ColorType,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { api, type PricePoint } from "@/lib/api";
import type { ChartSettings } from "@/components/charts/chartSettings";
import { formatCorpAction, nearestBarDate } from "@/components/charts/corpActionLabel";
import { computeIndicator } from "@/components/charts/indicatorMath";
import { computeAlpha, computeBeta, findPeaks } from "@/components/charts/alphaMath";
import { computeMACD, computeRSI } from "@/components/charts/rsiMacdMath";
import { computeBollinger } from "@/components/charts/bollingerMath";
import { IconExpand } from "@/components/charts/LayoutIcons";
import { classifyVolume, computePocketPivots } from "@/components/charts/volumeClassification";
import { computeVolumeStats, findBullSnorts, type VolumeStats } from "@/components/charts/volumeStats";
import { VolumeStatsBadges } from "@/components/charts/VolumeStatsBadges";
import { StockLink } from "@/components/stock/StockLink";
import { EpsRevenueTable } from "@/components/charts/EpsRevenueTable";
import { IndicatorLegend } from "@/components/charts/IndicatorLegend";
import { IndicatorSettingsModal } from "@/components/charts/IndicatorSettingsModal";
import { paneIndexFor, paneKeyFor, type IndicatorInstance } from "@/components/charts/indicatorInstances";
import { snapToBar, toPriceScaleMode } from "@/components/charts/chartScale";
import { DrawingsPrimitive } from "@/components/charts/drawingPrimitive";
import { loadDrawings, newDrawingId, saveDrawings, type Drawing, type DrawingPoint } from "@/components/charts/drawings";
import { DrawToolbar, type DrawMode } from "@/components/charts/DrawToolbar";
import { chartPalette, MARKER_CSS } from "@/components/charts/chartTheme";
import { useTheme } from "@/lib/theme";

function toTime(d: string): UTCTimestamp {
  return (Date.parse(`${d}T00:00:00Z`) / 1000) as UTCTimestamp;
}

function fmt(n: number): string {
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

/** The EPS table's corner positions (including bottom and middle rows) need
 * to resolve against the PRICE pane's own bounds, not the whole multi-pane
 * chart -- otherwise "bottom-right" lands on top of the volume/Alpha panes
 * stacked below it. Pane 0 is always the price pane. */
function priceLikePaneHeight(chart: IChartApi | null): number | null {
  return chart?.panes()[0]?.getHeight() ?? null;
}

/** React 18 StrictMode double-invokes effects in dev, which can race an
 * indicator effect's own cleanup against the mount effect's chart.remove()
 * -- lightweight-charts throws ("Value is undefined") if removeSeries runs
 * on a series whose chart is already disposed. Harmless either way (the
 * series is gone regardless), so swallow it rather than crash the tree. */
function safeRemoveSeries(chart: IChartApi, series: ISeriesApi<SeriesType> | null | undefined): void {
  if (!series) return;
  try {
    chart.removeSeries(series);
  } catch {
    // already disposed
  }
}

export type TileSize = "sm" | "md" | "lg";

const SIZE = {
  sm: { height: 150, sessions: 120, aspect: 2.2 },
  md: { height: 240, sessions: 180, aspect: 2.3 },
  // Grid tiles: near-square so candles have real vertical room. A 2.5:1 tile
  // in a 4-col grid is only ~175px tall and everything looks flat.
  lg: { height: 380, sessions: 252, aspect: 1.5 },
} as const;

/** Candlestick/Bar/Area/Line tile for grid views (scanner, movers, etc).
 * `size` controls visual density + lookback; `settings.indicators` is a
 * user-composed list of SMA/EMA lines, computed client-side off the fetched
 * close series (see indicatorMath.ts); `interactive` controls zoom/pan --
 * on in a fixed exact-pane layout (nothing else needs the wheel there), off
 * in a scrollable grid (so the wheel always scrolls the page).
 *
 * `instances`/`onInstancesChange` are the same shared indicator-instance
 * list used on the stock dossier page (Pocket Pivot Volume / OutperformX
 * Alpha / EPS table) -- lifted to ChartGrid and passed down here so every
 * tile in the grid shows the same chart-embedded legend + settings modal,
 * and editing a setting in one tile's modal updates the shared list for
 * the whole grid, same as `settings` already does. */
export function ChartTile({
  symbol,
  label,
  size = "sm",
  settings,
  instances,
  onInstancesChange,
  stretch = false,
  interactive = true,
  onExpand,
  onOpenAllSettings,
  onToggleMa,
  compareSymbol,
  selected,
  onToggleSelect,
}: {
  symbol: string;
  label?: string;
  size?: TileSize;
  settings: ChartSettings;
  instances: IndicatorInstance[];
  onInstancesChange: (next: IndicatorInstance[]) => void;
  onOpenAllSettings?: () => void;
  onToggleMa?: (id: string) => void;
  compareSymbol?: string | null;
  /** Row-selection parity with the table view — a checkbox in the tile header. */
  selected?: boolean;
  onToggleSelect?: () => void;
  /** Fill the parent's height instead of a fixed px height -- used by the
   * pane layouts so each chart genuinely uses the available screen space. */
  stretch?: boolean;
  /** Click-to-draw tools (trendline/hline, DrawToolbar, select+drag) on or
   * off. Zoom/pan is unconditional now (see handleScroll/handleScale below)
   * -- this only gates drawing, which stays fullscreen-only so the small
   * scrollable-grid tiles don't render draw UI. */
  interactive?: boolean;
  /** Shows a small expand icon in the header (non-interactive tiles only)
   * that jumps into single-chart Fullscreen focused on this symbol. */
  onExpand?: () => void;
}) {
  const cfg = SIZE[size];
  const lookback = settings.defaultSessions;
  // Theme flips rebuild the tile: its colours are baked into series and
  // markers when the data loads, so a rebuild is the simplest way to repaint.
  const { mode } = useTheme();
  const outerRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<"Candlestick" | "Bar" | "Area" | "Line"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const alphaSeriesRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const alphaMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const alphaThresholdLineRef = useRef<IPriceLine | null>(null);
  const rsiSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const rsiUpperLineRef = useRef<IPriceLine | null>(null);
  const rsiLowerLineRef = useRef<IPriceLine | null>(null);
  const macdLineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdSignalRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdHistRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const bollingerUpperRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bollingerMidRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bollingerLowerRef = useRef<ISeriesApi<"Line"> | null>(null);
  const drawingsPrimitiveRef = useRef<DrawingsPrimitive | null>(null);
  const pendingPointRef = useRef<DrawingPoint | null>(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [modalId, setModalId] = useState<string | null>(null);
  const [points, setPoints] = useState<PricePoint[]>([]);
  const pointsRef = useRef<PricePoint[]>([]);
  pointsRef.current = points;
  const magnetRef = useRef(settings.magnetSnap);
  magnetRef.current = settings.magnetSnap;
  const compareSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  // Grid-tile "resize to container + fit the whole range" -- assigned by the
  // create effect (closes over `interactive`), called from the fetch handler,
  // the ResizeObserver, and the post-layout effect below.
  const fitGridRef = useRef<(() => void) | null>(null);
  // Space-to-select: is the cursor currently over this tile, and a live ref to
  // the toggle so the window keydown listener never needs re-subscribing.
  const hoveredRef = useRef(false);
  const toggleSelectRef = useRef<(() => void) | undefined>(onToggleSelect);
  toggleSelectRef.current = onToggleSelect;
  const [priceHeight, setPriceHeight] = useState<number | null>(null);
  const [drawMode, setDrawMode] = useState<DrawMode>("none");
  const drawModeRef = useRef<DrawMode>("none");
  const [drawColor, setDrawColor] = useState("#f59e0b");
  const drawColorRef = useRef("#f59e0b");
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  // Always-synchronous mirror of `drawings` -- a mid-drag pointerup handler
  // that read React state (or drawingsPrimitive.drawings, since that's only
  // updated from inside a setState updater) could run before React 18's
  // batching flushes the drag's setDrawings calls, persisting stale data.
  // Plain ref writes have no such delay.
  const liveDrawingsRef = useRef<Drawing[]>([]);
  const selectedDrawingIdRef = useRef<string | null>(null);
  const dragRef = useRef<{
    id: string;
    part: "start" | "end" | "line";
    grabPrice: number;
    grabTime: number | null;
    origPoints?: [DrawingPoint, DrawingPoint];
    origPrice?: number;
  } | null>(null);

  useEffect(() => {
    drawColorRef.current = drawColor;
  }, [drawColor]);

  // Hover a chart tile + press Space -> toggle its selection (grid AND
  // fullscreen), so you never have to aim for the checkbox. Ignored while a
  // text field has focus (the Compare box still needs spaces); preventDefault
  // only when actually handled, so page scroll is untouched everywhere else.
  // Native pointerenter/leave (not React's synthetic onMouseEnter) so the
  // hover flag is set the instant the cursor is over the tile.
  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const enter = () => {
      hoveredRef.current = true;
    };
    const leave = () => {
      hoveredRef.current = false;
    };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.key !== " ") return;
      if (!hoveredRef.current || !toggleSelectRef.current) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      toggleSelectRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Switching tools (or turning drawing off) abandons whatever trendline was
  // half-placed -- otherwise a stale pending anchor point from the trendline
  // tool would silently complete against the FIRST click after switching to
  // hline (or back), producing a drawing the user never intended. Picking up
  // a drawing tool also drops any existing selection -- you can't be both
  // placing a new line and editing an old one.
  useEffect(() => {
    drawModeRef.current = drawMode;
    pendingPointRef.current = null;
    drawingsPrimitiveRef.current?.setPreview(null);
    if (drawMode !== "none") {
      selectedDrawingIdRef.current = null;
      drawingsPrimitiveRef.current?.setSelected(null);
    }
  }, [drawMode]);

  // Delete/Backspace removes the selected drawing -- only when this tile is
  // the interactive one (the fullscreen single-chart layout); the scrollable
  // grid never has drawing tools active, so there's nothing to select there.
  useEffect(() => {
    if (!interactive) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const id = selectedDrawingIdRef.current;
      if (!id) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      e.preventDefault();
      removeDrawing(id);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [symbol, interactive]);

  // Same load-only-on-symbol-change / explicit-save-at-mutation pattern as
  // PriceChart.tsx -- a generic "save whenever `drawings` changes" effect
  // would race this load on mount and wipe real saved drawings with `[]`.
  useEffect(() => {
    const loaded = loadDrawings(symbol);
    liveDrawingsRef.current = loaded;
    setDrawings(loaded);
    pendingPointRef.current = null;
    selectedDrawingIdRef.current = null;
    drawingsPrimitiveRef.current?.setDrawings(loaded);
    drawingsPrimitiveRef.current?.setSelected(null);
  }, [symbol]);

  function addDrawing(d: Drawing) {
    const next = [...liveDrawingsRef.current, d];
    liveDrawingsRef.current = next;
    saveDrawings(symbol, next);
    drawingsPrimitiveRef.current?.setDrawings(next);
    setDrawings(next);
  }

  /** Live update during a drag -- pass `persist: false` on every intermediate
   * move (cheap, no localStorage write, no React re-render) and let the
   * pointerup handler commit + persist once at drag end, reading
   * `liveDrawingsRef` directly rather than React state. */
  function updateDrawing(id: string, patch: Partial<Drawing>, persist: boolean) {
    const next = liveDrawingsRef.current.map((d) => (d.id === id ? ({ ...d, ...patch } as Drawing) : d));
    liveDrawingsRef.current = next;
    drawingsPrimitiveRef.current?.setDrawings(next);
    if (persist) {
      saveDrawings(symbol, next);
      setDrawings(next);
    }
  }

  function removeDrawing(id: string) {
    const next = liveDrawingsRef.current.filter((d) => d.id !== id);
    liveDrawingsRef.current = next;
    saveDrawings(symbol, next);
    drawingsPrimitiveRef.current?.setDrawings(next);
    setDrawings(next);
    selectedDrawingIdRef.current = null;
    drawingsPrimitiveRef.current?.setSelected(null);
  }

  function selectDrawing(id: string | null) {
    selectedDrawingIdRef.current = id;
    drawingsPrimitiveRef.current?.setSelected(id);
  }

  function clearDrawings() {
    liveDrawingsRef.current = [];
    setDrawings([]);
    pendingPointRef.current = null;
    saveDrawings(symbol, []);
    drawingsPrimitiveRef.current?.setDrawings([]);
    selectDrawing(null);
  }

  function exportChart() {
    const chart = chartRef.current;
    if (!chart) return;
    const canvas = chart.takeScreenshot();
    const link = document.createElement("a");
    link.download = `${symbol}-chart.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  const ppv = instances.find((i): i is Extract<IndicatorInstance, { type: "pocketPivotVolume" }> => i.type === "pocketPivotVolume" && i.visible);
  const alphaInst = instances.find((i): i is Extract<IndicatorInstance, { type: "alphaOutperform" }> => i.type === "alphaOutperform" && i.visible);
  const epsInst = instances.find((i): i is Extract<IndicatorInstance, { type: "epsTable" }> => i.type === "epsTable" && i.visible);
  const rsiInst = instances.find((i): i is Extract<IndicatorInstance, { type: "rsi" }> => i.type === "rsi" && i.visible);
  const macdInst = instances.find((i): i is Extract<IndicatorInstance, { type: "macd" }> => i.type === "macd" && i.visible);
  const bollingerInst = instances.find((i): i is Extract<IndicatorInstance, { type: "bollinger" }> => i.type === "bollinger" && i.visible);
  const ppvConfig = ppv?.config ?? null;
  const alphaConfig = alphaInst?.config ?? null;
  const rsiConfig = rsiInst?.config ?? null;
  const macdConfig = macdInst?.config ?? null;
  const bollingerConfig = bollingerInst?.config ?? null;
  const paneKey = paneKeyFor(instances);
  const [volStats, setVolStats] = useState<VolumeStats>({ avgTurnoverCr: null, rvolPct: null, udRatio: null });
  const [beta, setBeta] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    // Two-way: a tile far off-screen tears its chart down (the create effect
    // below is keyed on `visible` and calls chart.remove() on cleanup), so a
    // 500-row scan scrolled through doesn't hold 500 live chart instances.
    // Generous margin so a small scroll never thrashes create/destroy.
    const io = new IntersectionObserver(
      (entries) => setVisible(!!entries[0]?.isIntersecting),
      { rootMargin: "700px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    const up = settings.upColor || chartPalette().up;
    const down = settings.downColor || chartPalette().down;
    const borderUp = settings.borderUpColor || up;
    const borderDown = settings.borderDownColor || down;
    const wickUp = settings.wickUpColor || up;
    const wickDown = settings.wickDownColor || down;
    const volUp = settings.volumeUpColor || up;
    const volDown = settings.volumeDownColor || down;
    const bench = chartPalette().bench;
    const border = chartPalette().border;
    const text = chartPalette().text;
    // Grid volume bars are translucent so the candles read through the
    // bottom-band overlay (see the volume block below). Fullscreen keeps
    // solid bars in their own dedicated pane.
    const volAlpha = (c: string) => (!interactive && /^#[0-9a-fA-F]{6}$/.test(c) ? `${c}66` : c);

    const chart = createChart(el, {
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: text, panes: { separatorColor: border } },
      grid: { vertLines: { visible: settings.gridVertical }, horzLines: { visible: settings.gridHorizontal } },
      rightPriceScale: {
        borderVisible: false,
        // Grid tiles default to a log scale so a name that doubled over the
        // lookback still shows its early base at a readable height — no manual
        // price-axis dragging. Fullscreen respects the user's chosen mode.
        mode: interactive ? toPriceScaleMode(settings.priceScaleMode) : PriceScaleMode.Logarithmic,
        invertScale: settings.invertScale,
      },
      timeScale: { borderVisible: false, timeVisible: false, rightOffset: settings.rightOffset },
      // Zoom/pan is always on, grid or fullscreen -- `interactive` below only
      // gates click-to-draw/DrawToolbar. Hovering a tile and scrolling pans
      // its time axis (ctrl+wheel/pinch zooms); to scroll the page itself,
      // move off the chart canvas (gutters, header) or use the scrollbar.
      handleScroll: true,
      handleScale: true,
      crosshair: { mode: 0, horzLine: { visible: settings.crosshairHorizontal, labelVisible: settings.crosshairHorizontal } },
      // Fullscreen (interactive) uses lightweight-charts' own autoSize. Grid
      // tiles drive their own resize from the ResizeObserver below so we get a
      // deterministic resize→fitContent order — autoSize's internal observer
      // fires after our rAF/microtask fit attempts, leaving the chart stuck on
      // whatever slice it computed while still 0-width.
      autoSize: interactive,
    });
    chartRef.current = chart;

    const fitGrid = () => {
      if (interactive) return;
      const node = containerRef.current;
      const c = chartRef.current;
      if (!node || !c) return;
      const w = node.clientWidth;
      const h = node.clientHeight;
      if (w < 24 || h < 24) return;
      c.resize(w, h);
      const total = pointsRef.current.length;
      if (total < 2) {
        c.timeScale().fitContent();
      } else {
        // Whole range, plus ~3 bars of air on the left and ~5 on the right so
        // the first/last candle isn't welded to the axis. Deterministic
        // (resize() ran first) so it never lands compressed on a 0-width tile.
        c.timeScale().setVisibleLogicalRange({ from: -3, to: total - 1 + 5 });
      }
    };
    fitGridRef.current = fitGrid;

    const resizeObserver = new ResizeObserver(() => {
      setPriceHeight(priceLikePaneHeight(chart));
      // Grid tiles: resize to the container and refit the whole range on every
      // column-count switch / window resize. (Fullscreen keeps the user's pan.)
      fitGrid();
    });
    resizeObserver.observe(el);

    const isOhlc = settings.chartType === "Candles" || settings.chartType === "Bar";
    const priceSeries =
      settings.chartType === "Bar"
        ? chart.addSeries(BarSeries, { upColor: up, downColor: down } as never, 0)
        : settings.chartType === "Area"
          ? chart.addSeries(AreaSeries, { lineColor: up, topColor: `${up}55`, bottomColor: `${up}05`, crosshairMarkerVisible: false }, 0)
          : settings.chartType === "Line"
            ? chart.addSeries(LineSeries, { color: up, lineWidth: 2, crosshairMarkerVisible: false }, 0)
            : chart.addSeries(
                CandlestickSeries,
                { upColor: up, downColor: down, borderUpColor: borderUp, borderDownColor: borderDown, wickUpColor: wickUp, wickDownColor: wickDown },
                0
              );
    priceSeriesRef.current = priceSeries as ISeriesApi<"Candlestick" | "Bar" | "Area" | "Line">;
    // Grid tiles: tighten the price-scale padding so candles fill the pane
    // instead of being crammed into the middle ~70% (LWC default 0.2/0.1).
    // Fullscreen (interactive) keeps the roomier default.
    if (!interactive) {
      // Candles get ~82% of the tile (top 6%, bottom 18%); the volume overlay
      // lives in the bottom ~28% and is allowed to poke up into the price zone.
      priceSeries.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.18 } });
    }
    const markersApi: ISeriesMarkersPluginApi<Time> = createSeriesMarkers(priceSeries, []);

    const drawingsPrimitive = new DrawingsPrimitive();
    priceSeries.attachPrimitive(drawingsPrimitive);
    drawingsPrimitiveRef.current = drawingsPrimitive;
    drawingsPrimitive.setDrawings(loadDrawings(symbol));

    // Click-to-draw is only wired up in the fullscreen single-pane layout
    // (`interactive`) -- the small scrollable-grid tiles keep the wheel for
    // page-scroll and don't render the DrawToolbar, so a click there should
    // stay a no-op rather than silently start a trendline.
    const onChartClick: Parameters<typeof chart.subscribeClick>[0] = (param) => {
      if (!interactive || drawModeRef.current === "none" || !param.point || param.time == null) return;
      const rawPrice = priceSeries.coordinateToPrice(param.point.y);
      if (rawPrice == null) return;
      const snapped = magnetRef.current
        ? snapToBar(pointsRef.current, Number(param.time), rawPrice)
        : { time: Number(param.time), price: rawPrice };
      const { time, price } = snapped;
      if (drawModeRef.current === "hline") {
        addDrawing({ id: newDrawingId(), kind: "hline", color: drawColorRef.current, price });
        drawingsPrimitive.setPreview(null);
        setDrawMode("none");
        return;
      }
      if (!pendingPointRef.current) {
        pendingPointRef.current = { time, price };
        // Anchor dot for the first click -- a zero-length preview segment
        // renders as just the two (coincident) endpoint dots until the
        // cursor moves, so the click has visible, immediate feedback.
        drawingsPrimitive.setPreview({
          id: "preview",
          kind: "trendline",
          color: drawColorRef.current,
          points: [{ time, price }, { time, price }],
        });
      } else {
        const first = pendingPointRef.current;
        pendingPointRef.current = null;
        addDrawing({ id: newDrawingId(), kind: "trendline", color: drawColorRef.current, points: [first, { time, price }] });
        drawingsPrimitive.setPreview(null);
        setDrawMode("none");
      }
    };
    chart.subscribeClick(onChartClick);

    // Live rubber-band preview: a hover ghost for hline, and once a
    // trendline's first point is placed, a dashed segment following the
    // cursor to the second point. Only meaningful in the fullscreen layout.
    chart.subscribeCrosshairMove((param) => {
      if (!interactive) return;
      if (drawModeRef.current === "none" || !param.point) {
        if (drawModeRef.current !== "trendline" || !pendingPointRef.current) drawingsPrimitive.setPreview(null);
        return;
      }
      const rawPrice = priceSeries.coordinateToPrice(param.point.y);
      if (rawPrice == null) return;
      const snapped =
        magnetRef.current && param.time != null
          ? snapToBar(pointsRef.current, Number(param.time), rawPrice)
          : { time: param.time != null ? Number(param.time) : 0, price: rawPrice };
      const price = snapped.price;
      if (drawModeRef.current === "hline") {
        drawingsPrimitive.setPreview({ id: "preview", kind: "hline", color: drawColorRef.current, price });
        return;
      }
      if (drawModeRef.current === "trendline" && pendingPointRef.current && param.time != null) {
        drawingsPrimitive.setPreview({
          id: "preview",
          kind: "trendline",
          color: drawColorRef.current,
          points: [pendingPointRef.current, { time: snapped.time, price }],
        });
      }
    });

    // Select / drag / move existing drawings -- cursor mode only, and only
    // in the fullscreen interactive layout (same scope as drawing itself).
    // Needs real pointerdown/move/up, not chart.subscribeClick, because a
    // drag is a press-move-release gesture, not a simple click.
    function mediaXY(e: PointerEvent): { x: number; y: number } {
      const rect = el!.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    const onPointerDown = (e: PointerEvent) => {
      if (!interactive || drawModeRef.current !== "none" || e.button !== 0) return;
      const { x, y } = mediaXY(e);
      const hit = drawingsPrimitive.pickDrawing(x, y);
      if (!hit) {
        if (selectedDrawingIdRef.current) selectDrawing(null);
        return;
      }
      const target = liveDrawingsRef.current.find((d) => d.id === hit.id);
      if (!target) return;
      selectDrawing(hit.id);
      const grabPrice = priceSeries.coordinateToPrice(y) ?? 0;
      const grabTimeRaw = chart.timeScale().coordinateToTime(x);
      dragRef.current = {
        id: hit.id,
        part: hit.part,
        grabPrice,
        grabTime: grabTimeRaw != null ? Number(grabTimeRaw) : null,
        origPoints: target.kind === "trendline" ? target.points : undefined,
        origPrice: target.kind === "hline" ? target.price : undefined,
      };
      chart.applyOptions({ handleScroll: false, handleScale: false });
      e.preventDefault();
    };

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const { x, y } = mediaXY(e);
      const rawPrice = priceSeries.coordinateToPrice(y);
      if (rawPrice == null) return;
      const timeRaw = chart.timeScale().coordinateToTime(x);
      const timeGuess = timeRaw != null ? Number(timeRaw) : drag.grabTime ?? 0;
      const snapped = magnetRef.current ? snapToBar(pointsRef.current, timeGuess, rawPrice) : { time: timeGuess, price: rawPrice };
      const price = snapped.price;
      const time = snapped.time;

      if (drag.part === "line" && drag.origPrice != null) {
        updateDrawing(drag.id, { price }, false);
        return;
      }
      if (drag.part === "line" && drag.origPoints) {
        const priceDelta = price - drag.grabPrice;
        const timeDelta = time != null && drag.grabTime != null ? time - drag.grabTime : 0;
        const [p0, p1] = drag.origPoints;
        updateDrawing(
          drag.id,
          {
            points: [
              { time: p0.time + timeDelta, price: p0.price + priceDelta },
              { time: p1.time + timeDelta, price: p1.price + priceDelta },
            ],
          },
          false
        );
        return;
      }
      const target = liveDrawingsRef.current.find((d) => d.id === drag.id);
      if (!target || target.kind !== "trendline") return;
      if (drag.part === "start") {
        updateDrawing(drag.id, { points: [{ time, price }, target.points[1]] }, false);
      } else if (drag.part === "end") {
        updateDrawing(drag.id, { points: [target.points[0], { time, price }] }, false);
      }
    };

    const onPointerUp = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      chart.applyOptions({ handleScroll: interactive, handleScale: interactive });
      saveDrawings(symbol, liveDrawingsRef.current);
      setDrawings(liveDrawingsRef.current);
    };

    el.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    const indicatorSeries = settings.indicators
      .filter((ind) => ind.visible)
      // `crosshairMarkerVisible: false` on every overlay line (grid AND
      // fullscreen) — the dot each line drops at the crosshair's x is pure
      // noise. The candle/bar price series keeps its marker.
      .map((ind) => ({
        ind,
        series: chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, priceLineVisible: false, crosshairMarkerVisible: false }, 0),
      }));

    let volume: ISeriesApi<"Histogram"> | null = null;
    if (settings.volume) {
      // Fullscreen: classic dedicated volume pane (index 1) with a separator.
      // Grid tiles: volume is an *overlay* pinned to the bottom band of the
      // price pane -- its own hidden scale, no separator, translucent bars --
      // so the candles keep the full tile height (like TradingView's default).
      volume = interactive
        ? chart.addSeries(HistogramSeries, { color: bench, priceFormat: { type: "volume" }, priceLineVisible: false }, 1)
        : chart.addSeries(
            HistogramSeries,
            { color: bench, priceFormat: { type: "volume" }, priceLineVisible: false, priceScaleId: "vol-overlay" },
            0
          );
      volumeRef.current = volume;
      // Volume has a hard zero baseline -- log(0) is undefined, so it is never
      // log scale regardless of the price setting. For the grid overlay we also
      // pin it to the bottom ~28% of the pane via its own scaleMargins.
      volume.priceScale().applyOptions(
        interactive
          ? { mode: PriceScaleMode.Normal }
          : { mode: PriceScaleMode.Normal, scaleMargins: { top: 0.72, bottom: 0 } }
      );
      if (interactive) {
        // Stretch factor (not a pixel setHeight) so the volume pane keeps a
        // fixed ~20% share of whatever the tile's actual rendered height ends
        // up being -- tiles are sized by CSS aspect-ratio now, not a fixed px
        // height, so the real height isn't known synchronously at this point.
        const panes = chart.panes();
        if (panes[0]) panes[0].setStretchFactor(4);
        if (panes[1]) panes[1].setStretchFactor(1);
      }
    }

    let week52HighLine: IPriceLine | null = null;
    let week52LowLine: IPriceLine | null = null;

    if (settings.hoverTooltip && tooltipRef.current) {
      const tip = tooltipRef.current;
      chart.subscribeCrosshairMove((param) => {
        if (!param.time || !param.seriesData.size) {
          tip.style.display = "none";
          return;
        }
        const bar = param.seriesData.get(priceSeries) as
          | { open?: number; high?: number; low?: number; close?: number; value?: number }
          | undefined;
        const vol = volume ? (param.seriesData.get(volume) as { value: number } | undefined)?.value : undefined;
        if (!bar) {
          tip.style.display = "none";
          return;
        }
        tip.style.display = "block";
        tip.textContent = isOhlc
          ? `O ${fmt(bar.open!)}  H ${fmt(bar.high!)}  L ${fmt(bar.low!)}  C ${fmt(bar.close!)}${vol != null ? `  V ${fmt(vol)}` : ""}`
          : `C ${fmt((bar.close ?? bar.value)!)}${vol != null ? `  V ${fmt(vol)}` : ""}`;
      });
    }

    void api
      .priceHistory(symbol, lookback)
      .then((r) => {
        if (cancelled) return;
        if (r.points.length === 0) {
          setFailed(true);
          return;
        }
        // "Paint price bars" -- same Pocket Pivot Volume classification used
        // for the volume histogram below, applied to the candles/bars
        // themselves. Candles/Bar chart types only.
        let paintColors: (string | null)[] | null = null;
        if (ppvConfig?.paintPriceBars && isOhlc) {
          const closeVolPoints = r.points.map((p) => ({ close: parseFloat(p.close), volume: p.volume }));
          const pocketPivots = computePocketPivots(closeVolPoints, ppvConfig.ppLookback);
          const categories = classifyVolume(
            closeVolPoints.map((p, i) => ({ ...p, pocketPivot: pocketPivots[i] })),
            {
              volMaLength: ppvConfig.volMaLength,
              lowVolFraction: ppvConfig.lowVolFraction,
              powerVolumeThreshold: ppvConfig.powerVolumeThreshold,
              showPowerVolume: ppvConfig.showPowerVolume,
              showPowerVolumeDownDays: ppvConfig.showPowerVolumeDownDays,
            }
          );
          const hvDateColor = new Map<string, string>();
          for (const [m, color, on] of [
            [r.hve, ppvConfig.colorHve, ppvConfig.paintHve],
            [r.hvy, ppvConfig.colorHvy, ppvConfig.paintHvy],
            [r.hvq, ppvConfig.colorHvq, ppvConfig.paintHvq],
          ] as const) {
            if (m && on) hvDateColor.set(m.trading_date, color);
          }
          paintColors = r.points.map((p, i) => {
            const hvColor = hvDateColor.get(p.trading_date);
            if (hvColor) return hvColor;
            const isUp = i === 0 ? true : parseFloat(p.close) >= parseFloat(r.points[i - 1].close);
            if (categories[i] === "ppv" && ppvConfig.paintPocketPivot) return ppvConfig.colorPocketPivot;
            if (categories[i] === "power" && ppvConfig.paintPower) return isUp ? ppvConfig.colorPowerUp : ppvConfig.colorPowerDown;
            if (categories[i] === "dry" && ppvConfig.paintDry) return ppvConfig.colorDry;
            return null;
          });
        }

        if (isOhlc) {
          priceSeries.setData(
            r.points.map((p, i) => {
              const base = {
                time: toTime(p.trading_date),
                open: parseFloat(p.open),
                high: parseFloat(p.high),
                low: parseFloat(p.low),
                close: parseFloat(p.close),
              };
              const paint = paintColors?.[i];
              return paint ? { ...base, color: paint, borderColor: paint, wickColor: paint } : base;
            }) as never
          );
        } else {
          priceSeries.setData(r.points.map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.close) })) as never);
        }

        const closes = r.points.map((p) => parseFloat(p.close));
        for (const { ind, series } of indicatorSeries) {
          const values = computeIndicator(ind.type, ind.length, closes);
          series.setData(
            r.points
              .map((p, i) => ({ time: toTime(p.trading_date), value: values[i] }))
              .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
          );
        }

        if (ppvConfig) {
          const closeVolPoints = r.points.map((p) => ({ close: parseFloat(p.close), volume: p.volume }));
          const pocketPivots = computePocketPivots(closeVolPoints, ppvConfig.ppLookback);
          const categories = classifyVolume(
            closeVolPoints.map((p, i) => ({ ...p, pocketPivot: pocketPivots[i] })),
            {
              volMaLength: ppvConfig.volMaLength,
              lowVolFraction: ppvConfig.lowVolFraction,
              powerVolumeThreshold: ppvConfig.powerVolumeThreshold,
              showPowerVolume: ppvConfig.showPowerVolume,
              showPowerVolumeDownDays: ppvConfig.showPowerVolumeDownDays,
            }
          );
          const hvColorByDate = new Map<string, string>();
          for (const [m, color] of [
            [r.hve, ppvConfig.colorHve],
            [r.hvy, ppvConfig.colorHvy],
            [r.hvq, ppvConfig.colorHvq],
          ] as const) {
            if (m) hvColorByDate.set(m.trading_date, color);
          }
          const categoryColor: Record<string, string> = {
            ppv: ppvConfig.colorPocketPivot,
            rgv: ppvConfig.colorHighUp,
            rrv: ppvConfig.colorHighDown,
            dry: ppvConfig.colorDry,
            noise: chartPalette().quietVolume,
          };
          volume?.setData(
            r.points.map((p, i) => {
              const isUp = i === 0 ? true : parseFloat(p.close) >= parseFloat(r.points[i - 1].close);
              const categoryColorForBar =
                categories[i] === "power" ? (isUp ? ppvConfig.colorPowerUp : ppvConfig.colorPowerDown) : categoryColor[categories[i]];
              return {
                time: toTime(p.trading_date),
                value: p.volume,
                color: volAlpha(hvColorByDate.get(p.trading_date) ?? categoryColorForBar),
              };
            })
          );
        } else {
          volume?.setData(
            r.points.map((p, i) => ({
              time: toTime(p.trading_date),
              value: p.volume,
              color: volAlpha(i > 0 && parseFloat(p.close) < parseFloat(r.points[i - 1].close) ? volDown : volUp),
            }))
          );
        }
        const pal = chartPalette();
        const markers: SeriesMarker<Time>[] = r.points
          .filter(
            (p) =>
              (p.pocket_pivot && settings.markerPocketPivot) ||
              (p.buyable_gap_up && settings.markerGapUp) ||
              (p.stage2_breakout && settings.markerStage2)
          )
          .map((p) => {
            if (p.stage2_breakout && settings.markerStage2) {
              return { time: toTime(p.trading_date), position: "belowBar", color: up, shape: "arrowUp", text: "S2" };
            }
            if (p.buyable_gap_up && settings.markerGapUp) {
              return { time: toTime(p.trading_date), position: "belowBar", color: pal.markerGapUp, shape: "circle", text: "GU" };
            }
            return { time: toTime(p.trading_date), position: "belowBar", color: pal.markerPocketPivot, shape: "circle", text: "PP" };
          });

        const tradingDates = r.points.map((p) => p.trading_date);
        if (settings.markerEarnings) {
          for (const e of r.earnings) {
            const bar = nearestBarDate(tradingDates, e.trading_date);
            if (bar) markers.push({ time: toTime(bar), position: "aboveBar", color: pal.markerEarnings, shape: "circle", text: "E" });
          }
        }
        if (settings.markerCorpAction) {
          for (const c of r.corp_actions) {
            const bar = nearestBarDate(tradingDates, c.trading_date);
            if (bar) markers.push({ time: toTime(bar), position: "aboveBar", color: pal.markerCorpAction, shape: "square", text: formatCorpAction(c) });
          }
        }
        if (ppvConfig?.showBullSnort) {
          const snorts = findBullSnorts(
            r.points.map((p) => ({ close: parseFloat(p.close), high: parseFloat(p.high), low: parseFloat(p.low), volume: p.volume })),
            {
              bullSnortVolMaLength: ppvConfig.bullSnortVolMaLength,
              snortVolumeMultiple: ppvConfig.snortVolumeMultiple,
              closingRangePct: ppvConfig.closingRangePct,
            }
          );
          for (let i = 0; i < r.points.length; i++) {
            if (snorts[i]) {
              markers.push({
                time: toTime(r.points[i].trading_date),
                position: "belowBar",
                color: ppvConfig.colorBullSnort,
                shape: "square",
                text: "BS",
              });
            }
          }
        }
        markers.sort((a, b) => (a.time as number) - (b.time as number));
        markersApi.setMarkers(markers);

        if (ppvConfig) {
          setVolStats(
            computeVolumeStats(
              r.points.map((p) => ({ close: parseFloat(p.close), high: parseFloat(p.high), low: parseFloat(p.low), volume: p.volume })),
              {
                turnoverPeriod: ppvConfig.turnoverPeriod,
                turnoverMethod: ppvConfig.turnoverMethod,
                rvolLookback: ppvConfig.rvolLookback,
                udLookback: ppvConfig.udLookback,
              }
            )
          );
        }

        if (ppvConfig && volume) {
          const byDate = new Map<string, { labels: string[]; color: string }>();
          for (const [labelText, m, color] of [
            ["HVE", r.hve, ppvConfig.colorHve],
            ["HVY", r.hvy, ppvConfig.colorHvy],
            ["HVQ", r.hvq, ppvConfig.colorHvq],
          ] as const) {
            if (m && tradingDates.includes(m.trading_date)) {
              const cur = byDate.get(m.trading_date);
              byDate.set(m.trading_date, { labels: [...(cur?.labels ?? []), labelText], color });
            }
          }
          const volMarkers: SeriesMarker<Time>[] = [...byDate.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([d, v]) => ({ time: toTime(d), position: "aboveBar", color: v.color, shape: "circle", text: v.labels.join("/") }));
          createSeriesMarkers(volume, volMarkers);
        }

        if (settings.week52Lines) {
          if (r.week52_high != null) {
            week52HighLine = priceSeries.createPriceLine({
              price: parseFloat(r.week52_high),
              color: bench,
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: true,
              title: "52W H",
            });
          }
          if (r.week52_low != null) {
            week52LowLine = priceSeries.createPriceLine({
              price: parseFloat(r.week52_low),
              color: bench,
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: true,
              title: "52W L",
            });
          }
        }
        const total = r.points.length;
        if (interactive) {
          // Fullscreen: open on a legible recent slice; pan/zoom reveals the rest.
          const visibleBars = Math.min(total, 70);
          chart.timeScale().setVisibleLogicalRange({
            from: total - visibleBars,
            to: total - 1 + settings.rightOffset,
          });
        } else {
          // Grid: show the WHOLE fetched range (3M/6M/1Y/3Y as picked). You're
          // scanning many names — you want May→now in one tile. Resize-then-fit
          // now, and again after layout settles (at mount the tile can still be
          // 0-width, which would leave the fit stuck on a sliver).
          chart.timeScale().applyOptions({ rightOffset: 5 });
          fitGridRef.current?.();
          requestAnimationFrame(() => {
            if (!cancelled) fitGridRef.current?.();
          });
        }
        setLoaded(true);
        setPoints(r.points);
        setPriceHeight(priceLikePaneHeight(chart));
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
      chart.unsubscribeClick(onChartClick);
      el.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      if (week52HighLine) priceSeries.removePriceLine(week52HighLine);
      if (week52LowLine) priceSeries.removePriceLine(week52LowLine);
      chart.remove();
      chartRef.current = null;
      priceSeriesRef.current = null;
      drawingsPrimitiveRef.current = null;
      volumeRef.current = null;
      alphaSeriesRef.current = null;
      alphaMarkersRef.current = null;
      alphaThresholdLineRef.current = null;
      rsiSeriesRef.current = null;
      rsiUpperLineRef.current = null;
      rsiLowerLineRef.current = null;
      macdLineRef.current = null;
      macdSignalRef.current = null;
      macdHistRef.current = null;
      bollingerUpperRef.current = null;
      bollingerMidRef.current = null;
      bollingerLowerRef.current = null;
      compareSeriesRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, symbol, lookback, cfg.height, settings, interactive, ppvConfig, mode]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !visible) return;
    if (!compareSymbol) {
      if (compareSeriesRef.current) {
        safeRemoveSeries(chart, compareSeriesRef.current);
        compareSeriesRef.current = null;
      }
      return;
    }
    let cancelled = false;
    void api
      .priceHistory(compareSymbol, lookback)
      .then((r) => {
        if (cancelled || !chartRef.current) return;
        if (!compareSeriesRef.current) {
          const focus = chartPalette().focus;
          compareSeriesRef.current = chartRef.current.addSeries(
            LineSeries,
            { color: focus, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceScaleId: "compare", crosshairMarkerVisible: false },
            0
          );
          chartRef.current.priceScale("compare").applyOptions({ mode: PriceScaleMode.Percentage, visible: false });
        }
        compareSeriesRef.current.setData(r.points.map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.close) })));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [compareSymbol, lookback, visible, settings, interactive, mode]);

  // Simplified Alpha overlay -- same mechanism as the stock dossier chart
  // (see PriceChart.tsx for the full rationale): reuses the RS Line
  // endpoint's ratio field, rendered as a green/red baseline sub-pane with
  // peak markers and a dashed reference-high line. Declared in its own
  // effect (not the mount effect above) since it depends on chartRef
  // already being set and needs to react independently to alphaConfig
  // changes without tearing down the whole chart.
  useEffect(() => {
    if (!visible) return;
    const chart = chartRef.current;
    if (!chart || !alphaConfig) {
      setBeta(null);
      return;
    }
    const cfg2 = alphaConfig;
    const paneIdx = paneIndexFor(instances, settings.volume, "alphaOutperform");
    const series = chart.addSeries(
      BaselineSeries,
      {
        baseValue: { type: "price", price: 0 },
        topLineColor: cfg2.positiveColor,
        topFillColor1: `${cfg2.positiveColor}47`,
        topFillColor2: `${cfg2.positiveColor}0c`,
        bottomLineColor: cfg2.negativeColor,
        bottomFillColor1: `${cfg2.negativeColor}0c`,
        bottomFillColor2: `${cfg2.negativeColor}47`,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
      },
      paneIdx
    );
    const markersApi = createSeriesMarkers(series, []);
    const panes = chart.panes();
    if (panes[paneIdx]) panes[paneIdx].setStretchFactor(1.2);
    alphaSeriesRef.current = series;
    alphaMarkersRef.current = markersApi;
    setPriceHeight(priceLikePaneHeight(chart));

    let cancelled = false;
    void api
      .rsLine(symbol, Math.min(lookback, 252), cfg2.benchmark)
      .then((r) => {
        if (cancelled) return;
        const alpha = computeAlpha(
          r.points.map((p) => ({ date: p.date, ratio: parseFloat(p.ratio) })),
          cfg2.period
        );
        setBeta(computeBeta(r.points.map((p) => parseFloat(p.stock_close)), r.points.map((p) => parseFloat(p.index_close))));
        if (alpha.length === 0) return;
        series.setData(alpha.map((a) => ({ time: toTime(a.date), value: a.value })));

        if (cfg2.showThresholdLine) {
          const window = alpha.slice(-cfg2.thresholdWindow).map((a) => a.value);
          const threshold = window.length ? Math.max(...window) : null;
          if (threshold != null) {
            alphaThresholdLineRef.current = series.createPriceLine({
              price: threshold,
              color: cfg2.longPeakColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: `${cfg2.thresholdWindow}d high`,
            });
          }
        }

        const values = alpha.map((a) => a.value);
        const shortPeaks = cfg2.showShortPeaks ? findPeaks(values, cfg2.shortPeakWindow) : [];
        const longPeaks = cfg2.showLongPeaks ? findPeaks(values, cfg2.longPeakWindow) : [];
        const markers: SeriesMarker<Time>[] = [];
        for (let i = 0; i < alpha.length; i++) {
          if (cfg2.showLongPeaks && longPeaks[i]) {
            markers.push({ time: toTime(alpha[i].date), position: "aboveBar", color: cfg2.longPeakColor, shape: "circle", text: "H" });
          } else if (cfg2.showShortPeaks && shortPeaks[i]) {
            markers.push({ time: toTime(alpha[i].date), position: "aboveBar", color: cfg2.shortPeakColor, shape: "circle", text: "" });
          }
        }
        markersApi.setMarkers(markers);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      safeRemoveSeries(chart, series);
      alphaSeriesRef.current = null;
      alphaMarkersRef.current = null;
      alphaThresholdLineRef.current = null;
    };
  }, [
    visible,
    symbol,
    lookback,
    interactive,
    paneKey,
    mode,
    alphaConfig?.benchmark,
    alphaConfig?.period,
    alphaConfig?.shortPeakWindow,
    alphaConfig?.longPeakWindow,
    alphaConfig?.showShortPeaks,
    alphaConfig?.showLongPeaks,
    alphaConfig?.showThresholdLine,
    alphaConfig?.thresholdWindow,
    alphaConfig?.positiveColor,
    alphaConfig?.negativeColor,
    alphaConfig?.shortPeakColor,
    alphaConfig?.longPeakColor,
  ]);

  // RSI/MACD -- same real per-bar computation as PriceChart.tsx
  // (rsiMacdMath.ts), reusing the `points` state populated by the mount
  // effect's fetch above instead of a second network call.
  useEffect(() => {
    if (!visible) return;
    const chart = chartRef.current;
    if (!chart || !rsiConfig || points.length === 0) return;
    const c = rsiConfig;
    const paneIdx = paneIndexFor(instances, settings.volume, "rsi");
    const series = chart.addSeries(LineSeries, { color: c.lineColor, lineWidth: 2, priceLineVisible: false, crosshairMarkerVisible: false }, paneIdx);
    const closes = points.map((p) => parseFloat(p.close));
    const rsiValues = computeRSI(closes, c.length);
    series.setData(
      points
        .map((p, i) => ({ time: toTime(p.trading_date), value: rsiValues[i] }))
        .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
    );
    if (c.showLevels) {
      rsiUpperLineRef.current = series.createPriceLine({
        price: c.overboughtLevel,
        color: c.overboughtColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "OB",
      });
      rsiLowerLineRef.current = series.createPriceLine({
        price: c.oversoldLevel,
        color: c.oversoldColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "OS",
      });
    }
    rsiSeriesRef.current = series;
    setPriceHeight(priceLikePaneHeight(chart));
    return () => {
      safeRemoveSeries(chart, series);
      rsiSeriesRef.current = null;
      rsiUpperLineRef.current = null;
      rsiLowerLineRef.current = null;
    };
  }, [
    visible,
    points,
    paneKey,
    rsiConfig?.length,
    rsiConfig?.overboughtLevel,
    rsiConfig?.oversoldLevel,
    rsiConfig?.showLevels,
    rsiConfig?.lineColor,
    rsiConfig?.overboughtColor,
    rsiConfig?.oversoldColor,
  ]);

  useEffect(() => {
    if (!visible) return;
    const chart = chartRef.current;
    if (!chart || !macdConfig || points.length === 0) return;
    const c = macdConfig;
    const paneIdx = paneIndexFor(instances, settings.volume, "macd");
    const closes = points.map((p) => parseFloat(p.close));
    const { macd, signal, hist } = computeMACD(closes, c.fastLength, c.slowLength, c.signalLength);

    let histSeries: ISeriesApi<"Histogram"> | null = null;
    if (c.showHistogram) {
      histSeries = chart.addSeries(HistogramSeries, { priceLineVisible: false }, paneIdx);
      histSeries.setData(
        points
          .map((p, i) => ({ time: toTime(p.trading_date), value: hist[i], color: (hist[i] ?? 0) >= 0 ? c.histUpColor : c.histDownColor }))
          .filter((d): d is { time: UTCTimestamp; value: number; color: string } => d.value != null)
      );
    }
    const macdSeries = chart.addSeries(LineSeries, { color: c.macdColor, lineWidth: 2, priceLineVisible: false, crosshairMarkerVisible: false }, paneIdx);
    macdSeries.setData(
      points
        .map((p, i) => ({ time: toTime(p.trading_date), value: macd[i] }))
        .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
    );
    let signalSeries: ISeriesApi<"Line"> | null = null;
    if (c.showSignal) {
      signalSeries = chart.addSeries(LineSeries, { color: c.signalColor, lineWidth: 1, priceLineVisible: false, crosshairMarkerVisible: false }, paneIdx);
      signalSeries.setData(
        points
          .map((p, i) => ({ time: toTime(p.trading_date), value: signal[i] }))
          .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
      );
    }
    macdLineRef.current = macdSeries;
    macdSignalRef.current = signalSeries;
    macdHistRef.current = histSeries;
    setPriceHeight(priceLikePaneHeight(chart));
    return () => {
      safeRemoveSeries(chart, macdSeries);
      safeRemoveSeries(chart, signalSeries);
      safeRemoveSeries(chart, histSeries);
      macdLineRef.current = null;
      macdSignalRef.current = null;
      macdHistRef.current = null;
    };
  }, [
    visible,
    points,
    paneKey,
    macdConfig?.fastLength,
    macdConfig?.slowLength,
    macdConfig?.signalLength,
    macdConfig?.macdColor,
    macdConfig?.signalColor,
    macdConfig?.histUpColor,
    macdConfig?.histDownColor,
    macdConfig?.showHistogram,
    macdConfig?.showSignal,
  ]);

  // Bollinger Bands -- draws directly on the price pane (0), not a sub-pane.
  useEffect(() => {
    if (!visible) return;
    const chart = chartRef.current;
    if (!chart || !bollingerConfig || points.length === 0) return;
    const c = bollingerConfig;
    const closes = points.map((p) => parseFloat(p.close));
    const { upper, mid, lower } = computeBollinger(closes, c.length, c.stdDevMultiplier);

    const upperSeries = chart.addSeries(LineSeries, { color: c.upperColor, lineWidth: 1, priceLineVisible: false, crosshairMarkerVisible: false }, 0);
    upperSeries.setData(
      points
        .map((p, i) => ({ time: toTime(p.trading_date), value: upper[i] }))
        .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
    );
    const lowerSeries = chart.addSeries(LineSeries, { color: c.lowerColor, lineWidth: 1, priceLineVisible: false, crosshairMarkerVisible: false }, 0);
    lowerSeries.setData(
      points
        .map((p, i) => ({ time: toTime(p.trading_date), value: lower[i] }))
        .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
    );
    let midSeries: ISeriesApi<"Line"> | null = null;
    if (c.showMid) {
      midSeries = chart.addSeries(LineSeries, { color: c.midColor, lineWidth: 1, priceLineVisible: false, crosshairMarkerVisible: false }, 0);
      midSeries.setData(
        points
          .map((p, i) => ({ time: toTime(p.trading_date), value: mid[i] }))
          .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
      );
    }
    bollingerUpperRef.current = upperSeries;
    bollingerMidRef.current = midSeries;
    bollingerLowerRef.current = lowerSeries;
    return () => {
      safeRemoveSeries(chart, upperSeries);
      safeRemoveSeries(chart, midSeries);
      safeRemoveSeries(chart, lowerSeries);
      bollingerUpperRef.current = null;
      bollingerMidRef.current = null;
      bollingerLowerRef.current = null;
    };
  }, [
    visible,
    points,
    bollingerConfig?.length,
    bollingerConfig?.stdDevMultiplier,
    bollingerConfig?.showMid,
    bollingerConfig?.upperColor,
    bollingerConfig?.midColor,
    bollingerConfig?.lowerColor,
  ]);

  // Authoritative price-pane-height sync, run after every other pane effect
  // above has made its synchronous addSeries/setStretchFactor calls for this
  // commit -- lightweight-charts settles pane pixel heights on its own
  // internal render pass, not synchronously inline with those calls, so
  // reading getHeight() immediately after any single pane effect can catch
  // a stale mid-update number. One rAF after the full effect chain runs is
  // enough to read the final, settled layout.
  useEffect(() => {
    if (!visible) return;
    const chart = chartRef.current;
    if (!chart) return;
    const raf = requestAnimationFrame(() => setPriceHeight(priceLikePaneHeight(chart)));
    return () => cancelAnimationFrame(raf);
  }, [visible, paneKey, points]);

  // Grid tiles: after data + layout settle, force the WHOLE range into view.
  // This effect runs post-commit, once the browser has laid the tile out at
  // its real width, so `fitGrid` (resize-to-container + fitContent) finally
  // has a non-zero box to work with. Retry a couple of times to cover the
  // frame where autoSize's own observer is still catching up.
  useEffect(() => {
    if (interactive || points.length < 2) return;
    const run = () => fitGridRef.current?.();
    run();
    const r1 = requestAnimationFrame(run);
    const t1 = window.setTimeout(run, 80);
    const t2 = window.setTimeout(run, 280);
    return () => {
      cancelAnimationFrame(r1);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [points, interactive, visible]);

  return (
    <div
      ref={outerRef}
      className={`rounded-lg border bg-surface p-2 ${
        selected ? "border-active-mark shadow-[0_0_0_1px_var(--active-mark)]" : "border-border"
      }`}
      style={{
        display: stretch ? "flex" : undefined,
        height: stretch ? "100%" : undefined,
        flexDirection: stretch ? "column" : undefined,
      }}
    >
      <div className="mb-1 flex shrink-0 items-center justify-between">
        <span className="flex items-center gap-1.5">
          {onToggleSelect && (
            <input
              type="checkbox"
              aria-label={`Select ${symbol}`}
              checked={!!selected}
              onChange={onToggleSelect}
            />
          )}
          <StockLink
            symbol={symbol}
            className={`font-data font-semibold hover:text-accent hover:underline ${size === "lg" ? "text-[14px]" : "text-xs"}`}
          />
        </span>
        <div className="flex items-center gap-1.5">
          {label && <span className="text-xs text-muted">{label}</span>}
          {onExpand && (
            <button
              type="button"
              title={`Fullscreen ${symbol}`}
              onClick={onExpand}
              className="flex items-center justify-center rounded p-0.5 text-muted hover:text-primary"
            >
              <IconExpand />
            </button>
          )}
        </div>
      </div>
      <div
        ref={wrapRef}
        className={`relative w-full ${stretch ? "min-h-0 flex-1" : ""}`}
        style={
          stretch
            ? undefined
            : { aspectRatio: cfg.aspect, minHeight: cfg.height * 0.55, maxHeight: cfg.height * 1.75 }
        }
      >
        <div ref={containerRef} className="h-full w-full" />
        <div
          ref={tooltipRef}
          className="pointer-events-none absolute bottom-1 left-1 z-10 rounded bg-surface/90 px-1.5 py-0.5 font-data text-xs"
          style={{ display: "none" }}
        />
        {(loaded || visible) && (
          <IndicatorLegend
            instances={instances}
            onChange={onInstancesChange}
            onOpenSettings={setModalId}
            maSlots={settings.indicators}
            onToggleMa={onToggleMa}
            onOpenAllSettings={onOpenAllSettings}
            defaultCollapsed={!interactive}
          />
        )}
        {interactive && (
          <DrawToolbar
            mode={drawMode}
            onModeChange={setDrawMode}
            color={drawColor}
            onColorChange={setDrawColor}
            onClear={clearDrawings}
            onExport={exportChart}
            hasDrawings={drawings.length > 0}
          />
        )}
        {ppvConfig && (
          <div className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden" style={{ height: priceHeight ?? "100%" }}>
            <VolumeStatsBadges config={ppvConfig} stats={volStats} />
          </div>
        )}
        {alphaConfig && beta != null && (
          <span
            className="pointer-events-none absolute right-1 top-1 z-10 rounded bg-surface/85 px-1.5 py-0.5 font-data text-xs text-muted backdrop-blur-sm"
            title="Real beta vs benchmark — full CAPM alpha still needs a risk-free rate"
          >
            β {beta.toFixed(2)}
          </span>
        )}
        {!failed && !loaded && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">
            {visible ? "Loading…" : ""}
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">No chart data</div>
        )}
        {epsInst && (loaded || visible) && (
          <div className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden" style={{ height: priceHeight ?? "100%" }}>
            <EpsRevenueTable symbol={symbol} config={epsInst.config} />
          </div>
        )}
      </div>
      {modalId &&
        (() => {
          const inst = instances.find((i) => i.id === modalId);
          if (!inst) return null;
          return (
            <IndicatorSettingsModal
              instance={inst}
              onChange={(next) => onInstancesChange(instances.map((i) => (i.id === next.id ? next : i)))}
              onClose={() => setModalId(null)}
            />
          );
        })()}
      {(size === "lg" || stretch) && (loaded || visible) && (
        <div className="mt-1 flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted">
          {settings.indicators
            .filter((ind) => ind.visible)
            .map((ind) => (
              <span key={ind.id} className="text-secondary">
                <span style={{ color: ind.color }} aria-hidden>—</span> {ind.type}{ind.length}
              </span>
            ))}
          {settings.markerPocketPivot && <span className="text-secondary"><span style={{ color: MARKER_CSS.pocketPivot }} aria-hidden>●</span> PP</span>}
          {settings.markerGapUp && <span className="text-secondary"><span style={{ color: MARKER_CSS.gapUp }} aria-hidden>●</span> GU</span>}
          {settings.markerStage2 && <span className="text-secondary"><span style={{ color: "var(--up)" }} aria-hidden>▲</span> S2</span>}
          {settings.markerEarnings && <span className="text-secondary"><span style={{ color: MARKER_CSS.earnings }} aria-hidden>●</span> Earnings</span>}
          {settings.markerCorpAction && <span className="text-secondary"><span style={{ color: MARKER_CSS.corpAction }} aria-hidden>■</span> Corp action</span>}
          {compareSymbol && <span style={{ color: "var(--series-focus)" }}>— {compareSymbol} (% compare)</span>}
        </div>
      )}
    </div>
  );
}
