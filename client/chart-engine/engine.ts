/** ChartEngine: one chart bound to a DataFeed (and optionally a ContextFeed).
 * Framework-free; the React components in react/ and workspace/ are thin shells. */

import type { ChartEvent, ContextFeed, DataFeed, EventCategory } from "./connectors";
import { createLightweightCore } from "./core/lightweight";
import type { Marker, PointerInfo, RenderCore, RenderCoreFactory, SeriesHandle } from "./core/renderCore";
import { DrawingLayer, type AxisMapper } from "./drawings/layer";
import type { Drawing, DrawingStyle } from "./drawings/types";
import { floorIndex, heikinAshi } from "./util/bars";
import { autoBox, lineBreak, rangeBars, renko } from "./util/bricks";
import { paintFootprint } from "./util/footprint";
import { isIntraday, planInterval, resample, sourceCountBack, STANDARD_INTERVALS, type Plan } from "./util/interval";
import { InsightRenderer } from "./insight/render";
import type { InsightFeed, LayerData, LegendLayer } from "./insight/types";
import { defaultParams, getIndicator, type Params } from "./indicators/registry";
import "./indicators/builtin";
import { DEFAULT_STYLE, type Bar, type ChartStyle, type ChartType, type EngineTheme, type Interval, type ScaleMode, type ValuePoint } from "./types";
import { withAlpha } from "./util/color";

export type EngineStatus = "idle" | "loading" | "ready" | "error";

export interface IndicatorInstance {
  uid: string;
  id: string;
  params: Params;
  visible: boolean;
}

export interface LegendIndicator {
  uid: string;
  label: string;
  visible: boolean;
  values: { color: string; value: number | null }[];
}

export interface CompareSeries {
  symbol: string;
  color: string;
}

export interface ReplayState {
  active: boolean;
  /** Choosing the start bar by clicking the chart. */
  selecting: boolean;
  index: number;
  total: number;
  /** Form each candle in steps (open → first extreme → second extreme → close). */
  forming?: boolean;
  /** Step within the forming candle, 0–3 (only while `forming`). */
  sub?: number;
}

/** A bar part-way through forming: bullish bars go open → low → high → close,
 * bearish bars open → high → low → close (a path through its own prices: simulated). */
export function partialBar(b: Bar, step: number): Bar {
  const up = b.close >= b.open;
  const v = b.volume == null ? undefined : (b.volume * (step + 1)) / 4;
  if (step <= 0) return { time: b.time, open: b.open, high: b.open, low: b.open, close: b.open, volume: v };
  if (step === 1) return up ? { time: b.time, open: b.open, high: b.open, low: b.low, close: b.low, volume: v } : { time: b.time, open: b.open, high: b.high, low: b.open, close: b.high, volume: v };
  if (step === 2) return up ? { time: b.time, open: b.open, high: b.high, low: b.low, close: b.high, volume: v } : { time: b.time, open: b.open, high: b.high, low: b.low, close: b.low, volume: v };
  return b;
}

export interface EngineState {
  /** Indicator uid -> why it could not be drawn (shown in the legend). */
  indicatorErrors: Record<string, string>;
  symbol: string | null;
  interval: Interval;
  status: EngineStatus;
  error: string | null;
  chartType: ChartType;
  scaleMode: ScaleMode;
  style: ChartStyle;
  showVolume: boolean;
  showEvents: boolean;
  /** Event categories drawn as badges (all categories still show on hover). */
  eventCategories: EventCategory[];
  /** The bar under the crosshair, or the latest bar when the crosshair is away. */
  focusBar: Bar | null;
  /** The bar before focusBar, for change from previous close. */
  prevBar: Bar | null;
  /** Context events on the bar under the crosshair (empty when the pointer is away). */
  focusEvents: ChartEvent[];
  indicators: LegendIndicator[];
  compare: CompareSeries[];
  replay: ReplayState;
  /** Selected drawing, for the style bar. */
  selectedDrawing: Drawing | null;
  /** Every drawing on this symbol (object tree). */
  drawings: Drawing[];
  activeTool: string | null;
  live: boolean;
  /** Insight layers switched on (ids), their data for this symbol, and legend rows. */
  layerIds: string[];
  insight: LayerData[];
  layers: LegendLayer[];
  /** Why layers aren't drawn (intraday chart, loading), or null. */
  insightNote: string | null;
}

export interface ChartEngineOptions {
  dataFeed: DataFeed;
  contextFeed?: ContextFeed;
  /** Host data drawn as layers (techno-funda, connect the dots). Optional. */
  insightFeed?: InsightFeed;
  theme: EngineTheme;
  interval?: Interval;
  chartType?: ChartType;
  scaleMode?: ScaleMode;
  style?: ChartStyle;
  /** How many bars to load per symbol. */
  countBack?: number;
  /** How many of the loaded bars are visible at first (0 = all). */
  visibleBars?: number;
  renderCore?: RenderCoreFactory;
  /** Drawings changed by the user (persist them). */
  onDrawingsChange?: (symbol: string, drawings: Drawing[]) => void;
  /** Crosshair moved to a bar time (link other charts). */
  onCrosshair?: (time: number | null) => void;
  /** An alert line (one with an id) was dragged to a new price. */
  onAlertLineMove?: (id: string, price: number) => void;
}

export interface AlertLine {
  price: number;
  color: string;
  title: string;
  /** Lines with an id can be dragged; the host hears onAlertLineMove. */
  id?: string;
}

const VOLUME_ALPHA = 0.45;
export const EVENT_CATEGORIES: EventCategory[] = ["catalyst", "results", "signal", "insider", "deal", "corporate", "news", "price", "other"];
export const DEFAULT_BADGES: EventCategory[] = ["catalyst", "results", "signal", "insider", "deal"];
const COMPARE_COLORS = ["#f59e0b", "#0ea5e9", "#a855f7", "#14b8a6", "#ef4444"];

const EVENT_COLORS: Record<string, string> = {
  catalyst: "#7c3aed",
  results: "#2563eb",
  news: "#64748b",
  insider: "#d97706",
  deal: "#0d9488",
  corporate: "#6b7280",
  price: "#6b7280",
  signal: "#0891b2",
  other: "#6b7280",
};

