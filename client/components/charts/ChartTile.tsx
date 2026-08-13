"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  createChart,
  createSeriesMarkers,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  ColorType,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { api } from "@/lib/api";
import type { ChartSettings } from "@/components/charts/chartSettings";

function toTime(d: string): UTCTimestamp {
  return (Date.parse(`${d}T00:00:00Z`) / 1000) as UTCTimestamp;
}

function cssVar(name: string): string {
  if (typeof window === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export type TileSize = "sm" | "md" | "lg";

const SIZE = {
  sm: { height: 150, sessions: 120 },
  md: { height: 240, sessions: 180 },
  lg: { height: 400, sessions: 252 },
} as const;

/** Candlestick tile for grid views (scanner, movers, etc). `size` controls
 * visual density + lookback; `settings` controls which overlays render;
 * `interactive` controls zoom/pan -- on in a fixed exact-pane layout
 * (nothing else needs the wheel there), off in a scrollable grid (so the
 * wheel always scrolls the page, no matter where the cursor is). */
export function ChartTile({
  symbol,
  label,
  size = "sm",
  settings,
  stretch = false,
  interactive = true,
}: {
  symbol: string;
  label?: string;
  size?: TileSize;
  settings: ChartSettings;
  /** Fill the parent's height instead of a fixed px height -- used by the
   * pane layouts so each chart genuinely uses the available screen space. */
  stretch?: boolean;
  /** Zoom/pan on or off. Off in scrollable grids (so the wheel always
   * scrolls the page, no matter where the cursor is); on in the fixed
   * exact-pane fullscreen layout, where nothing else needs the wheel. */
  interactive?: boolean;
}) {
  const cfg = SIZE[size];
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    const up = cssVar("--up") || "#0f8a4b";
    const down = cssVar("--down") || "#c9143a";
    const focus = cssVar("--series-focus") || "#1a5cff";
    const bench = cssVar("--series-bench") || "#5c6570";
    const rs = cssVar("--series-rs") || "#0f8a6b";
    const border = cssVar("--border") || "rgba(128,128,128,0.15)";
    const text = cssVar("--text-secondary") || "#888";

    const chart = createChart(el, {
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: text, panes: { separatorColor: border } },
      grid: { vertLines: { visible: false }, horzLines: { color: border } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: false },
      handleScroll: interactive,
      handleScale: interactive,
      crosshair: { mode: 0 },
      autoSize: true,
    });
    const priceSeries = chart.addSeries(
      CandlestickSeries,
      { upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down },
      0
    );
    const markersApi: ISeriesMarkersPluginApi<Time> = createSeriesMarkers(priceSeries, []);

    const sma50 = settings.sma50 ? chart.addSeries(LineSeries, { color: focus, lineWidth: 1, priceLineVisible: false }, 0) : null;
    const sma150 = settings.sma150 ? chart.addSeries(LineSeries, { color: bench, lineWidth: 1, priceLineVisible: false }, 0) : null;
    const sma200 = settings.sma200 ? chart.addSeries(LineSeries, { color: rs, lineWidth: 1, priceLineVisible: false }, 0) : null;

    let volume: ISeriesApi<"Histogram"> | null = null;
    if (settings.volume) {
      volume = chart.addSeries(HistogramSeries, { color: bench, priceFormat: { type: "volume" }, priceLineVisible: false }, 1);
      const panes = chart.panes();
      if (panes[1]) panes[1].setHeight(Math.round(cfg.height * 0.2));
    }

    void api
      .priceHistory(symbol, cfg.sessions)
      .then((r) => {
        if (cancelled) return;
        if (r.points.length === 0) {
          setFailed(true);
          return;
        }
        priceSeries.setData(
          r.points.map((p) => ({
            time: toTime(p.trading_date),
            open: parseFloat(p.open),
            high: parseFloat(p.high),
            low: parseFloat(p.low),
            close: parseFloat(p.close),
          }))
        );
        sma50?.setData(
          r.points.filter((p) => p.sma_50 != null).map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.sma_50 as string) }))
        );
        sma150?.setData(
          r.points.filter((p) => p.sma_150 != null).map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.sma_150 as string) }))
        );
        sma200?.setData(
          r.points.filter((p) => p.sma_200 != null).map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.sma_200 as string) }))
        );
        volume?.setData(
          r.points.map((p, i) => ({
            time: toTime(p.trading_date),
            value: p.volume,
            color: i > 0 && parseFloat(p.close) < parseFloat(r.points[i - 1].close) ? down : up,
          }))
        );
        if (settings.markers) {
          const markers: SeriesMarker<Time>[] = r.points
            .filter((p) => p.pocket_pivot || p.buyable_gap_up || p.stage2_breakout)
            .map((p) => {
              if (p.stage2_breakout) {
                return { time: toTime(p.trading_date), position: "belowBar", color: up, shape: "arrowUp", text: "S2" };
              }
              if (p.buyable_gap_up) {
                return { time: toTime(p.trading_date), position: "belowBar", color: "#e08a1a", shape: "circle", text: "GU" };
              }
              return { time: toTime(p.trading_date), position: "belowBar", color: "#7a5cff", shape: "circle", text: "PP" };
            });
          markersApi.setMarkers(markers);
        }
        chart.timeScale().fitContent();
        setLoaded(true);
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
      chart.remove();
    };
  }, [visible, symbol, cfg.sessions, cfg.height, settings, interactive]);

  return (
    <div
      className="rounded-lg border border-border bg-surface p-2"
      style={{
        display: stretch ? "flex" : undefined,
        height: stretch ? "100%" : undefined,
        flexDirection: stretch ? "column" : undefined,
      }}
    >
      <div className="mb-1 flex shrink-0 items-center justify-between">
        <Link
          href={`/stock/${encodeURIComponent(symbol)}`}
          className={`font-data font-semibold hover:text-accent hover:underline ${size === "lg" ? "text-[14px]" : "text-[11px]"}`}
          title={`Open ${symbol} full dossier`}
        >
          {symbol}
        </Link>
        {label && <span className="text-[10px] text-muted">{label}</span>}
      </div>
      <div ref={wrapRef} className={`relative w-full ${stretch ? "min-h-0 flex-1" : ""}`} style={stretch ? undefined : { height: cfg.height }}>
        <div ref={containerRef} className="h-full w-full" />
        {!failed && !loaded && (
          <div className="absolute inset-0 flex items-center justify-center text-[10px] text-muted">
            {visible ? "Loading…" : ""}
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 flex items-center justify-center text-[10px] text-muted">No chart data</div>
        )}
      </div>
      {(size === "lg" || stretch) && (loaded || visible) && (
        <div className="mt-1 flex shrink-0 flex-wrap items-center gap-2 text-[10px] text-muted">
          {settings.sma50 && <span style={{ color: "var(--series-focus)" }}>— SMA50</span>}
          {settings.sma150 && <span style={{ color: "var(--series-bench)" }}>— SMA150</span>}
          {settings.sma200 && <span style={{ color: "var(--series-rs)" }}>— SMA200</span>}
          {settings.markers && (
            <>
              <span style={{ color: "#7a5cff" }}>● PP</span>
              <span style={{ color: "#e08a1a" }}>● GU</span>
              <span style={{ color: "var(--up)" }}>▲ S2</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
