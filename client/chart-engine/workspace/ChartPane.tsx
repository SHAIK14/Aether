"use client";

/** One chart in the workspace grid: owns a ChartEngine, its legend, drawing style bar
 * and drawing persistence. */

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ContextFeed, DataFeed, Storage } from "../connectors";
import type { InsightFeed } from "../insight/types";
import { ChartEngine, type EngineState } from "../engine";
import type { Drawing } from "../drawings/types";
import { DEFAULT_STYLE, type ChartStyle, type EngineTheme } from "../types";
import { formatInterval } from "../util/interval";
import { Icon } from "./Icon";
import { KEYS, type ChartConfig } from "./model";
import s from "./workspace.module.css";

const nf = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const vf = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 2 });
const SWATCHES = ["#2962ff", "#f59e0b", "#ef4444", "#10b981", "#a855f7", "#0ea5e9", "#64748b", "#111827"];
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

export interface ChartPaneProps {
  dataFeed: DataFeed;
  contextFeed?: ContextFeed;
  insightFeed?: InsightFeed;
  storage: Storage;
  theme: EngineTheme;
  config: ChartConfig;
  active: boolean;
  magnet: boolean;
  onActivate(): void;
  onEngine(engine: ChartEngine | null): void;
  onState(state: EngineState): void;
  onCrosshair(time: number | null): void;
  onEditIndicator(uid: string): void;
  /** Small tile: one-line legend, no indicator rows or event popup. */
  compact?: boolean;
  /** Bars visible after each load (0 = all). */
  visibleBars?: number;
  /** Extra text after the symbol in the legend (e.g. "RS 92"). */
  label?: string;
  /** Host controls drawn in the top-right corner. */
  corner?: ReactNode;
  style?: ChartStyle;
  showVolume?: boolean;
  /** Dashed price lines (alerts on this symbol). */
  priceLines?: { price: number; color: string; title: string; id?: string }[];
  /** An alert line was dragged to a new price. */
  onAlertMove?(id: string, price: number): void;
  /** Right-click on the chart: pointer position and the price under it. */
  onContextMenu?(x: number, y: number, price: number | null): void;
  /** Legend ✕ on an insight layer. */
  onRemoveLayer?(id: string): void;
}

/** Live drawing sync between panes showing the same symbol (e.g. daily and weekly side by side). */
type DrawingMsg = { symbol: string; list: Drawing[]; from: ChartEngine };
const drawingBus = new EventTarget();

