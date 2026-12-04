"use client";

/** React shell around ChartEngine: mounts it, feeds it props, shows a legend. */

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DataFeed } from "../connectors";
import { ChartEngine, type EngineState } from "../engine";
import type { EngineTheme, Interval } from "../types";

export interface ChartViewProps {
  /** Must be stable (memoised); a new feed object re-creates the engine. */
  dataFeed: DataFeed;
  symbol: string;
  interval?: Interval;
  theme: EngineTheme;
  className?: string;
  style?: CSSProperties;
}

export function ChartView({ dataFeed, symbol, interval, theme, className, style }: ChartViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ChartEngine | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const [state, setState] = useState<EngineState | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const engine = new ChartEngine(el, { dataFeed, theme: themeRef.current, interval });
    engineRef.current = engine;
    const off = engine.subscribe(setState);
    setState(engine.getState());
    return () => {
      off();
      engine.destroy();
      engineRef.current = null;
    };
    // The engine lives as long as its feed; symbol/interval/theme are pushed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataFeed]);

  useEffect(() => {
    void engineRef.current?.setSymbol(symbol, interval);
  }, [dataFeed, symbol, interval]);

  useEffect(() => {
    engineRef.current?.setTheme(theme);
  }, [theme]);

  return (
    <div className={className} style={{ position: "relative", minHeight: 240, ...style }}>
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />
      {state && <Legend state={state} theme={theme} />}
    </div>
  );
}

const nf = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const vf = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 2 });

function Legend({ state, theme }: { state: EngineState; theme: EngineTheme }) {
  const b = state.focusBar;
  const chg = b && state.prevBar ? ((b.close - state.prevBar.close) / state.prevBar.close) * 100 : null;
  const tone = chg == null ? theme.text : chg >= 0 ? theme.up : theme.down;
  const date = b ? new Date(b.time * 1000).toISOString().slice(0, 10) : "";
  return (
    <div
      style={{
        position: "absolute",
        top: 8,
        left: 10,
        zIndex: 2,
        pointerEvents: "none",
        display: "flex",
        flexWrap: "wrap",
        gap: "4px 12px",
        fontSize: 12,
        fontFamily: theme.fontFamily,
        color: theme.text,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <strong style={{ fontSize: 13 }}>{state.symbol}</strong>
      <span>{state.interval}</span>
      {state.status === "loading" && <span>Loading…</span>}
      {state.status === "error" && <span style={{ color: theme.down }}>{state.error}</span>}
      {b && (
        <>
          <span>{date}</span>
          <span>O {nf.format(b.open)}</span>
          <span>H {nf.format(b.high)}</span>
          <span>L {nf.format(b.low)}</span>
          <span style={{ color: tone }}>C {nf.format(b.close)}</span>
          {chg != null && <span style={{ color: tone }}>{chg >= 0 ? "+" : ""}{chg.toFixed(2)}%</span>}
          {b.volume != null && <span>Vol {vf.format(b.volume)}</span>}
        </>
      )}
    </div>
  );
}