let uidSeq = 0;
const newUid = () => `i${Date.now().toString(36)}${(uidSeq++).toString(36)}`;

export class ChartEngine {
  private readonly core: RenderCore;
  private readonly feed: DataFeed;
  private readonly context?: ContextFeed;
  private readonly countBack: number;
  private visibleBars: number;
  private readonly opts: ChartEngineOptions;
  private theme: EngineTheme;

  private price!: SeriesHandle<Bar> | SeriesHandle<ValuePoint>;
  private volume: SeriesHandle<ValuePoint>;
  private plan: Plan | null = null;
  private rawBars: Bar[] = []; // as delivered by the feed
  private allBars: Bar[] = []; // in the chart's interval
  private bars: Bar[] = []; // on screen (shorter while replaying)
  private indexByTime = new Map<number, number>();
  private events: ChartEvent[] = [];
  private eventsByBar = new Map<number, ChartEvent[]>();

  private instances: IndicatorInstance[] = [];
  private indicatorSeries = new Map<string, Map<string, SeriesHandle<ValuePoint>>>();
  private indicatorValues = new Map<string, Map<string, Map<number, number>>>();
  private indicatorLines = new Map<string, { key: string; color: string }[]>();
  private indicatorMarkers: Marker[] = [];
  private alertLines: AlertLine[] = [];
  private alertDrag: { index: number; price: number } | null = null;
  private readonly offAlertDrag: () => void;
  private compareSeries = new Map<string, { color: string; handle: SeriesHandle<ValuePoint>; bars: Bar[] }>();

  private readonly drawingsLayer: DrawingLayer;
  private readonly insight: InsightRenderer;
  private insightKey = "";
  private insightSeq = 0;
  private loadedInsightFor: string | null = null;
  private unsubscribeLive: (() => void) | null = null;
  private readonly offCrosshair: () => void;
  private readonly offReconnect: () => void;
  private readonly offClick: () => void;
  private loadSeq = 0;
  private listeners = new Set<(s: EngineState) => void>();
  private state: EngineState;
  private focusTime: number | null = null;

  constructor(container: HTMLElement, options: ChartEngineOptions) {
    this.opts = options;
    this.feed = options.dataFeed;
    this.context = options.contextFeed;
    this.theme = options.theme;
    this.countBack = options.countBack ?? 1000;
    this.visibleBars = options.visibleBars ?? 180;
    this.core = (options.renderCore ?? createLightweightCore)(container, this.theme);
    if (options.style) this.core.setStyle(options.style);
    this.state = {
      indicatorErrors: {},
      symbol: null,
      interval: options.interval ?? this.feed.supportedIntervals[0] ?? "1D",
      status: "idle",
      error: null,
      chartType: options.chartType ?? "candle",
      scaleMode: options.scaleMode ?? "linear",
      style: options.style ?? DEFAULT_STYLE,
      showVolume: true,
      showEvents: true,
      eventCategories: [...DEFAULT_BADGES],
      focusBar: null,
      prevBar: null,
      focusEvents: [],
      indicators: [],
      compare: [],
      replay: { active: false, selecting: false, index: 0, total: 0 },
      selectedDrawing: null,
      drawings: [],
      activeTool: null,
      live: false,
      layerIds: [],
      insight: [],
      layers: [],
      insightNote: null,
    };
    this.insight = new InsightRenderer(this.core);
    this.createPriceSeries();
    this.volume = this.core.addSeries("histogram", { overlay: true, margins: { top: 0.8, bottom: 0 } });
    this.core.setScaleMode(this.state.scaleMode);

    // Before the drawing layer: a grab on an alert line wins over drawing selection.
    this.offAlertDrag = this.listenAlertDrag(container);

    const axis: AxisMapper = {
      barsBetween: (from, to) => {
        const a = Math.max(0, floorIndex(this.bars, Math.min(from, to) - 1) + 1);
        const b = floorIndex(this.bars, Math.max(from, to));
        return b >= a ? this.bars.slice(a, b + 1) : [];
      },
      timeToLogical: (t) => this.timeToLogical(t),
      logicalToTime: (l) => this.logicalToTime(l),
      barAtLogical: (l) => this.bars[Math.round(l)] ?? null,
    };
    this.drawingsLayer = new DrawingLayer(container, this.core, () => this.price as SeriesHandle<Bar>, axis, this.theme, {
      onChange: (list) => {
        this.patch({ drawings: list });
        if (this.state.symbol) this.opts.onDrawingsChange?.(this.state.symbol, list);
      },
      onSelect: (d) => this.patch({ selectedDrawing: d }),
      onToolDone: () => this.patch({ activeTool: null }),
    });

    this.offReconnect = this.feed.onReconnect?.(() => void this.refillAfterReconnect()) ?? (() => undefined);
    if (this.state.chartType === "footprint") this.drawingsLayer.setUnderlay((dc) => paintFootprint(dc, this.bars));
    this.offCrosshair = this.core.onCrosshairMove((p) => this.onPointer(p));
    this.offClick = this.core.onClick((p) => this.onChartClick(p));
  }

  // ---- state ------------------------------------------------------------

  getState(): EngineState {
    return this.state;
  }