export function ChartPane(props: ChartPaneProps) {
  const { dataFeed, contextFeed, insightFeed, storage, theme, config, active, magnet, compact = false, visibleBars } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ChartEngine | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [state, setState] = useState<EngineState | null>(null);
  const [layersOpen, setLayersOpen] = useState(true);
  // Small grid tiles start with the layer rows folded, so the candles stay visible.
  useEffect(() => {
    if ((hostRef.current?.clientWidth ?? 1000) < 640) setLayersOpen(false);
  }, []);

  // Engine lifetime = feed lifetime.
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const engine = new ChartEngine(el, {
      dataFeed,
      contextFeed,
      insightFeed,
      theme: propsRef.current.theme,
      interval: propsRef.current.config.interval,
      chartType: propsRef.current.config.chartType,
      scaleMode: propsRef.current.config.scaleMode,
      visibleBars: propsRef.current.visibleBars,
      style: propsRef.current.style,
      onDrawingsChange: (symbol, list) => {
        drawingBus.dispatchEvent(
          new CustomEvent<DrawingMsg>("change", {
            detail: { symbol, list, from: engine },
          }),
        );
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => void storage.save<Drawing[]>(KEYS.drawings(symbol), list), 400);
      },
      onCrosshair: (t) => propsRef.current.onCrosshair(t),
      onAlertLineMove: (id, price) => propsRef.current.onAlertMove?.(id, price),
    });
    engine.setIndicators(propsRef.current.config.indicators);
    engine.setLayers(propsRef.current.config.layers ?? []);
    engineRef.current = engine;
    const off = engine.subscribe((st) => {
      setState(st);
      propsRef.current.onState(st);
    });
    setState(engine.getState());
    propsRef.current.onEngine(engine);
    const onPeer = (e: Event) => {
      const m = (e as CustomEvent<DrawingMsg>).detail;
      if (m.from !== engine && engine.getState().symbol === m.symbol)
        engine.setDrawings(m.list);
    };
    drawingBus.addEventListener("change", onPeer);
    return () => {
      drawingBus.removeEventListener("change", onPeer);
      off();
      if (saveTimer.current) clearTimeout(saveTimer.current);
      propsRef.current.onEngine(null);
      engine.destroy();
      engineRef.current = null;
    };
  }, [dataFeed, contextFeed, insightFeed, storage]);

  // Symbol / interval → load bars, then that symbol's drawings.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    let cancelled = false;
    void engine.setSymbol(config.symbol, config.interval).then(async () => {
      if (cancelled) return;
      for (const c of propsRef.current.config.compare) void engine.addCompare(c);
      const saved = await storage.load<Drawing[]>(KEYS.drawings(config.symbol)).catch(() => null);
      if (!cancelled && engine.getState().symbol === config.symbol) engine.setDrawings(saved ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [config.symbol, config.interval, storage]);

  const layersKey = (config.layers ?? []).join(",");
  useEffect(() => engineRef.current?.setLayers(layersKey ? layersKey.split(",") : []), [layersKey]);
  useEffect(() => engineRef.current?.setChartType(config.chartType), [config.chartType]);
  useEffect(() => engineRef.current?.setScaleMode(config.scaleMode), [config.scaleMode]);
  useEffect(() => engineRef.current?.setTheme(theme), [theme]);
  useEffect(() => engineRef.current?.setMagnet(magnet), [magnet]);
  useEffect(() => {
    if (visibleBars != null) engineRef.current?.setVisibleBars(visibleBars);
  }, [visibleBars]);
  useEffect(() => {
    if (props.style) engineRef.current?.setStyle(props.style);
  }, [props.style]);
  useEffect(() => {
    if (props.showVolume != null) engineRef.current?.setShowVolume(props.showVolume);
  }, [props.showVolume]);
  const linesKey = JSON.stringify(props.priceLines ?? []);
  useEffect(() => {
    engineRef.current?.setAlertLines(JSON.parse(linesKey));
  }, [linesKey, state?.status]);

  const sel = state?.selectedDrawing ?? null;
  const st = props.style ?? DEFAULT_STYLE;
  const b = state?.focusBar ?? null;
  const chg = b && state?.prevBar ? ((b.close - state.prevBar.close) / state.prevBar.close) * 100 : null;
  const tone = chg == null ? "" : chg >= 0 ? s.up : s.down;
  const date = b ? new Date(b.time * 1000).toISOString().slice(0, 10) : "";
  const layerDetails = state?.layers.filter((l) => l.details.length) ?? [];

  return (
    <div
      className={`${s.cell} ${active ? s.cellActive : ""}`}
      onMouseDown={props.onActivate}
      onContextMenu={(e) => {
        if (!props.onContextMenu || !hostRef.current) return;
        e.preventDefault();
        const r = hostRef.current.getBoundingClientRect();
        props.onContextMenu(e.clientX, e.clientY, engineRef.current?.priceAtY(e.clientY - r.top) ?? null);
      }}
    >
      <div ref={hostRef} className={s.chartHost} />
      {state && (
        <div className={s.legend}>
          <div className={s.legendRow}>
            <span className={s.legendSymbol}>{state.symbol}</span>
            {props.label && <span className={s.muted}>{props.label}</span>}
            <span className={s.muted}>{formatInterval(state.interval)}</span>
            {(state.chartType === "renko" || state.chartType === "range") && engineRef.current?.brickSize != null && (
              <span className={s.muted}>
                {state.chartType === "renko" ? "Renko" : "Range"} · box {nf.format(engineRef.current.brickSize)} (ATR 14)
              </span>
            )}
            {state.live && <span className={s.up}>● Live</span>}
            {b && compact && (
              <>
                <span>
                  <b className={tone}>{nf.format(b.close)}</b>
                </span>
                {chg != null && <b className={tone}>{chg >= 0 ? "+" : ""}{chg.toFixed(2)}%</b>}
              </>
            )}
            {b && !compact && st.legendOhlc && (
              <>
                <span className={s.muted}>{date}</span>
                <span>O <b className={tone}>{nf.format(b.open)}</b></span>
                <span>H <b className={tone}>{nf.format(b.high)}</b></span>
                <span>L <b className={tone}>{nf.format(b.low)}</b></span>
                <span>C <b className={tone}>{nf.format(b.close)}</b></span>
                {chg != null && <b className={tone}>{chg >= 0 ? "+" : ""}{chg.toFixed(2)}%</b>}
                {b.volume != null && <span>Vol {vf.format(b.volume)}</span>}
              </>
            )}
          </div>
          {!compact && state.compare.map((c) => (
            <div key={c.symbol} className={s.legendInd}>
              <span style={{ color: c.color }}>● {c.symbol}</span>
              <span className={s.legendActions}>
                <button type="button" className={s.legendIcon} title="Remove" onClick={() => engineRef.current?.removeCompare(c.symbol)}>
                  <Icon name="x" size={13} />
                </button>
              </span>
            </div>
          ))}
          {!compact && st.legendIndicators && state.indicators.map((ind) => (
            <div key={ind.uid} className={s.legendInd}>
              <span className={ind.visible ? "" : s.muted}>{ind.label}</span>
              {ind.visible &&
                ind.values.map((v, i) => (
                  <span key={i} style={{ color: v.color }}>
                    {v.value == null ? "—" : nf.format(v.value)}
                  </span>
                ))}
              <span className={s.legendActions}>
                <button type="button" className={s.legendIcon} title={ind.visible ? "Hide" : "Show"} onClick={() => engineRef.current?.updateIndicator(ind.uid, { visible: !ind.visible })}>
                  <Icon name={ind.visible ? "eye" : "eyeOff"} size={13} />
                </button>
                <button type="button" className={s.legendIcon} title="Settings" onClick={() => props.onEditIndicator(ind.uid)}>
                  <Icon name="gear" size={13} />
                </button>
                <button type="button" className={s.legendIcon} title="Remove" onClick={() => engineRef.current?.removeIndicator(ind.uid)}>
                  <Icon name="x" size={13} />
                </button>
              </span>
            </div>
          ))}
          {!compact && state.layers.length > 1 && (
            <button type="button" className={s.legendToggle} onClick={() => setLayersOpen((o) => !o)} title={layersOpen ? "Collapse insight layers" : "Show insight layers"}>
              {layersOpen ? "▾" : "▸"} {state.layers.length} insight layers
            </button>
          )}
          {!compact &&
            (layersOpen || state.layers.length < 2) &&
            state.layers.map((l) => (
              <div key={l.id} className={`${s.legendInd} ${s.legendLayer}`}>
                <span className={s.layerDot} style={{ background: l.color }} />
                <span className={s.layerTitle}>{l.title}</span>
                <span className={s.layerText}>{l.text}</span>
                {props.onRemoveLayer && (
                  <span className={s.legendActions}>
                    <button type="button" className={s.legendIcon} title="Turn off" onClick={() => props.onRemoveLayer?.(l.id)}>
                      <Icon name="x" size={13} />
                    </button>
                  </span>
                )}
              </div>
            ))}
          {!compact && state.insightNote && <div className={s.muted}>{state.insightNote}</div>}
          {!compact && layerDetails.length > 0 && (
            <div className={s.eventTip}>
              {layerDetails.map((l) => (
                <div key={l.id}>
                  <b>{l.details[0]}</b>
                  {l.details.slice(1).map((d, i) => (
                    <div key={i} className={s.muted}>
                      {d}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {!compact && st.eventPopup && state.showEvents && state.focusEvents.length > 0 && (
            <div className={s.eventTip}>
              {state.focusEvents.slice(0, 6).map((e, i) => (
                <div key={i}>
                  <span className={s.badge} style={{ background: EVENT_COLORS[e.category] ?? EVENT_COLORS.other }}>
                    {e.badge}
                  </span>
                  {e.label}
                  {e.note ? <span className={s.muted}> · {e.note}</span> : null}
                </div>
              ))}
              {state.focusEvents.length > 6 && <div className={s.muted}>+{state.focusEvents.length - 6} more</div>}
            </div>
          )}
        </div>
      )}
      {props.corner && (
        <div className={s.corner} onMouseDown={(e) => e.stopPropagation()}>
          {props.corner}
        </div>
      )}
      {state?.status === "loading" && <div className={s.status}>Loading {state.symbol}…</div>}
      {state?.status === "error" && <div className={s.status}>{state.error}</div>}
      {state?.replay.selecting && <div className={s.status}>Click a bar to start the replay there</div>}

      {sel && (
        <div className={s.styleBar} onMouseDown={(e) => e.stopPropagation()}>
          {SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour ${c}`}
              className={`${s.swatch} ${sel.style.color === c ? s.swatchOn : ""}`}
              style={{ background: c }}
              onClick={() => engineRef.current?.updateSelectedDrawing({ color: c })}
            />
          ))}
          <span className={s.sep} />
          {([1, 2, 3] as const).map((w) => (
            <button key={w} type="button" className={`${s.btn} ${s.btnSmall} ${sel.style.width === w ? s.btnOn : ""}`} onClick={() => engineRef.current?.updateSelectedDrawing({ width: w })}>
              {w}px
            </button>
          ))}
          <button type="button" className={`${s.btn} ${s.btnSmall} ${sel.style.dash ? s.btnOn : ""}`} onClick={() => engineRef.current?.updateSelectedDrawing({ dash: !sel.style.dash })}>
            Dashed
          </button>
          {["text", "callout", "note", "signpost"].includes(sel.tool) && (
            <input
              className={s.input}
              style={{ height: 24, width: 160 }}
              value={sel.style.text ?? ""}
              onChange={(e) => engineRef.current?.updateSelectedDrawing({ text: e.target.value })}
              aria-label="Text"
            />
          )}
          <span className={s.sep} />
          <button type="button" className={`${s.btn} ${s.iconBtn} ${s.btnSmall}`} title={sel.locked ? "Unlock" : "Lock"} onClick={() => engineRef.current?.updateSelectedDrawing({ locked: !sel.locked })}>
            <Icon name={sel.locked ? "lock" : "unlock"} size={15} />
          </button>
          <button type="button" className={`${s.btn} ${s.iconBtn} ${s.btnSmall}`} title="Delete" onClick={() => engineRef.current?.deleteSelectedDrawing()}>
            <Icon name="trash" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
