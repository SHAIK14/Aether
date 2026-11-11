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
import {
  api,
  type CorpActionMarkerPoint,
  type EarningsMarkerPoint,
  type HighestVolumeMarkerPoint,
  type PricePoint,
} from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { loadChartSettings, saveChartSettings, CHART_SETTINGS_EVENT, type ChartSettings, type ChartType } from "@/components/charts/chartSettings";
import { snapToBar, toPriceScaleMode } from "@/components/charts/chartScale";
import { formatCorpAction, nearestBarDate } from "@/components/charts/corpActionLabel";
import { computeIndicator } from "@/components/charts/indicatorMath";
import { classifyVolume, computePocketPivots } from "@/components/charts/volumeClassification";
import { computeVolumeStats, findBullSnorts, type VolumeStats } from "@/components/charts/volumeStats";
import { VolumeStatsBadges } from "@/components/charts/VolumeStatsBadges";
import { EpsRevenueTable } from "@/components/charts/EpsRevenueTable";
import { computeAlpha, computeBeta, findPeaks } from "@/components/charts/alphaMath";
import { computeMACD, computeRSI } from "@/components/charts/rsiMacdMath";
import { computeBollinger } from "@/components/charts/bollingerMath";
import { IndicatorLegend } from "@/components/charts/IndicatorLegend";
import { IndicatorSettingsModal } from "@/components/charts/IndicatorSettingsModal";
import { ChartSettingsModal } from "@/components/charts/ChartSettingsModal";
import {
  loadIndicatorInstances,
  saveIndicatorInstances,
  paneIndexFor,
  paneKeyFor,
  type AlphaConfig,
  type BollingerConfig,
  type IndicatorInstance,
  type MacdConfig,
  type PocketPivotVolumeConfig,
  type RsiConfig,
} from "@/components/charts/indicatorInstances";
import { DrawingsPrimitive } from "@/components/charts/drawingPrimitive";
import { loadDrawings, newDrawingId, saveDrawings, type Drawing, type DrawingPoint } from "@/components/charts/drawings";
import { DrawToolbar, type DrawMode } from "@/components/charts/DrawToolbar";
import { chartPalette, MARKER_CSS } from "@/components/charts/chartTheme";
import { IconArea, IconBar, IconCandles, IconLine, IconSettings } from "@/components/charts/LayoutIcons";

const RANGES = [
  { sessions: 90, label: "3M" },
  { sessions: 180, label: "6M" },
  { sessions: 252, label: "1Y" },
  { sessions: 756, label: "3Y" },
] as const;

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