  subscribe(listener: (s: EngineState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---- symbol and interval ----------------------------------------------

  async setSymbol(symbol: string, interval: Interval = this.state.interval): Promise<void> {
    const plan = planInterval(interval, this.feed.supportedIntervals);
    if (!plan) {
      this.patch({ symbol, interval, status: "error", error: `${interval} is not offered by this data feed` });
      return;
    }
    const seq = ++this.loadSeq;
    this.stopLive();
    const symbolChanged = symbol !== this.state.symbol;
    this.patch({ symbol, interval, status: "loading", error: null, replay: { active: false, selecting: false, index: 0, total: 0 } });
    try {
      const raw = await this.feed.getBars(symbol, plan.source, { countBack: sourceCountBack(plan, interval, this.countBack) });
      if (seq !== this.loadSeq) return; // a newer request won
      this.plan = plan;
      this.rawBars = raw;
      this.allBars = this.priceOnly(resample(raw, plan, this.feed.sessionStart ?? 0));
      this.showBars(this.allBars);
      this.applyVisible();
      this.patch({ status: "ready" });
      if (this.pendingDays != null) this.applyDays();
      if (symbolChanged) this.setDrawings([]);
      void this.loadEvents(symbol, seq);
      if (symbolChanged) void this.loadInsight();
      void this.reloadCompare(seq);
      this.startLive();
      this.patch({ live: this.feed.isLive?.() ?? false });
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.rawBars = [];
      this.allBars = [];
      this.showBars([]);
      this.patch({ status: "error", error: e instanceof Error ? e.message : String(e), focusBar: null, prevBar: null });
    }
  }

  setInterval(interval: Interval): Promise<void> {
    if (!this.state.symbol) {
      this.patch({ interval });
      return Promise.resolve();
    }
    return this.setSymbol(this.state.symbol, interval);
  }

  /** Can this feed serve `interval` (directly or by rolling up)? */
  supportsInterval(interval: Interval): boolean {
    return planInterval(interval, this.feed.supportedIntervals) != null;
  }

  availableIntervals(): Interval[] {
    return STANDARD_INTERVALS.filter((i) => this.supportsInterval(i));
  }

  /** After a dropped connection: fetch the bars again (ticks were missed) and keep the view. */
  private async refillAfterReconnect() {
    const symbol = this.state.symbol;
    const plan = this.plan;
    if (!symbol || !plan || this.state.replay.active || this.state.status !== "ready") return;
    const seq = this.loadSeq;
    try {
      const raw = await this.feed.getBars(symbol, plan.source, { countBack: sourceCountBack(plan, this.state.interval, this.countBack) });
      if (seq !== this.loadSeq || symbol !== this.state.symbol || !raw.length) return;
      this.rawBars = raw;
      this.allBars = this.priceOnly(resample(raw, plan, this.feed.sessionStart ?? 0));
      this.showBars(this.allBars, true);
    } catch {
      /* the next tick still updates the last bar */
    }
  }

  private startLive() {
    const symbol = this.state.symbol;
    const plan = this.plan;
    if (!symbol || !plan || !this.feed.subscribeBars) return;
    this.unsubscribeLive = this.feed.subscribeBars(symbol, plan.source, (bar) => this.onLiveBar(bar));
  }

  /** Bars per screen scaled to the interval (weekly and monthly show fewer). */
  private applyVisible() {
    if (this.visibleBars <= 0) return this.core.fitContent();
    const r = this.plan?.resample;
    const div = r?.kind === "week" ? 5 : r?.kind === "month" ? 21 : 1;
    this.core.showLatest(Math.max(10, Math.round(this.visibleBars / div)));
  }

  // ---- appearance -------------------------------------------------------

  /** Box size of the Renko / range chart on screen (auto = ATR 14), or null. */
  brickSize: number | null = null;

  /** Renko and range charts replace time bars with price-only bricks. */
  private priceOnly(bars: Bar[]): Bar[] {
    const t = this.state.chartType;
    if (t === "linebreak") {
      this.brickSize = null;
      return lineBreak(bars, 3);
    }
    if (t !== "renko" && t !== "range") {
      this.brickSize = null;
      return bars;
    }
    const box = autoBox(bars);
    this.brickSize = box;
    return t === "renko" ? renko(bars, box) : rangeBars(bars, box);
  }

  setChartType(type: ChartType): void {
    if (type === this.state.chartType) return;
    const bricks = (x: ChartType) => x === "renko" || x === "range" || x === "linebreak";
    const rebuild = bricks(type) || bricks(this.state.chartType);
    this.price.remove();
    this.patch({ chartType: type });
    if (rebuild && this.plan) {
      this.createPriceSeries();
      this.allBars = this.priceOnly(resample(this.rawBars, this.plan, this.feed.sessionStart ?? 0));
      this.showBars(this.allBars);
      this.applyVisible();
      this.price.setPriceLines(this.alertLines);
      return;
    }
    this.createPriceSeries();
    this.paintPrice();
    this.paintMarkers();
    this.price.setPriceLines(this.alertLines);
  }

  /** Dashed lines for price alerts on this symbol. Lines with an id can be dragged. */
  setAlertLines(lines: AlertLine[]): void {
    if (this.alertDrag) return; // the host echo of a drag in progress
    this.alertLines = lines;
    this.price.setPriceLines(lines);
  }

  private listenAlertDrag(container: HTMLElement): () => void {
    const ac = new AbortController();
    const opts = { capture: true, signal: ac.signal };
    const local = (e: PointerEvent) => {
      const r = container.getBoundingClientRect();
      const plot = this.core.pricePlotRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      return { y, inside: x >= 0 && x <= plot.width + 60 && y >= 0 && y <= plot.height };
    };
    const near = (y: number) => {
      let best = -1;
      let dist = 6;
      this.alertLines.forEach((l, i) => {
        if (!l.id) return;
        const ly = (this.price as SeriesHandle<Bar>).priceToY(l.price);
        if (ly != null && Math.abs(ly - y) < dist) {
          dist = Math.abs(ly - y);
          best = i;
        }
      });
      return best;
    };
    container.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 0 || this.state.activeTool) return;
        const p = local(e);
        const i = p.inside ? near(p.y) : -1;
        if (i < 0) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        this.alertDrag = { index: i, price: this.alertLines[i].price };
        this.core.setInteractive(false);
      },
      opts
    );
    container.addEventListener(
      "pointermove",
      (e) => {
        const p = local(e);
        if (this.alertDrag) {
          const price = (this.price as SeriesHandle<Bar>).yToPrice(p.y);
          if (price != null && price > 0) {
            const step = price >= 1000 ? 0.5 : price >= 100 ? 0.1 : 0.05;
            this.alertDrag.price = Math.round(price / step) * step;
            this.price.setPriceLines(this.alertLines.map((l, i) => (i === this.alertDrag!.index ? { ...l, price: this.alertDrag!.price, title: `${l.title} → ${this.alertDrag!.price.toFixed(2)}` } : l)));
          }
          container.style.cursor = "ns-resize";
          return;
        }
        if (!this.state.activeTool && p.inside && near(p.y) >= 0) requestAnimationFrame(() => (container.style.cursor = "ns-resize"));
      },
      opts
    );
    window.addEventListener(
      "pointerup",
      () => {
        const d = this.alertDrag;
        if (!d) return;
        this.alertDrag = null;
        this.core.setInteractive(true);
        container.style.cursor = "";
        const line = this.alertLines[d.index];
        this.alertLines = this.alertLines.map((l, i) => (i === d.index ? { ...l, price: d.price } : l));
        this.price.setPriceLines(this.alertLines);
        if (line?.id && d.price !== line.price) this.opts.onAlertLineMove?.(line.id, Number(d.price.toFixed(2)));
      },
      opts
    );
    return () => ac.abort();
  }

  setStyle(style: ChartStyle): void {
    this.core.setStyle(style);
    this.patch({ style });
  }

  /** PNG of the chart with drawings on top, as a data URL. */
  snapshot(): string | null {
    const base = this.core.snapshot();
    if (!base) return null;
    const out = document.createElement("canvas");
    out.width = base.width;
    out.height = base.height;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(base, 0, 0);
    const overlay = this.drawingsLayer.canvasElement();
    ctx.drawImage(overlay, 0, 0, base.width, base.height);
    return out.toDataURL("image/png");
  }

  setScaleMode(mode: ScaleMode): void {
    this.core.setScaleMode(mode);
    this.patch({ scaleMode: mode });
  }

  setShowVolume(on: boolean): void {
    this.volume.setVisible(on);
    this.patch({ showVolume: on });
  }

  setShowEvents(on: boolean): void {
    this.patch({ showEvents: on });
    this.paintMarkers();
  }

  setEventCategories(categories: EventCategory[]): void {
    this.patch({ eventCategories: categories });
    this.paintMarkers();
  }

  setTheme(theme: EngineTheme): void {
    this.theme = theme;
    this.core.setTheme(theme);
    this.drawingsLayer.setTheme(theme);
    this.volume.setData(this.volumePoints());
    this.renderIndicators(true);
    this.paintMarkers();
  }

  fit(): void {
    this.core.fitContent();
  }

  autoScale(): void {
    this.core.autoScale();
  }

  /** Show the last `days` calendar days (or year-to-date / all) once `interval` is loaded. */
  showDays(days: number | "ytd" | "all", interval: Interval): void {
    this.pendingDays = days;
    if (interval === this.state.interval && this.state.status === "ready") this.applyDays();
  }

  private pendingDays: number | "ytd" | "all" | null = null;

  private applyDays() {
    const days = this.pendingDays;
    this.pendingDays = null;
    if (days == null || !this.bars.length) return;
    if (days === "all") return this.core.fitContent();
    const last = this.bars[this.bars.length - 1].time;
    const dayStart = last - (last % 86400);
    const from = days === "ytd" ? Date.UTC(new Date(last * 1000).getUTCFullYear(), 0, 1) / 1000 : dayStart - (days - 1) * 86400;
    this.showSince(from);
  }

  /** Hide or show every drawing on this symbol. */
  setAllDrawingsHidden(hidden: boolean): void {
    for (const d of this.drawingsLayer.getDrawings()) if (Boolean(d.hidden) !== hidden) this.drawingsLayer.updateDrawing(d.id, { hidden });
  }

  showLatest(bars: number): void {
    this.core.showLatest(bars);
  }

  /** How many bars to show after each load; applied now too. 0 = all. */
  setVisibleBars(bars: number): void {
    this.visibleBars = bars;
    if (this.bars.length) this.applyVisible();
  }

  // ---- indicators -------------------------------------------------------

  addIndicator(id: string, params?: Params): string | null {
    const def = getIndicator(id);
    if (!def) return null;
    const uid = newUid();
    this.instances = [...this.instances, { uid, id, params: { ...defaultParams(def), ...params }, visible: true }];
    this.renderIndicators(true);
    return uid;
  }

  updateIndicator(uid: string, patch: Partial<Pick<IndicatorInstance, "params" | "visible">>): void {
    this.instances = this.instances.map((i) => (i.uid === uid ? { ...i, ...patch, params: { ...i.params, ...patch.params } } : i));
    this.renderIndicators(true);
  }

  removeIndicator(uid: string): void {
    this.instances = this.instances.filter((i) => i.uid !== uid);
    this.renderIndicators(true);
  }

  getIndicators(): IndicatorInstance[] {
    return this.instances;
  }

  /** Recompute every indicator (after a script was edited). */
  refreshIndicators(): void {
    this.renderIndicators(true);
  }

  /** Bars on screen (the strategy tester runs on these). */
  getBars(): Bar[] {
    return this.bars;
  }

  setIndicators(list: IndicatorInstance[]): void {
    this.instances = list.filter((i) => getIndicator(i.id));
    this.renderIndicators(true);
  }

  // ---- insight layers ---------------------------------------------------

  /** Switch insight layers on (ids from the InsightFeed). */
  setLayers(ids: string[]): void {
    const same = ids.length === this.state.layerIds.length && ids.every((id, i) => id === this.state.layerIds[i]);
    if (same) return;
    this.patch({ layerIds: [...ids] });
    void this.loadInsight();
  }

  hasInsight(): boolean {
    return Boolean(this.opts.insightFeed);
  }

  private async loadInsight() {
    const feed = this.opts.insightFeed;
    const symbol = this.state.symbol;
    const ids = this.state.layerIds;
    const seq = ++this.insightSeq;
    if (!feed || !symbol || !ids.length) {
      this.patch({ insight: [], insightNote: null });
      this.renderIndicators(true);
      return;
    }
    const stale = this.state.insight.length && this.state.insight[0] && this.loadedInsightFor !== symbol;
    this.patch({ insightNote: "Loading layers…", ...(stale ? { insight: [] } : {}) });
    if (stale) this.renderIndicators(true);
    try {
      const data = await feed.getLayers(symbol, ids);
      if (seq !== this.insightSeq || symbol !== this.state.symbol) return;
      const order = new Map(ids.map((id, i) => [id, i]));
      this.loadedInsightFor = symbol;
      this.patch({ insight: data.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)), insightNote: null });
    } catch (e) {
      if (seq !== this.insightSeq) return;
      this.patch({ insight: [], insightNote: `Layers unavailable: ${e instanceof Error ? e.message : String(e)}` });
    }
    this.renderIndicators(true);
  }

  // ---- compare ----------------------------------------------------------

  async addCompare(symbol: string): Promise<void> {
    const sym = symbol.trim().toUpperCase();
    if (!sym || sym === this.state.symbol || this.compareSeries.has(sym)) return;
    const color = COMPARE_COLORS[this.compareSeries.size % COMPARE_COLORS.length];
    const handle = this.core.addSeries("line", { color, lineWidth: 2, lastValue: true, title: sym });
    this.compareSeries.set(sym, { color, handle, bars: [] });
    if (this.state.scaleMode === "linear" || this.state.scaleMode === "log") this.setScaleMode("percent");
    this.patch({ compare: this.compareList() });
    await this.loadCompare(sym, this.loadSeq);
  }

  removeCompare(symbol: string): void {
    const c = this.compareSeries.get(symbol);
    if (!c) return;
    c.handle.remove();
    this.compareSeries.delete(symbol);
    this.patch({ compare: this.compareList() });
  }

  private compareList(): CompareSeries[] {
    return [...this.compareSeries.entries()].map(([symbol, c]) => ({ symbol, color: c.color }));
  }

  private async reloadCompare(seq: number) {
    await Promise.all([...this.compareSeries.keys()].map((s) => this.loadCompare(s, seq)));
  }

  private async loadCompare(symbol: string, seq: number) {
    const plan = this.plan;
    const c = this.compareSeries.get(symbol);
    if (!plan || !c) return;
    try {
      const raw = await this.feed.getBars(symbol, plan.source, { countBack: sourceCountBack(plan, this.state.interval, this.countBack) });
      if (seq !== this.loadSeq || !this.compareSeries.has(symbol)) return;
      c.bars = resample(raw, plan, this.feed.sessionStart ?? 0);
      this.paintCompare(symbol);
    } catch {
      this.removeCompare(symbol);
    }
  }

  private paintCompare(symbol: string) {
    const c = this.compareSeries.get(symbol);
    if (!c) return;
    const last = this.bars[this.bars.length - 1]?.time ?? Infinity;
    c.handle.setData(c.bars.filter((b) => b.time <= last).map((b) => ({ time: b.time, value: b.close })));
  }

  // ---- drawings ---------------------------------------------------------

  setTool(tool: string | null): void {
    this.drawingsLayer.setTool(tool);
    this.patch({ activeTool: this.drawingsLayer.getTool() });
  }

  setDrawingStyle(style: Partial<DrawingStyle>): void {
    this.drawingsLayer.setStyle(style);
  }

  setMagnet(on: boolean): void {
    this.drawingsLayer.setMagnet(on);
  }

  setDrawings(list: Drawing[]): void {
    this.drawingsLayer.setDrawings(list);
    this.patch({ drawings: this.drawingsLayer.getDrawings() });
  }

  getDrawings(): Drawing[] {
    return this.drawingsLayer.getDrawings();
  }

  updateSelectedDrawing(patch: Partial<DrawingStyle> & { locked?: boolean }): void {
    this.drawingsLayer.updateSelected(patch);
    this.emitDrawings();
  }

  updateDrawing(id: string, patch: Partial<Pick<Drawing, "hidden" | "locked">> & { style?: Partial<DrawingStyle> }): void {
    this.drawingsLayer.updateDrawing(id, patch);
  }

  removeDrawing(id: string): void {
    this.drawingsLayer.removeDrawing(id);
  }

  selectDrawing(id: string | null): void {
    this.drawingsLayer.selectDrawing(id);
  }

  undo(): void {
    this.drawingsLayer.undo();
  }

  redo(): void {
    this.drawingsLayer.redo();
  }

  /** Price at a y pixel in the price pane (right-click "alert at this price"). */
  priceAtY(y: number): number | null {
    return (this.price as SeriesHandle<Bar>).yToPrice(y);
  }

  /** Add a horizontal line at a price (right-click menu, Alt+H). */
  addHorizontalLine(price: number): void {
    const t = this.bars[this.bars.length - 1]?.time ?? 0;
    this.drawingsLayer.addDrawing({ tool: "hline", points: [{ time: t, price }] });
  }

  /** Scroll so `time` is in view (go to date). */
  goToTime(time: number): void {
    const i = floorIndex(this.bars, time);
    if (i < 0) return;
    this.core.showRange(Math.max(0, i - 60), i + 60);
  }

  /** Show bars from `from` (UTC seconds) to the latest (date-range buttons). */
  showSince(from: number): void {
    const i = Math.max(0, floorIndex(this.bars, from));
    this.core.showRange(i, this.bars.length - 1 + 6);
  }

  deleteSelectedDrawing(): void {
    this.drawingsLayer.deleteSelected();
  }

  clearDrawings(): void {
    this.drawingsLayer.clear();
  }

  private emitDrawings() {
    if (this.state.symbol) this.opts.onDrawingsChange?.(this.state.symbol, this.drawingsLayer.getDrawings());
  }

  // ---- replay -----------------------------------------------------------

  /** Next click on the chart picks the replay start bar. */
  armReplay(): void {
    if (!this.allBars.length) return;
    this.patch({ replay: { ...this.state.replay, selecting: true } });
  }

  startReplay(index = Math.max(1, this.allBars.length - 60)): void {
    if (!this.allBars.length) return;
    const i = Math.max(1, Math.min(this.allBars.length, index));
    this.stopLive();
    this.patch({ replay: { active: true, selecting: false, index: i, total: this.allBars.length, forming: this.state.replay.forming, sub: 0 } });
    this.showBars(this.allBars.slice(0, i));
  }

  /** Turn candle forming on/off during replay. */
  setReplayForming(on: boolean): void {
    const r = this.state.replay;
    this.patch({ replay: { ...r, forming: on, sub: 0 } });
    if (r.active) this.showBars(this.allBars.slice(0, r.index), true);
  }

  /** Move the replay by `n` bars (or one forming step). Returns false at the end. */
  stepReplay(n = 1): boolean {
    const r = this.state.replay;
    if (!r.active) return false;
    if (r.forming && n === 1) {
      if (r.index >= this.allBars.length) return false;
      const sub = (r.sub ?? 0) + 1;
      if (sub < 4) {
        // The next bar is forming: show it partly built.
        this.patch({ replay: { ...r, sub } });
        this.showBars([...this.allBars.slice(0, r.index), partialBar(this.allBars[r.index], sub - 1)], true);
        return true;
      }
      const i = r.index + 1;
      this.patch({ replay: { ...r, index: i, sub: 0 } });
      this.showBars(this.allBars.slice(0, i), true);
      return i < this.allBars.length;
    }
    const i = Math.max(1, Math.min(this.allBars.length, r.index + n));
    if (i === r.index) return false;
    this.patch({ replay: { ...r, index: i, sub: 0 } });
    this.showBars(this.allBars.slice(0, i), true);
    return i < this.allBars.length;
  }

  stopReplay(): void {
    if (!this.state.replay.active && !this.state.replay.selecting) return;
    this.patch({ replay: { active: false, selecting: false, index: 0, total: 0, forming: this.state.replay.forming } });
    this.showBars(this.allBars);
    this.startLive();
  }

  private onChartClick(p: PointerInfo) {
    if (!this.state.replay.selecting || p.logical == null) return;
    this.startReplay(Math.round(p.logical) + 1);
  }

  // ---- linked crosshair -------------------------------------------------

  /** Show the crosshair at a bar time driven by another chart. */
  setCrosshairTime(time: number | null): void {
    if (time == null) {
      this.core.setCrosshair(null, null);
      return;
    }
    const i = floorIndex(this.bars, time);
    const bar = i >= 0 ? this.bars[i] : null;
    this.core.setCrosshair(bar ? bar.time : null, bar ? bar.close : null);
    this.focus(bar ? bar.time : null, false);
  }

  destroy(): void {
    if (this.liveFrame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.liveFrame);
    this.loadSeq++;
    this.insightSeq++; // late insight / event loads must not touch a removed chart
    this.stopLive();
    this.offCrosshair();
    this.offClick();
    this.offAlertDrag();
    this.offReconnect();
    this.drawingsLayer.destroy();
    this.listeners.clear();
    this.core.destroy();
  }

  // ---- internals: data --------------------------------------------------

  private showBars(bars: Bar[], keepView = false) {
    this.bars = bars;
    this.indexByTime = new Map(bars.map((b, i) => [b.time, i]));
    this.paintPrice();
    this.volume.setData(this.volumePoints());
    this.renderIndicators(false);
    for (const sym of this.compareSeries.keys()) this.paintCompare(sym);
    this.mapEvents();
    this.paintMarkers();
    if (!keepView && this.state.replay.active) this.core.showLatest(this.visibleBars);
    this.focus(null, false);
    this.drawingsLayer.requestRender();
  }

  private createPriceSeries() {
    const t = this.state.chartType;
    const candles = t === "candle" || t === "hollow" || t === "heikin" || t === "renko" || t === "range" || t === "linebreak" || t === "footprint";
    // Footprint: thin candles with sell × buy cells painted over them.
    this.drawingsLayer?.setUnderlay(t === "footprint" ? (dc) => paintFootprint(dc, this.bars) : null);
    const margins = { top: 0.08, bottom: 0.22 };
    if (candles || t === "bar") this.price = this.core.addSeries(candles ? "candle" : "bar", { margins });
    else if (t === "columns") this.price = this.core.addSeries("histogram", { margins, lastValue: true, color: this.theme.accent ?? this.theme.up });
    else if (t === "stepline") this.price = this.core.addSeries("line", { margins, lineWidth: 2, step: true });
    else this.price = this.core.addSeries(t, { margins, lineWidth: 2 });
    this.core.setHollow(t === "hollow");
  }

  private paintPrice() {
    const t = this.state.chartType;
    if (t === "heikin") (this.price as SeriesHandle<Bar>).setData(heikinAshi(this.bars));
    else if (t === "candle" || t === "hollow" || t === "bar" || t === "renko" || t === "range" || t === "linebreak" || t === "footprint") (this.price as SeriesHandle<Bar>).setData(this.bars);
    else if (t === "columns")
      (this.price as SeriesHandle<ValuePoint>).setData(this.bars.map((b, i) => ({ time: b.time, value: b.close, color: withAlpha(b.close >= (this.bars[i - 1]?.close ?? b.open) ? this.theme.up : this.theme.down, 0.8) })));
    else (this.price as SeriesHandle<ValuePoint>).setData(this.bars.map((b) => ({ time: b.time, value: b.close })));
  }

  private onLiveBar(srcBar: Bar) {
    if (this.state.replay.active) return;
    const lastRaw = this.rawBars[this.rawBars.length - 1];
    if (lastRaw && srcBar.time < lastRaw.time) return; // stale tick
    if (lastRaw && srcBar.time === lastRaw.time) {
      // Same bar as the last one from history: extend it rather than replace it.
      this.rawBars[this.rawBars.length - 1] = {
        time: lastRaw.time,
        open: lastRaw.open,
        high: Math.max(lastRaw.high, srcBar.high),
        low: Math.min(lastRaw.low, srcBar.low),
        close: srcBar.close,
        volume: Math.max(lastRaw.volume ?? 0, srcBar.volume ?? 0),
        buyVolume: srcBar.buyVolume != null ? Math.max(lastRaw.buyVolume ?? 0, srcBar.buyVolume) : lastRaw.buyVolume,
        sellVolume: srcBar.sellVolume != null ? Math.max(lastRaw.sellVolume ?? 0, srcBar.sellVolume) : lastRaw.sellVolume,
        bidQty: srcBar.bidQty ?? lastRaw.bidQty,
        askQty: srcBar.askQty ?? lastRaw.askQty,
        footprint: srcBar.footprint ?? lastRaw.footprint,
      };
    } else this.rawBars.push(srcBar);

    const plan = this.plan;
    if ((this.brickSize != null || this.state.chartType === "linebreak") && plan) {
      // Bricks depend on the whole path: rebuild them (cheap) and keep the view.
      this.allBars = this.priceOnly(resample(this.rawBars, plan, this.feed.sessionStart ?? 0));
      this.showBars(this.allBars, true);
      if (!this.state.live) this.patch({ live: true });
      return;
    }
    // Rebuild only the newest bucket from the tail of the source bars.
    const tail = this.rawBars.slice(-(plan?.resample ? sourceCountBack(plan, this.state.interval, 2) : 1));
    const bar = plan ? resample(tail, plan, this.feed.sessionStart ?? 0).pop()! : tail[tail.length - 1];
    const last = this.allBars[this.allBars.length - 1];
    if (last && bar.time === last.time) this.allBars[this.allBars.length - 1] = bar;
    else if (!last || bar.time > last.time) this.allBars.push(bar);
    else return;
    this.bars = this.allBars;
    this.indexByTime.set(bar.time, this.bars.length - 1);

    const t = this.state.chartType;
    if (t === "heikin") (this.price as SeriesHandle<Bar>).update(heikinAshi(this.bars.slice(-50)).pop()!);
    else if (t === "candle" || t === "hollow" || t === "bar" || t === "footprint") (this.price as SeriesHandle<Bar>).update(bar);
    else (this.price as SeriesHandle<ValuePoint>).update({ time: bar.time, value: bar.close });
    this.volume.update(this.volumePoint(bar, this.bars[this.bars.length - 2]));
    // Price moves at once; indicators and the legend catch up once per frame, so a burst
    // of ticks costs one recompute instead of one per tick.
    this.scheduleLiveRefresh();
    if (!this.state.live) this.patch({ live: true });
  }

  private liveFrame = 0;

  private scheduleLiveRefresh() {
    if (this.liveFrame) return;
    const run = () => {
      this.liveFrame = 0;
      this.renderIndicators(false);
      if (this.focusTime == null) this.focus(null, false);
      if (this.state.chartType === "footprint") this.drawingsLayer.requestRender();
    };
    this.liveFrame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(run) : (setTimeout(run, 16) as unknown as number);
  }

  private async loadEvents(symbol: string, seq: number) {
    if (!this.context || !this.allBars.length) {
      this.events = [];
      return;
    }
    try {
      const from = this.allBars[0].time;
      const to = this.allBars[this.allBars.length - 1].time + 7 * 86400;
      const events = await this.context.getEvents(symbol, from, to);
      if (seq !== this.loadSeq) return;
      this.events = events.sort((a, b) => a.time - b.time);
    } catch {
      this.events = [];
    }
    this.mapEvents();
    this.paintMarkers();
    this.focus(this.focusTime, false);
  }

  /** Group events onto the bar that contains them (weekly bars, holidays). */
  private mapEvents() {
    this.eventsByBar = new Map();
    for (const e of this.events) {
      const i = floorIndex(this.bars, e.time);
      if (i < 0) continue;
      const t = this.bars[i].time;
      const list = this.eventsByBar.get(t) ?? [];
      list.push(e);
      this.eventsByBar.set(t, list);
    }
  }

  private paintMarkers() {
    const markers: Marker[] = [...this.indicatorMarkers, ...this.insight.priceMarkers()];
    if (this.state.showEvents) {
      for (const [time, list] of this.eventsByBar) {
        const byCat = new Map<string, ChartEvent[]>();
        for (const e of list) {
          if (this.state.eventCategories.includes(e.category)) byCat.set(e.category, [...(byCat.get(e.category) ?? []), e]);
        }
        for (const [cat, evs] of byCat) {
          const tone = evs[0].tone;
          const color = cat === "price" && tone ? (tone === "up" ? this.theme.up : this.theme.down) : (EVENT_COLORS[cat] ?? EVENT_COLORS.other);
          markers.push({
            time,
            position: cat === "price" && tone === "down" ? "below" : "above",
            shape: "circle",
            color,
            text: evs.length > 1 ? `${evs[0].badge}${evs.length}` : evs[0].badge,
          });
        }
      }
    }
    markers.sort((a, b) => a.time - b.time);
    this.price.setMarkers(markers);
  }

  // ---- internals: indicators --------------------------------------------

  private renderIndicators(rebuild: boolean) {
    const ctx = { up: this.theme.up, down: this.theme.down, symbol: this.state.symbol };
    if (rebuild) {
      this.insight.clear();
      this.insightKey = "";
      for (const series of this.indicatorSeries.values()) for (const h of series.values()) h.remove();
      this.indicatorSeries.clear();
    }
    this.indicatorValues.clear();
    this.indicatorLines.clear();
    this.indicatorMarkers = [];
    let pane = 1;
    let created = false;
    const nextErrors: Record<string, string> = {};
    let errorsChanged = false;
    for (const inst of this.instances) {
      const def = getIndicator(inst.id);
      if (!def) continue;
      const handles = this.indicatorSeries.get(inst.uid) ?? new Map<string, SeriesHandle<ValuePoint>>();
      this.indicatorSeries.set(inst.uid, handles);
      if (!inst.visible) {
        this.indicatorLines.set(inst.uid, []);
        continue;
      }
      const paneIndex = def.placement === "pane" ? pane++ : 0;
      // One broken indicator (bad settings, odd data) must never blank the chart: it
      // draws nothing and says why in the legend; the rest still render.
      let out: ReturnType<typeof def.compute>;
      try {
        out = def.compute(this.bars, inst.params, ctx);
        if (this.state.indicatorErrors[inst.uid]) errorsChanged = true;
      } catch (e) {
        out = { lines: [] };
        nextErrors[inst.uid] = e instanceof Error ? e.message : String(e);
        errorsChanged = true;
      }
      if (out.markers) this.indicatorMarkers.push(...out.markers);
      const values = new Map<string, Map<number, number>>();
      out.lines.forEach((line, i) => {
        let h = handles.get(line.key);
        if (!h) {
          h = this.core.addSeries(line.kind, {
            pane: paneIndex,
            color: line.color,
            lineWidth: line.lineWidth ?? 1,
            lineStyle: line.lineStyle,
            overlay: def.placement === "volume",
            margins: def.placement === "volume" ? { top: 0.8, bottom: 0 } : undefined,
            lastValue: def.placement === "pane",
            guides: i === out.lines.length - 1 && def.guides ? def.guides(inst.params) : undefined,
          });
          handles.set(line.key, h);
          created = true;
        }
        h.setData(line.points);
        values.set(line.key, new Map(line.points.filter((p) => Number.isFinite(p.value)).map((p) => [p.time, p.value])));
      });
      this.indicatorValues.set(inst.uid, values);
      this.indicatorLines.set(
        inst.uid,
        out.lines.filter((l) => l.kind !== "histogram").map((l) => ({ key: l.key, color: l.color }))
      );
    }
    const insightWeights = this.renderInsight(pane);
    if (rebuild || created || insightWeights) this.core.setPaneWeights([4, ...Array(Math.max(0, pane - 1)).fill(1), ...(insightWeights ?? this.insightWeights)]);
    this.paintMarkers();
    if (errorsChanged) this.state.indicatorErrors = nextErrors;
    this.patch({ indicators: this.legendIndicators(), layers: this.insight.legend(this.focusTime, this.bars, this.theme), ...(errorsChanged ? { indicatorErrors: nextErrors } : {}) });
  }

  private insightWeights: number[] = [];

  /** (Re)draw insight layers when bars or layer data changed. Returns new pane weights, or null if unchanged. */
  private renderInsight(firstPane: number): number[] | null {
    const intraday = isIntraday(this.state.interval);
    const layers = intraday ? [] : this.state.insight.filter((l) => !l.note);
    const b = this.bars;
    const key = `${firstPane}|${b.length}|${b[0]?.time}|${b[b.length - 1]?.time}|${layers.map((l) => l.id).join(",")}|${this.state.insight.length}`;
    if (key === this.insightKey) return null;
    this.insightKey = key;
    this.insightWeights = this.insight.render(layers, b, this.theme, firstPane);
    if (intraday && this.state.layerIds.length && this.state.insightNote == null) this.patch({ insightNote: "Insight layers show on daily, weekly and monthly charts." });
    if (!intraday && this.state.insightNote?.startsWith("Insight layers show")) this.patch({ insightNote: null });
    return this.insightWeights;
  }

  private legendIndicators(): LegendIndicator[] {
    const t = this.state.focusBar?.time ?? null;
    return this.instances.flatMap((inst) => {
      const def = getIndicator(inst.id);
      if (!def) return [];
      const values = this.indicatorValues.get(inst.uid);
      const lines = this.indicatorLines.get(inst.uid) ?? [];
      return [
        {
          uid: inst.uid,
          label: def.label(inst.params) + (this.state.indicatorErrors[inst.uid] ? ` ⚠ ${this.state.indicatorErrors[inst.uid].slice(0, 60)}` : ""),
          visible: inst.visible,
          values: lines.map((l) => ({ color: l.color, value: t == null ? null : (values?.get(l.key)?.get(t) ?? null) })),
        },
      ];
    });
  }

  // ---- internals: focus and axis ---------------------------------------

  private lastPointerY: number | null = null;

  /** Price under the last pointer position (Alt+H, right-click). */
  pointerPrice(): number | null {
    return this.lastPointerY == null ? null : (this.price as SeriesHandle<Bar>).yToPrice(this.lastPointerY);
  }

  private onPointer(p: PointerInfo | null) {
    this.lastPointerY = p?.y ?? this.lastPointerY;
    const time = p?.time ?? null;
    this.focus(time, true);
  }

  private focus(time: number | null, fromPointer: boolean) {
    this.focusTime = time;
    const i = time == null ? this.bars.length - 1 : (this.indexByTime.get(time) ?? -1);
    const focusBar = i >= 0 ? this.bars[i] : null;
    const prevBar = i > 0 ? this.bars[i - 1] : null;
    const focusEvents = focusBar && time != null ? (this.eventsByBar.get(focusBar.time) ?? []) : [];
    this.state = { ...this.state, focusBar, prevBar, focusEvents };
    this.patch({ indicators: this.legendIndicators(), layers: this.insight.legend(focusBar?.time ?? null, this.bars, this.theme) });
    if (fromPointer) this.opts.onCrosshair?.(time);
  }

  private stepSeconds(): number {
    const n = this.bars.length;
    if (n < 2) return 86400;
    const k = Math.min(20, n - 1);
    return (this.bars[n - 1].time - this.bars[n - 1 - k].time) / k;
  }

  private timeToLogical(time: number): number | null {
    const n = this.bars.length;
    if (!n) return null;
    const exact = this.indexByTime.get(time);
    if (exact != null) return exact;
    const last = this.bars[n - 1];
    if (time > last.time) return n - 1 + (time - last.time) / this.stepSeconds();
    if (time < this.bars[0].time) return (time - this.bars[0].time) / this.stepSeconds();
    const i = floorIndex(this.bars, time);
    const a = this.bars[i];
    const b = this.bars[i + 1];
    return b ? i + (time - a.time) / (b.time - a.time) : i;
  }

  private logicalToTime(l: number): number | null {
    const n = this.bars.length;
    if (!n) return null;
    if (l >= n - 1) return Math.round(this.bars[n - 1].time + (l - (n - 1)) * this.stepSeconds());
    if (l <= 0) return Math.round(this.bars[0].time + l * this.stepSeconds());
    const i = Math.floor(l);
    const f = l - i;
    return Math.round(this.bars[i].time + f * (this.bars[i + 1].time - this.bars[i].time));
  }

  // ---- internals: volume ------------------------------------------------

  private volumePoints(): ValuePoint[] {
    return this.bars.map((b, i) => this.volumePoint(b, this.bars[i - 1]));
  }

  private volumePoint(bar: Bar, prev: Bar | undefined): ValuePoint {
    const up = prev ? bar.close >= prev.close : bar.close >= bar.open;
    return { time: bar.time, value: bar.volume ?? 0, color: withAlpha(up ? this.theme.up : this.theme.down, VOLUME_ALPHA) };
  }

  private stopLive(): void {
    this.unsubscribeLive?.();
    this.unsubscribeLive = null;
  }

  private patch(p: Partial<EngineState>): void {
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l(this.state);
  }
}
