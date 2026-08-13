"use client";

import { useEffect, useRef, useState } from "react";
import {
  createChart,
  createSeriesMarkers,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  ColorType,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { api, type PricePoint } from "@/lib/api";
import { useTheme } from "@/lib/theme";

const RANGES = [
  { sessions: 90, label: "3M" },
  { sessions: 180, label: "6M" },
  { sessions: 252, label: "1Y" },
  { sessions: 756, label: "3Y" },
] as const;

function toTime(d: string): UTCTimestamp {
  return (Date.parse(`${d}T00:00:00Z`) / 1000) as UTCTimestamp;
}

function cssVar(name: string): string {
  if (typeof window === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function PriceChart({ symbol }: { symbol: string }) {
  const { mode } = useTheme();
  const [points, setPoints] = useState<PricePoint[]>([]);
  const [sessions, setSessions] = useState<number>(252);
  const [loading, setLoading] = useState(true);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const sma50Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const sma150Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const sma200Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  useEffect(() => {
    let on = true;
    setLoading(true);
    void api
      .priceHistory(symbol, sessions)
      .then((r) => on && setPoints(r.points))
      .catch(() => on && setPoints([]))
      .finally(() => on && setLoading(false));
    return () => {
      on = false;
    };
  }, [symbol, sessions]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const up = cssVar("--up") || "#0f8a4b";
    const down = cssVar("--down") || "#c9143a";
    const focus = cssVar("--series-focus") || "#1a5cff";
    const bench = cssVar("--series-bench") || "#5c6570";
    const rs = cssVar("--series-rs") || "#0f8a6b";
    const border = cssVar("--border") || "rgba(128,128,128,0.2)";
    const text = cssVar("--text-secondary") || "#888";

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: text,
        panes: { separatorColor: border },
      },
      grid: {
        vertLines: { color: border, style: 1 },
        horzLines: { color: border, style: 1 },
      },
      rightPriceScale: { borderColor: border },
      timeScale: { borderColor: border, timeVisible: false },
      crosshair: { mode: 0 },
      autoSize: true,
    });
    chartRef.current = chart;

    const priceSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor: up,
        downColor: down,
        borderUpColor: up,
        borderDownColor: down,
        wickUpColor: up,
        wickDownColor: down,
      },
      0
    );
    priceSeriesRef.current = priceSeries;
    markersRef.current = createSeriesMarkers(priceSeries, []);

    sma50Ref.current = chart.addSeries(LineSeries, { color: focus, lineWidth: 1, priceLineVisible: false }, 0);
    sma150Ref.current = chart.addSeries(LineSeries, { color: bench, lineWidth: 1, priceLineVisible: false }, 0);
    sma200Ref.current = chart.addSeries(LineSeries, { color: rs, lineWidth: 1, priceLineVisible: false }, 0);

    volumeRef.current = chart.addSeries(
      HistogramSeries,
      { color: bench, priceFormat: { type: "volume" }, priceLineVisible: false },
      1
    );
    const panes = chart.panes();
    if (panes[1]) panes[1].setHeight(90);

    return () => {
      chart.remove();
      chartRef.current = null;
      priceSeriesRef.current = null;
      sma50Ref.current = null;
      sma150Ref.current = null;
      sma200Ref.current = null;
      volumeRef.current = null;
      markersRef.current = null;
    };
    // Chart + series are created once on mount; theme colors are applied via
    // applyOptions() in the effect below instead of tearing the chart down,
    // so switching Light/Dark doesn't wipe already-loaded data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const up = cssVar("--up") || "#0f8a4b";
    const down = cssVar("--down") || "#c9143a";
    const focus = cssVar("--series-focus") || "#1a5cff";
    const bench = cssVar("--series-bench") || "#5c6570";
    const rs = cssVar("--series-rs") || "#0f8a6b";
    const border = cssVar("--border") || "rgba(128,128,128,0.2)";
    const text = cssVar("--text-secondary") || "#888";

    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: text, panes: { separatorColor: border } },
      grid: { vertLines: { color: border }, horzLines: { color: border } },
      rightPriceScale: { borderColor: border },
      timeScale: { borderColor: border },
    });
    priceSeriesRef.current?.applyOptions({
      upColor: up,
      downColor: down,
      borderUpColor: up,
      borderDownColor: down,
      wickUpColor: up,
      wickDownColor: down,
    });
    sma50Ref.current?.applyOptions({ color: focus });
    sma150Ref.current?.applyOptions({ color: bench });
    sma200Ref.current?.applyOptions({ color: rs });

    if (points.length > 0) {
      volumeRef.current?.setData(
        points.map((p, i) => ({
          time: toTime(p.trading_date),
          value: p.volume,
          color: i > 0 && parseFloat(p.close) < parseFloat(points[i - 1].close) ? down : up,
        }))
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    const chart = chartRef.current;
    const priceSeries = priceSeriesRef.current;
    if (!chart || !priceSeries || points.length === 0) return;

    priceSeries.setData(
      points.map((p) => ({
        time: toTime(p.trading_date),
        open: parseFloat(p.open),
        high: parseFloat(p.high),
        low: parseFloat(p.low),
        close: parseFloat(p.close),
      }))
    );

    const up = cssVar("--up") || "#0f8a4b";
    const down = cssVar("--down") || "#c9143a";

    sma50Ref.current?.setData(
      points
        .filter((p) => p.sma_50 != null)
        .map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.sma_50 as string) }))
    );
    sma150Ref.current?.setData(
      points
        .filter((p) => p.sma_150 != null)
        .map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.sma_150 as string) }))
    );
    sma200Ref.current?.setData(
      points
        .filter((p) => p.sma_200 != null)
        .map((p) => ({ time: toTime(p.trading_date), value: parseFloat(p.sma_200 as string) }))
    );

    volumeRef.current?.setData(
      points.map((p, i) => ({
        time: toTime(p.trading_date),
        value: p.volume,
        color: i > 0 && parseFloat(p.close) < parseFloat(points[i - 1].close) ? down : up,
      }))
    );

    const markers: SeriesMarker<Time>[] = points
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
    markersRef.current?.setMarkers(markers);

    chart.timeScale().fitContent();
  }, [points]);

  return (
    <section className="rounded-xl border border-border bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">Price</h2>
        <div className="flex overflow-hidden rounded-md border border-border">
          {RANGES.map((r) => (
            <button
              key={r.sessions}
              type="button"
              onClick={() => setSessions(r.sessions)}
              className="px-2 py-1 font-data text-[11px] font-semibold"
              style={{
                background: sessions === r.sessions ? "var(--accent)" : "transparent",
                color: sessions === r.sessions ? "var(--accent-ink)" : "var(--text-secondary)",
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={containerRef} className="h-95 w-full" />

      {loading && points.length === 0 && <p className="mt-2 text-center text-[11px] text-muted">Loading chart…</p>}
      {!loading && points.length === 0 && (
        <p className="mt-2 text-center text-[11px] text-muted">No price history for {symbol}.</p>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[10px] text-muted">
        <span style={{ color: "var(--series-focus)" }}>— SMA50</span>
        <span style={{ color: "var(--series-bench)" }}>— SMA150</span>
        <span style={{ color: "var(--series-rs)" }}>— SMA200</span>
        <span style={{ color: "#7a5cff" }}>● PP = Pocket Pivot</span>
        <span style={{ color: "#e08a1a" }}>● GU = Buyable Gap-Up</span>
        <span style={{ color: "var(--up)" }}>▲ S2 = Stage 1→2 breakout</span>
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto opacity-60 hover:opacity-100"
        >
          Charts by TradingView
        </a>
      </div>
    </section>
  );
}