export function PriceChart({ symbol }: { symbol: string }) {
  const { mode } = useTheme();
  const [settings, setSettings] = useState<ChartSettings>(() => loadChartSettings());
  const [chartModal, setChartModal] = useState(false);
  const [chartModalTab, setChartModalTab] = useState<"symbol" | "indicators">("symbol");
  const [points, setPoints] = useState<PricePoint[]>([]);
  const pointsRef = useRef<PricePoint[]>([]);
  pointsRef.current = points;
  const [week52, setWeek52] = useState<{ high: number | null; low: number | null }>({ high: null, low: null });
  const [earnings, setEarnings] = useState<EarningsMarkerPoint[]>([]);
  const [corpActions, setCorpActions] = useState<CorpActionMarkerPoint[]>([]);
  const [hve, setHve] = useState<HighestVolumeMarkerPoint | null>(null);
  const [hvy, setHvy] = useState<HighestVolumeMarkerPoint | null>(null);
  const [hvq, setHvq] = useState<HighestVolumeMarkerPoint | null>(null);
  const [volStats, setVolStats] = useState<VolumeStats>({ avgTurnoverCr: null, rvolPct: null, udRatio: null });
  const [sessions, setSessions] = useState<number>(settings.defaultSessions);
  const [loading, setLoading] = useState(true);
  const [compareInput, setCompareInput] = useState("");
  const [beta, setBeta] = useState<number | null>(null);
  const [drawMode, setDrawMode] = useState<DrawMode>("none");
  const drawModeRef = useRef<DrawMode>("none");
  const magnetRef = useRef(settings.magnetSnap);
  magnetRef.current = settings.magnetSnap;
  const [drawColor, setDrawColor] = useState("#f59e0b");
  const drawColorRef = useRef("#f59e0b");
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  // Always-synchronous mirror of `drawings` -- a mid-drag pointerup handler
  // that read React state (or even drawingsPrimitive.drawings, since that's
  // only updated from inside a setState updater) could run before React 18's
  // batching flushes the drag's setDrawings calls, persisting stale data.
  // Plain ref writes have no such delay.
  const liveDrawingsRef = useRef<Drawing[]>([]);
  const pendingPointRef = useRef<DrawingPoint | null>(null);
  const drawingsPrimitiveRef = useRef<DrawingsPrimitive | null>(null);
  const [priceHeight, setPriceHeight] = useState<number | null>(null);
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

  // Delete/Backspace removes the selected drawing -- ignored while the user
  // is typing anywhere else on the page (the compare-symbol input, etc).
  useEffect(() => {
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
  }, [symbol]);

  // Loads (never saves) on symbol change -- saving happens explicitly at
  // the point of mutation (see addDrawing/clearDrawings below), not via a
  // generic "save whenever `drawings` changes" effect. That generic form
  // would race this load: on mount, `drawings` is still its initial `[]`
  // when a same-render sync effect fires, and would overwrite any real
  // saved drawings with an empty array before this load's setDrawings
  // actually flushes.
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

  const [compareSymbol, setCompareSymbol] = useState<string | null>(null);
  const [instances, setInstances] = useState<IndicatorInstance[]>(() => loadIndicatorInstances());
  const [modalId, setModalId] = useState<string | null>(null);

  function updateInstances(next: IndicatorInstance[]) {
    setInstances(next);
    saveIndicatorInstances(next);
  }

  useEffect(() => {
    const onExt = (e: Event) => {
      const next = (e as CustomEvent<ChartSettings>).detail;
      if (next) {
        setSettings(next);
        setSessions(next.defaultSessions);
      }
    };
    window.addEventListener(CHART_SETTINGS_EVENT, onExt);
    return () => window.removeEventListener(CHART_SETTINGS_EVENT, onExt);
  }, []);

  const ppv = instances.find((i): i is Extract<IndicatorInstance, { type: "pocketPivotVolume" }> => i.type === "pocketPivotVolume" && i.visible);
  const alphaInst = instances.find((i): i is Extract<IndicatorInstance, { type: "alphaOutperform" }> => i.type === "alphaOutperform" && i.visible);
  const epsInst = instances.find((i): i is Extract<IndicatorInstance, { type: "epsTable" }> => i.type === "epsTable" && i.visible);
  const rsiInst = instances.find((i): i is Extract<IndicatorInstance, { type: "rsi" }> => i.type === "rsi" && i.visible);
  const macdInst = instances.find((i): i is Extract<IndicatorInstance, { type: "macd" }> => i.type === "macd" && i.visible);
  const bollingerInst = instances.find((i): i is Extract<IndicatorInstance, { type: "bollinger" }> => i.type === "bollinger" && i.visible);
  const ppvConfig: PocketPivotVolumeConfig | null = ppv?.config ?? null;
  const alphaConfig: AlphaConfig | null = alphaInst?.config ?? null;
  const rsiConfig: RsiConfig | null = rsiInst?.config ?? null;
  const macdConfig: MacdConfig | null = macdInst?.config ?? null;
  const bollingerConfig: BollingerConfig | null = bollingerInst?.config ?? null;
  const paneKey = paneKeyFor(instances);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<"Candlestick" | "Bar" | "Area" | "Line"> | null>(null);
  const isOhlcRef = useRef(true);
  const indicatorSeriesRef = useRef<{ id: string; type: "SMA" | "EMA"; length: number; series: ISeriesApi<"Line"> }[]>([]);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const volumeMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const week52HighRef = useRef<IPriceLine | null>(null);
  const week52LowRef = useRef<IPriceLine | null>(null);
  const compareSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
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
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let on = true;
    setLoading(true);
    void api
      .priceHistory(symbol, sessions)
      .then((r) => {
        if (!on) return;
        setPoints(r.points);
        setWeek52({
          high: r.week52_high != null ? parseFloat(r.week52_high) : null,
          low: r.week52_low != null ? parseFloat(r.week52_low) : null,
        });
        setEarnings(r.earnings);
        setCorpActions(r.corp_actions);
        setHve(r.hve);
        setHvy(r.hvy);
        setHvq(r.hvq);
      })
      .catch(() => on && setPoints([]))
      .finally(() => on && setLoading(false));
    return () => {
      on = false;
    };
  }, [symbol, sessions]);

  // Compare overlay: an independent % line for a second symbol, own
  // (hidden) percentage-mode price scale so it never distorts the main
  // candle axis. Reuses --series-focus, the palette's designated
  // "comparison line" color (see docs/UI_V3.md).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (!compareSymbol) {
      if (compareSeriesRef.current) {
        safeRemoveSeries(chart, compareSeriesRef.current);
        compareSeriesRef.current = null;
      }
      return;
    }
    let cancelled = false;
    void api
      .priceHistory(compareSymbol, sessions)
      .then((r) => {
        if (cancelled) return;
        if (!compareSeriesRef.current) {
          const focus = chartPalette().focus;
          compareSeriesRef.current = chart.addSeries(
            LineSeries,
            { color: focus, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceScaleId: "compare" },
            0
          );
          chart.priceScale("compare").applyOptions({ mode: PriceScaleMode.Percentage, visible: false });
        }
        compareSeriesRef.current.setData(r.points.map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.close) })));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [compareSymbol, sessions]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const up = settings.upColor || chartPalette().up;
    const down = settings.downColor || chartPalette().down;
    const borderUp = settings.borderUpColor || up;
    const borderDown = settings.borderDownColor || down;
    const wickUp = settings.wickUpColor || up;
    const wickDown = settings.wickDownColor || down;
    const bench = chartPalette().bench;
    const border = chartPalette().border;
    const text = chartPalette().text;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: text,
        panes: { separatorColor: border },
      },
      grid: {
        vertLines: { visible: settings.gridVertical, color: border },
        horzLines: { visible: settings.gridHorizontal, color: border },
      },
      rightPriceScale: {
        borderColor: border,
        mode: toPriceScaleMode(settings.priceScaleMode),
        invertScale: settings.invertScale,
      },
      timeScale: { borderColor: border, timeVisible: false, rightOffset: settings.rightOffset },
      crosshair: { mode: 0, horzLine: { visible: settings.crosshairHorizontal, labelVisible: settings.crosshairHorizontal } },
      autoSize: true,
    });
    chartRef.current = chart;

    const resizeObserver = new ResizeObserver(() => {
      setPriceHeight(priceLikePaneHeight(chart));
    });
    resizeObserver.observe(el);

    const isOhlc = settings.chartType === "Candles" || settings.chartType === "Bar";
    isOhlcRef.current = isOhlc;
    const priceSeries =
      settings.chartType === "Bar"
        ? chart.addSeries(BarSeries, { upColor: up, downColor: down } as never, 0)
        : settings.chartType === "Area"
          ? chart.addSeries(AreaSeries, { lineColor: up, topColor: `${up}55`, bottomColor: `${up}05` }, 0)
          : settings.chartType === "Line"
            ? chart.addSeries(LineSeries, { color: up, lineWidth: 2 }, 0)
            : chart.addSeries(
                CandlestickSeries,
                { upColor: up, downColor: down, borderUpColor: borderUp, borderDownColor: borderDown, wickUpColor: wickUp, wickDownColor: wickDown },
                0
              );
    priceSeriesRef.current = priceSeries as ISeriesApi<"Candlestick" | "Bar" | "Area" | "Line">;
    markersRef.current = createSeriesMarkers(priceSeries, []);

    const drawingsPrimitive = new DrawingsPrimitive();
    priceSeries.attachPrimitive(drawingsPrimitive);
    drawingsPrimitiveRef.current = drawingsPrimitive;
    // Push straight from storage (not React state) -- this effect runs once
    // on mount with `[]` deps, so a captured `drawings` state value would be
    // permanently stale; the symbol-keyed load effect elsewhere keeps React
    // state in sync for future mutations, this just guarantees the canvas
    // itself paints the right thing immediately rather than waiting on
    // effect-ordering luck.
    drawingsPrimitive.setDrawings(loadDrawings(symbol));

    const onChartClick: Parameters<typeof chart.subscribeClick>[0] = (param) => {
      if (drawModeRef.current === "none" || !param.point || param.time == null) return;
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

    // Live rubber-band preview: a hover ghost for hline (shows where the
    // ray would land before you click) and, once a trendline's first point
    // is placed, a dashed segment following the cursor to the second point.
    chart.subscribeCrosshairMove((param) => {
      if (drawModeRef.current === "none" || !param.point) {
        if (drawModeRef.current !== "trendline" || !pendingPointRef.current) drawingsPrimitive.setPreview(null);
        return;
      }
      const rawPrice = priceSeries.coordinateToPrice(param.point.y);
      if (rawPrice == null) return;
      const snapped = magnetRef.current && param.time != null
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

    // Select / drag / move existing drawings -- cursor mode only (drawMode
    // "none"); placing NEW points is handled entirely by onChartClick above.
    // This needs real pointerdown/move/up, not chart.subscribeClick, because
    // a drag is a press-move-release gesture, not a simple click.
    function mediaXY(e: PointerEvent): { x: number; y: number } {
      const rect = el!.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    const onPointerDown = (e: PointerEvent) => {
      if (drawModeRef.current !== "none" || e.button !== 0) return;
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
      chart.applyOptions({ handleScroll: true, handleScale: true });
      saveDrawings(symbol, liveDrawingsRef.current);
      setDrawings(liveDrawingsRef.current);
    };

    el.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    indicatorSeriesRef.current = settings.indicators
      .filter((ind) => ind.visible)
      .map((ind) => ({
        id: ind.id,
        type: ind.type,
        length: ind.length,
        series: chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, priceLineVisible: false }, 0),
      }));

    volumeRef.current = chart.addSeries(
      HistogramSeries,
      { color: bench, priceFormat: { type: "volume" }, priceLineVisible: false },
      1
    );
    // Volume has a hard zero baseline -- log(0) is undefined, so a log price
    // scale (set chart-wide via rightPriceScale.mode above, which panes
    // inherit as their default) breaks the volume pane's autoscale. Volume
    // is never log scale regardless of the price setting.
    volumeRef.current.priceScale().applyOptions({ mode: PriceScaleMode.Normal });
    volumeMarkersRef.current = createSeriesMarkers(volumeRef.current, []);
    const panes = chart.panes();
    if (panes[1]) panes[1].setHeight(90);

    if (settings.hoverTooltip && tooltipRef.current) {
      const tip = tooltipRef.current;
      chart.subscribeCrosshairMove((param) => {
        const bar = param.seriesData.get(priceSeries) as
          | { open?: number; high?: number; low?: number; close?: number; value?: number }
          | undefined;
        if (!param.time || !bar) {
          tip.style.display = "none";
          return;
        }
        const vol = (param.seriesData.get(volumeRef.current as ISeriesApi<"Histogram">) as { value: number } | undefined)?.value;
        tip.style.display = "block";
        tip.textContent = isOhlc
          ? `O ${fmt(bar.open!)}  H ${fmt(bar.high!)}  L ${fmt(bar.low!)}  C ${fmt(bar.close!)}${vol != null ? `  V ${fmt(vol)}` : ""}`
          : `C ${fmt((bar.close ?? bar.value)!)}${vol != null ? `  V ${fmt(vol)}` : ""}`;
      });
    }

    return () => {
      resizeObserver.disconnect();
      chart.unsubscribeClick(onChartClick);
      el.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      chart.remove();
      chartRef.current = null;
      priceSeriesRef.current = null;
      indicatorSeriesRef.current = [];
      volumeRef.current = null;
      markersRef.current = null;
      volumeMarkersRef.current = null;
      week52HighRef.current = null;
      week52LowRef.current = null;
      compareSeriesRef.current = null;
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
      drawingsPrimitiveRef.current = null;
    };
    // Chart + series are created once on mount; theme colors are applied via
    // applyOptions() in the effect below instead of tearing the chart down,
    // so switching Light/Dark doesn't wipe already-loaded data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Simplified Alpha overlay: reuses the RS Line endpoint's ratio field
  // (stock adj-close / benchmark index close) -- a rolling N-session change
  // in that ratio is mathematically the stock's return minus the
  // benchmark's return over that window. NOT risk-adjusted CAPM alpha (no
  // risk-free rate, no beta -- neither exists in this app yet); see
  // alphaMath.ts. The RS Line endpoint caps at 252 sessions, so on longer
  // ranges (3Y) the alpha pane covers only the most recent ~252 sessions.
  // Declared AFTER the chart-creation effect above (not before it) --
  // effects run in declaration order on mount, and this needs
  // chartRef.current to already be set, unlike the compare-overlay effect
  // which only ever fires from a later user action, by which point the
  // mount effect has always already run regardless of declaration order.
  // Series created synchronously (not inside the .then()) so the pane index
  // computed from `paneKey` is always the one it's actually created at --
  // data populates async after. Cleanup unconditionally tears the series
  // down, so any dependency change (including paneKey, when another
  // pane-indicator is added/removed and this one's slot shifts) produces a
  // clean rebuild at the correct pane rather than a stale leftover.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !alphaConfig) {
      setBeta(null);
      return;
    }
    const cfg = alphaConfig;
    const paneIdx = paneIndexFor(instances, settings.volume, "alphaOutperform");
    const series = chart.addSeries(
      BaselineSeries,
      {
        baseValue: { type: "price", price: 0 },
        topLineColor: cfg.positiveColor,
        topFillColor1: `${cfg.positiveColor}47`,
        topFillColor2: `${cfg.positiveColor}0c`,
        bottomLineColor: cfg.negativeColor,
        bottomFillColor1: `${cfg.negativeColor}0c`,
        bottomFillColor2: `${cfg.negativeColor}47`,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
      },
      paneIdx
    );
    const markersApi = createSeriesMarkers(series, []);
    const panes = chart.panes();
    if (panes[paneIdx]) panes[paneIdx].setHeight(70);
    alphaSeriesRef.current = series;
    alphaMarkersRef.current = markersApi;
    setPriceHeight(priceLikePaneHeight(chart));

    let cancelled = false;
    void api
      .rsLine(symbol, Math.min(sessions, 252), cfg.benchmark)
      .then((r) => {
        if (cancelled) return;
        const alpha = computeAlpha(
          r.points.map((p) => ({ date: p.date, ratio: parseFloat(p.ratio) })),
          cfg.period
        );
        setBeta(computeBeta(r.points.map((p) => parseFloat(p.stock_close)), r.points.map((p) => parseFloat(p.index_close))));
        if (alpha.length === 0) return;
        series.setData(alpha.map((a) => ({ time: toTime(a.date), value: a.value })));

        if (cfg.showThresholdLine) {
          const window = alpha.slice(-cfg.thresholdWindow).map((a) => a.value);
          const threshold = window.length ? Math.max(...window) : null;
          if (threshold != null) {
            alphaThresholdLineRef.current = series.createPriceLine({
              price: threshold,
              color: cfg.longPeakColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: `${cfg.thresholdWindow}d high`,
            });
          }
        }

        const values = alpha.map((a) => a.value);
        const shortPeaks = cfg.showShortPeaks ? findPeaks(values, cfg.shortPeakWindow) : [];
        const longPeaks = cfg.showLongPeaks ? findPeaks(values, cfg.longPeakWindow) : [];
        const markers: SeriesMarker<Time>[] = [];
        for (let i = 0; i < alpha.length; i++) {
          if (cfg.showLongPeaks && longPeaks[i]) {
            markers.push({ time: toTime(alpha[i].date), position: "aboveBar", color: cfg.longPeakColor, shape: "circle", text: "H" });
          } else if (cfg.showShortPeaks && shortPeaks[i]) {
            markers.push({ time: toTime(alpha[i].date), position: "aboveBar", color: cfg.shortPeakColor, shape: "circle", text: "" });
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
    symbol,
    sessions,
    paneKey,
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

  // RSI -- Wilder's smoothing, real per-bar computation off the already
  // fetched close series (see rsiMacdMath.ts). Purely synchronous (no
  // network call), so it depends directly on `points` instead of refetching.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !rsiConfig || points.length === 0) return;
    const cfg = rsiConfig;
    const paneIdx = paneIndexFor(instances, settings.volume, "rsi");
    const series = chart.addSeries(LineSeries, { color: cfg.lineColor, lineWidth: 2, priceLineVisible: false }, paneIdx);
    const closes = points.map((p) => parseFloat(p.close));
    const rsiValues = computeRSI(closes, cfg.length);
    series.setData(
      points
        .map((p, i) => ({ time: toTime(p.trading_date), value: rsiValues[i] }))
        .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
    );
    if (cfg.showLevels) {
      rsiUpperLineRef.current = series.createPriceLine({
        price: cfg.overboughtLevel,
        color: cfg.overboughtColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "OB",
      });
      rsiLowerLineRef.current = series.createPriceLine({
        price: cfg.oversoldLevel,
        color: cfg.oversoldColor,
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

  // MACD -- standard 3-EMA construction, same real-computation-off-`points`
  // pattern as RSI above.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !macdConfig || points.length === 0) return;
    const cfg = macdConfig;
    const paneIdx = paneIndexFor(instances, settings.volume, "macd");
    const closes = points.map((p) => parseFloat(p.close));
    const { macd, signal, hist } = computeMACD(closes, cfg.fastLength, cfg.slowLength, cfg.signalLength);

    let histSeries: ISeriesApi<"Histogram"> | null = null;
    if (cfg.showHistogram) {
      histSeries = chart.addSeries(HistogramSeries, { priceLineVisible: false }, paneIdx);
      histSeries.setData(
        points
          .map((p, i) => ({ time: toTime(p.trading_date), value: hist[i], color: (hist[i] ?? 0) >= 0 ? cfg.histUpColor : cfg.histDownColor }))
          .filter((d): d is { time: UTCTimestamp; value: number; color: string } => d.value != null)
      );
    }
    const macdSeries = chart.addSeries(LineSeries, { color: cfg.macdColor, lineWidth: 2, priceLineVisible: false }, paneIdx);
    macdSeries.setData(
      points
        .map((p, i) => ({ time: toTime(p.trading_date), value: macd[i] }))
        .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
    );
    let signalSeries: ISeriesApi<"Line"> | null = null;
    if (cfg.showSignal) {
      signalSeries = chart.addSeries(LineSeries, { color: cfg.signalColor, lineWidth: 1, priceLineVisible: false }, paneIdx);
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

  // Bollinger Bands -- draws directly on the price pane (0), not a sub-pane,
  // so no paneIndexFor/paneKey involvement needed.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !bollingerConfig || points.length === 0) return;
    const cfg = bollingerConfig;
    const closes = points.map((p) => parseFloat(p.close));
    const { upper, mid, lower } = computeBollinger(closes, cfg.length, cfg.stdDevMultiplier);

    const upperSeries = chart.addSeries(LineSeries, { color: cfg.upperColor, lineWidth: 1, priceLineVisible: false }, 0);
    upperSeries.setData(
      points
        .map((p, i) => ({ time: toTime(p.trading_date), value: upper[i] }))
        .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
    );
    const lowerSeries = chart.addSeries(LineSeries, { color: cfg.lowerColor, lineWidth: 1, priceLineVisible: false }, 0);
    lowerSeries.setData(
      points
        .map((p, i) => ({ time: toTime(p.trading_date), value: lower[i] }))
        .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
    );
    let midSeries: ISeriesApi<"Line"> | null = null;
    if (cfg.showMid) {
      midSeries = chart.addSeries(LineSeries, { color: cfg.midColor, lineWidth: 1, priceLineVisible: false }, 0);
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
    const chart = chartRef.current;
    if (!chart) return;
    const raf = requestAnimationFrame(() => setPriceHeight(priceLikePaneHeight(chart)));
    return () => cancelAnimationFrame(raf);
  }, [paneKey, points]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const up = settings.upColor || chartPalette().up;
    const down = settings.downColor || chartPalette().down;
    const border = chartPalette().border;
    const text = chartPalette().text;
    const volUp = settings.volumeUpColor || up;
    const volDown = settings.volumeDownColor || down;

    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: text, panes: { separatorColor: border } },
      grid: { vertLines: { color: border }, horzLines: { color: border } },
      rightPriceScale: {
        borderColor: border,
        mode: toPriceScaleMode(settings.priceScaleMode),
        invertScale: settings.invertScale,
      },
      timeScale: { borderColor: border },
    });
    volumeRef.current?.priceScale().applyOptions({ mode: PriceScaleMode.Normal });
    if (isOhlcRef.current) {
      priceSeriesRef.current?.applyOptions({
        upColor: up,
        downColor: down,
        borderUpColor: settings.borderUpColor || up,
        borderDownColor: settings.borderDownColor || down,
        wickUpColor: settings.wickUpColor || up,
        wickDownColor: settings.wickDownColor || down,
      } as never);
    }

    if (points.length > 0) {
      volumeRef.current?.setData(
        points.map((p, i) => ({
          time: toTime(p.trading_date),
          value: p.volume,
          color: i > 0 && parseFloat(p.close) < parseFloat(points[i - 1].close) ? volDown : volUp,
        }))
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      rightPriceScale: {
        mode: toPriceScaleMode(settings.priceScaleMode),
        invertScale: settings.invertScale,
      },
    });
    volumeRef.current?.priceScale().applyOptions({ mode: PriceScaleMode.Normal });
  }, [settings.priceScaleMode, settings.invertScale]);

  useEffect(() => {
    const chart = chartRef.current;
    const priceSeries = priceSeriesRef.current;
    if (!chart || !priceSeries || points.length === 0) return;

    // "Paint price bars" -- the same Pocket Pivot Volume classification used
    // for the volume histogram below, applied to the candles/bars themselves
    // instead. Candles/Bar chart types only (a Line/Area chart has no
    // individual "bars" to tint). Each category has its own toggle, so a bar
    // whose category toggle is off keeps the default up/down color.
    let paintColors: (string | null)[] | null = null;
    if (ppvConfig?.paintPriceBars && isOhlcRef.current) {
      const closeVolPoints = points.map((p) => ({ close: parseFloat(p.close), volume: p.volume }));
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
        [hve, ppvConfig.colorHve, ppvConfig.paintHve],
        [hvy, ppvConfig.colorHvy, ppvConfig.paintHvy],
        [hvq, ppvConfig.colorHvq, ppvConfig.paintHvq],
      ] as const) {
        if (m && on) hvDateColor.set(m.trading_date, color);
      }
      paintColors = points.map((p, i) => {
        const hvColor = hvDateColor.get(p.trading_date);
        if (hvColor) return hvColor;
        const isUp = i === 0 ? true : parseFloat(p.close) >= parseFloat(points[i - 1].close);
        if (categories[i] === "ppv" && ppvConfig.paintPocketPivot) return ppvConfig.colorPocketPivot;
        if (categories[i] === "power" && ppvConfig.paintPower) return isUp ? ppvConfig.colorPowerUp : ppvConfig.colorPowerDown;
        if (categories[i] === "dry" && ppvConfig.paintDry) return ppvConfig.colorDry;
        return null;
      });
    }

    if (isOhlcRef.current) {
      priceSeries.setData(
        points.map((p, i) => {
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
      priceSeries.setData(points.map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.close) })) as never);
    }

    const up = settings.upColor || chartPalette().up;
    const down = settings.downColor || chartPalette().down;
    const volUp = settings.volumeUpColor || up;
    const volDown = settings.volumeDownColor || down;

    const closes = points.map((p) => parseFloat(p.close));
    for (const { type, length, series } of indicatorSeriesRef.current) {
      const values = computeIndicator(type, length, closes);
      series.setData(
        points
          .map((p, i) => ({ time: toTime(p.trading_date), value: values[i] }))
          .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null)
      );
    }

    if (week52HighRef.current) {
      priceSeries.removePriceLine(week52HighRef.current);
      week52HighRef.current = null;
    }
    if (week52LowRef.current) {
      priceSeries.removePriceLine(week52LowRef.current);
      week52LowRef.current = null;
    }
    if (settings.week52Lines) {
      const bench = chartPalette().bench;
      if (week52.high != null) {
        week52HighRef.current = priceSeries.createPriceLine({
          price: week52.high,
          color: bench,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "52W H",
        });
      }
      if (week52.low != null) {
        week52LowRef.current = priceSeries.createPriceLine({
          price: week52.low,
          color: bench,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "52W L",
        });
      }
    }

    const hvOverrideByDate = new Map<string, string>();
    if (ppvConfig) {
      for (const [m, color] of [
        [hve, ppvConfig.colorHve],
        [hvy, ppvConfig.colorHvy],
        [hvq, ppvConfig.colorHvq],
      ] as const) {
        if (m) hvOverrideByDate.set(m.trading_date, color);
      }
    }

    if (ppvConfig) {
      const closeVolPoints = points.map((p) => ({ close: parseFloat(p.close), volume: p.volume }));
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
      const categoryColor: Record<string, string> = {
        ppv: ppvConfig.colorPocketPivot,
        rgv: ppvConfig.colorHighUp,
        rrv: ppvConfig.colorHighDown,
        dry: ppvConfig.colorDry,
        noise: chartPalette().quietVolume,
      };
      volumeRef.current?.setData(
        points.map((p, i) => {
          const isUp = i === 0 ? true : parseFloat(p.close) >= parseFloat(points[i - 1].close);
          const categoryColorForBar =
            categories[i] === "power" ? (isUp ? ppvConfig.colorPowerUp : ppvConfig.colorPowerDown) : categoryColor[categories[i]];
          return {
            time: toTime(p.trading_date),
            value: p.volume,
            color: hvOverrideByDate.get(p.trading_date) ?? categoryColorForBar,
          };
        })
      );
    } else {
      volumeRef.current?.setData(
        points.map((p, i) => ({
          time: toTime(p.trading_date),
          value: p.volume,
          color: i > 0 && parseFloat(p.close) < parseFloat(points[i - 1].close) ? volDown : volUp,
        }))
      );
    }

    const pal = chartPalette();
    const markers: SeriesMarker<Time>[] = points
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

    const tradingDates = points.map((p) => p.trading_date);
    if (settings.markerEarnings) {
      for (const e of earnings) {
        const bar = nearestBarDate(tradingDates, e.trading_date);
        if (bar) markers.push({ time: toTime(bar), position: "aboveBar", color: pal.markerEarnings, shape: "circle", text: "E" });
      }
    }
    if (settings.markerCorpAction) {
      for (const c of corpActions) {
        const bar = nearestBarDate(tradingDates, c.trading_date);
        if (bar) markers.push({ time: toTime(bar), position: "aboveBar", color: pal.markerCorpAction, shape: "square", text: formatCorpAction(c) });
      }
    }
    if (ppvConfig?.showBullSnort) {
      const snorts = findBullSnorts(
        points.map((p) => ({ close: parseFloat(p.close), high: parseFloat(p.high), low: parseFloat(p.low), volume: p.volume })),
        {
          bullSnortVolMaLength: ppvConfig.bullSnortVolMaLength,
          snortVolumeMultiple: ppvConfig.snortVolumeMultiple,
          closingRangePct: ppvConfig.closingRangePct,
        }
      );
      for (let i = 0; i < points.length; i++) {
        if (snorts[i]) {
          markers.push({
            time: toTime(points[i].trading_date),
            position: "belowBar",
            color: ppvConfig.colorBullSnort,
            shape: "square",
            text: "BS",
          });
        }
      }
    }
    markers.sort((a, b) => (a.time as number) - (b.time as number));
    markersRef.current?.setMarkers(markers);

    if (ppvConfig) {
      setVolStats(
        computeVolumeStats(
          points.map((p) => ({ close: parseFloat(p.close), high: parseFloat(p.high), low: parseFloat(p.low), volume: p.volume })),
          {
            turnoverPeriod: ppvConfig.turnoverPeriod,
            turnoverMethod: ppvConfig.turnoverMethod,
            rvolLookback: ppvConfig.rvolLookback,
            udLookback: ppvConfig.udLookback,
          }
        )
      );
    }

    if (ppvConfig) {
      const byDate = new Map<string, { labels: string[]; color: string }>();
      for (const [label, m, color] of [
        ["HVE", hve, ppvConfig.colorHve],
        ["HVY", hvy, ppvConfig.colorHvy],
        ["HVQ", hvq, ppvConfig.colorHvq],
      ] as const) {
        if (m && tradingDates.includes(m.trading_date)) {
          const cur = byDate.get(m.trading_date);
          byDate.set(m.trading_date, { labels: [...(cur?.labels ?? []), label], color });
        }
      }
      const volMarkers: SeriesMarker<Time>[] = [...byDate.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([d, v]) => ({ time: toTime(d), position: "aboveBar", color: v.color, shape: "circle", text: v.labels.join("/") }));
      volumeMarkersRef.current?.setMarkers(volMarkers);
    } else {
      volumeMarkersRef.current?.setMarkers([]);
    }

    chart.timeScale().fitContent();
    setPriceHeight(priceLikePaneHeight(chart));
  }, [points, week52, earnings, corpActions, hve, hvy, hvq, settings, ppvConfig, mode]);

  return (
    <section className="ui-surface p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-secondary">Price</h2>
        <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex overflow-hidden rounded-md border border-border">
          {RANGES.map((r) => (
            <button
              key={r.sessions}
              type="button"
              onClick={() => setSessions(r.sessions)}
              className={`px-2 py-1 font-data text-xs font-semibold ${sessions === r.sessions ? "is-selected-slab" : ""}`}
              style={sessions === r.sessions ? undefined : { color: "var(--text-secondary)" }}
            >
              {r.label}
            </button>
          ))}
        </div>
        <div className="flex overflow-hidden rounded-md border border-border">
          {(
            [
              ["Candles", IconCandles],
              ["Bar", IconBar],
              ["Area", IconArea],
              ["Line", IconLine],
            ] as const
          ).map(([t, Icon]) => (
            <button
              key={t}
              type="button"
              title={t}
              aria-label={t}
              onClick={() => {
                const next = { ...settings, chartType: t as ChartType };
                setSettings(next);
                saveChartSettings(next);
              }}
              className={`flex items-center justify-center px-2 py-1.5 ${settings.chartType === t ? "is-selected-slab" : ""}`}
              style={settings.chartType === t ? undefined : { color: "var(--text-secondary)" }}
            >
              <Icon />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="rounded-md border border-border px-2.5 py-1 text-[12px] font-semibold text-secondary hover:text-primary"
          onClick={() => {
            setChartModalTab("indicators");
            setChartModal(true);
          }}
        >
          Indicators
        </button>
        <button
          type="button"
          title="Chart settings"
          aria-label="Chart settings"
          onClick={() => {
            setChartModalTab("symbol");
            setChartModal(true);
          }}
          className="flex items-center justify-center rounded-md border border-border px-2 py-1.5 text-secondary hover:text-primary"
        >
          <IconSettings />
        </button>
        </div>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const v = compareInput.trim().toUpperCase();
            setCompareSymbol(v || null);
          }}
        >
          <input
            type="text"
            value={compareInput}
            onChange={(e) => setCompareInput(e.target.value)}
            placeholder="Compare symbol…"
            className="w-28 rounded-md border border-border bg-page px-1.5 py-1 font-data text-xs text-primary placeholder:text-muted"
          />
          {compareSymbol ? (
            <button
              type="button"
              onClick={() => {
                setCompareSymbol(null);
                setCompareInput("");
              }}
              className="rounded-md border border-border px-2 py-1 text-xs font-semibold text-secondary hover:text-primary"
            >
              Clear
            </button>
          ) : (
            <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs font-semibold text-secondary hover:text-primary">
              Compare
            </button>
          )}
        </form>
      </div>

      <div className="relative">
        <div ref={containerRef} className="h-95 w-full" />
        <div
          ref={tooltipRef}
          className="pointer-events-none absolute bottom-1 left-1 z-10 rounded bg-surface/90 px-1.5 py-0.5 font-data text-xs"
          style={{ display: "none" }}
        />
        <IndicatorLegend
          instances={instances}
          onChange={updateInstances}
          onOpenSettings={setModalId}
          maSlots={settings.indicators}
          onToggleMa={(id) => {
            const next = {
              ...settings,
              indicators: settings.indicators.map((ind) => (ind.id === id ? { ...ind, visible: !ind.visible } : ind)),
            };
            setSettings(next);
            saveChartSettings(next);
          }}
          onOpenAllSettings={() => {
            setChartModalTab("indicators");
            setChartModal(true);
          }}
        />
        <DrawToolbar
          mode={drawMode}
          onModeChange={setDrawMode}
          color={drawColor}
          onColorChange={setDrawColor}
          onClear={clearDrawings}
          onExport={exportChart}
          hasDrawings={drawings.length > 0}
        />
        {ppvConfig && (
          <div className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden" style={{ height: priceHeight ?? "100%" }}>
            <VolumeStatsBadges config={ppvConfig} stats={volStats} />
          </div>
        )}
        {epsInst && (
          <div className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden" style={{ height: priceHeight ?? "100%" }}>
            <EpsRevenueTable symbol={symbol} config={epsInst.config} />
          </div>
        )}
      </div>
      {chartModal && (
        <ChartSettingsModal
          settings={settings}
          onSettingsChange={(next) => {
            setSettings(next);
            setSessions(next.defaultSessions);
          }}
          instances={instances}
          onInstancesChange={updateInstances}
          initialTab={chartModalTab}
          onClose={() => setChartModal(false)}
        />
      )}
      {modalId &&
        (() => {
          const inst = instances.find((i) => i.id === modalId);
          if (!inst) return null;
          return (
            <IndicatorSettingsModal
              instance={inst}
              onChange={(next) => updateInstances(instances.map((i) => (i.id === next.id ? next : i)))}
              onClose={() => setModalId(null)}
            />
          );
        })()}

      {loading && points.length === 0 && <p className="mt-2 text-center text-xs text-muted">Loading chart…</p>}
      {!loading && points.length === 0 && (
        <p className="mt-2 text-center text-xs text-muted">No price history for {symbol}.</p>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted">
        {settings.indicators
          .filter((ind) => ind.visible)
          .map((ind) => (
            <span key={ind.id} className="text-secondary">
              <span style={{ color: ind.color }} aria-hidden>—</span> {ind.type}{ind.length}
            </span>
          ))}
        {settings.markerPocketPivot && <span className="text-secondary"><span style={{ color: MARKER_CSS.pocketPivot }} aria-hidden>●</span> PP = Pocket Pivot</span>}
        {settings.markerGapUp && <span className="text-secondary"><span style={{ color: MARKER_CSS.gapUp }} aria-hidden>●</span> GU = Buyable Gap-Up</span>}
        {settings.markerStage2 && <span className="text-secondary"><span style={{ color: "var(--up)" }} aria-hidden>▲</span> S2 = Stage 1→2 breakout</span>}
        {settings.markerEarnings && <span className="text-secondary"><span style={{ color: MARKER_CSS.earnings }} aria-hidden>●</span> E = Earnings</span>}
        {settings.markerCorpAction && <span className="text-secondary"><span style={{ color: MARKER_CSS.corpAction }} aria-hidden>■</span> Split/Bonus/Rights/Div</span>}
        {ppvConfig && (
          <>
            <span className="text-secondary"><span style={{ color: ppvConfig.colorPocketPivot }} aria-hidden>■</span> PPV</span>
            <span className="text-secondary"><span style={{ color: ppvConfig.colorHighUp }} aria-hidden>■</span> Up vol</span>
            <span className="text-secondary"><span style={{ color: ppvConfig.colorHighDown }} aria-hidden>■</span> Down vol</span>
            <span className="text-secondary"><span style={{ color: ppvConfig.colorDry }} aria-hidden>■</span> Dry</span>
            <span className="text-secondary"><span style={{ color: ppvConfig.colorHve }} aria-hidden>●</span> HVE</span>
            <span className="text-secondary"><span style={{ color: ppvConfig.colorHvy }} aria-hidden>●</span> HVY</span>
            <span className="text-secondary"><span style={{ color: ppvConfig.colorHvq }} aria-hidden>●</span> HVQ</span>
            {ppvConfig.showBullSnort && <span className="text-secondary"><span style={{ color: ppvConfig.colorBullSnort }} aria-hidden>■</span> BS = Bull Snort</span>}
          </>
        )}
        {alphaConfig && (
          <span style={{ color: alphaConfig.positiveColor }}>
            ▬ Alpha vs {alphaConfig.benchmark} ({alphaConfig.period}d, simplified — not risk-adjusted)
          </span>
        )}
        {alphaConfig && beta != null && (
          <span className="text-muted" title="Real beta (covariance/variance vs benchmark) — full CAPM alpha still needs a risk-free rate">
            β {beta.toFixed(2)}
          </span>
        )}
        {rsiConfig && <span className="text-secondary"><span style={{ color: rsiConfig.lineColor }} aria-hidden>—</span> RSI {rsiConfig.length}</span>}
        {macdConfig && <span className="text-secondary"><span style={{ color: macdConfig.macdColor }} aria-hidden>—</span> MACD {macdConfig.fastLength} {macdConfig.slowLength} {macdConfig.signalLength}</span>}
        {bollingerConfig && <span className="text-secondary"><span style={{ color: bollingerConfig.upperColor }} aria-hidden>—</span> BB {bollingerConfig.length} {bollingerConfig.stdDevMultiplier}</span>}
        {compareSymbol && (
          <span style={{ color: "var(--series-focus)" }}>— {compareSymbol} (% compare)</span>
        )}
        <button
          type="button"
          onClick={() => {
            setChartModalTab("symbol");
            setChartModal(true);
          }}
          className="text-secondary hover:text-primary"
        >
          Chart settings
        </button>
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto text-muted hover:text-primary"
        >
          Charts by TradingView
        </a>
      </div>
    </section>
  );
}
