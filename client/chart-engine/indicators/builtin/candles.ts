/** Candlestick patterns, labelled on the bar where they complete, plus higher-timeframe
 * moving averages (weekly / monthly MA on a daily chart). */

import type { Marker } from "../../core/renderCore";
import type { Bar, ValuePoint } from "../../types";
import { resample } from "../../util/interval";
import { ema, sma } from "../math";
import { num, registerIndicator, str } from "../registry";

type Side = "bull" | "bear";
interface Hit {
  name: string;
  short: string;
  side: Side;
}

const body = (b: Bar) => Math.abs(b.close - b.open);
const range = (b: Bar) => b.high - b.low || 1e-9;
const upperWick = (b: Bar) => b.high - Math.max(b.open, b.close);
const lowerWick = (b: Bar) => Math.min(b.open, b.close) - b.low;
const isUp = (b: Bar) => b.close > b.open;
const isDown = (b: Bar) => b.close < b.open;
const mid = (b: Bar) => (b.open + b.close) / 2;

/** Patterns completing at bar i. `trend` = +1 after a rise, −1 after a fall (10-bar SMA slope). */
export function candlePatterns(bars: Bar[], i: number, trend: number): Hit[] {
  const b = bars[i];
  const p = bars[i - 1];
  const pp = bars[i - 2];
  const out: Hit[] = [];
  if (!b || !p) return out;
  const r = range(b);
  const bd = body(b);
  const smallBody = bd <= r * 0.3;

  if (bd <= r * 0.08) out.push({ name: "Doji", short: "Doji", side: trend < 0 ? "bull" : "bear" });
  if (smallBody && lowerWick(b) >= 2 * bd && upperWick(b) <= bd * 0.6 + r * 0.05) {
    if (trend < 0) out.push({ name: "Hammer", short: "Ham", side: "bull" });
    else if (trend > 0) out.push({ name: "Hanging man", short: "HM", side: "bear" });
  }
  if (smallBody && upperWick(b) >= 2 * bd && lowerWick(b) <= bd * 0.6 + r * 0.05) {
    if (trend > 0) out.push({ name: "Shooting star", short: "SS", side: "bear" });
    else if (trend < 0) out.push({ name: "Inverted hammer", short: "IH", side: "bull" });
  }
  if (bd >= r * 0.92) out.push({ name: isUp(b) ? "Bullish marubozu" : "Bearish marubozu", short: "Mz", side: isUp(b) ? "bull" : "bear" });

  if (isDown(p) && isUp(b) && b.close >= p.open && b.open <= p.close && bd > body(p)) out.push({ name: "Bullish engulfing", short: "BuE", side: "bull" });
  if (isUp(p) && isDown(b) && b.open >= p.close && b.close <= p.open && bd > body(p)) out.push({ name: "Bearish engulfing", short: "BeE", side: "bear" });
  if (isDown(p) && isUp(b) && b.open < p.low && b.close > mid(p) && b.close < p.open) out.push({ name: "Piercing line", short: "Pier", side: "bull" });
  if (isUp(p) && isDown(b) && b.open > p.high && b.close < mid(p) && b.close > p.open) out.push({ name: "Dark cloud cover", short: "DCC", side: "bear" });
  if (body(p) > bd * 2 && Math.max(b.open, b.close) <= Math.max(p.open, p.close) && Math.min(b.open, b.close) >= Math.min(p.open, p.close)) {
    out.push(isDown(p) ? { name: "Bullish harami", short: "Har", side: "bull" } : { name: "Bearish harami", short: "Har", side: "bear" });
  }
  if (b.high <= p.high && b.low >= p.low) out.push({ name: "Inside bar", short: "IB", side: trend >= 0 ? "bull" : "bear" });
  if (trend < 0 && Math.abs(b.low - p.low) <= r * 0.05 && isDown(p) && isUp(b)) out.push({ name: "Tweezer bottom", short: "TwB", side: "bull" });
  if (trend > 0 && Math.abs(b.high - p.high) <= r * 0.05 && isUp(p) && isDown(b)) out.push({ name: "Tweezer top", short: "TwT", side: "bear" });

  if (pp) {
    const small = body(p) <= range(p) * 0.3;
    if (isDown(pp) && body(pp) > range(pp) * 0.5 && small && isUp(b) && b.close > mid(pp)) out.push({ name: "Morning star", short: "MS", side: "bull" });
    if (isUp(pp) && body(pp) > range(pp) * 0.5 && small && isDown(b) && b.close < mid(pp)) out.push({ name: "Evening star", short: "ES", side: "bear" });
    const three = [pp, p, b];
    if (three.every(isUp) && b.close > p.close && p.close > pp.close && three.every((x) => body(x) > range(x) * 0.55)) out.push({ name: "Three white soldiers", short: "3WS", side: "bull" });
    if (three.every(isDown) && b.close < p.close && p.close < pp.close && three.every((x) => body(x) > range(x) * 0.55)) out.push({ name: "Three black crows", short: "3BC", side: "bear" });
  }
  return out;
}

registerIndicator({
  id: "candlepatterns",
  name: "Candlestick patterns",
  placement: "overlay",
  params: [
    {
      key: "show",
      label: "Show",
      type: "select",
      default: "strong",
      options: [
        { value: "strong", label: "Strong reversals only" },
        { value: "all", label: "Everything" },
        { value: "bull", label: "Bullish only" },
        { value: "bear", label: "Bearish only" },
      ],
    },
  ],
  label: (p) => `Candles ${str(p, "show")}`,
  compute(bars, p, ctx) {
    const STRONG = new Set(["Hammer", "Shooting star", "Bullish engulfing", "Bearish engulfing", "Morning star", "Evening star", "Piercing line", "Dark cloud cover", "Three white soldiers", "Three black crows"]);
    const ma = sma(bars.map((b) => b.close), 10);
    const markers: Marker[] = [];
    for (let i = 2; i < bars.length; i++) {
      const m0 = ma[i - 1];
      const m1 = ma[i - 6];
      const trend = m0 == null || m1 == null ? 0 : m0 > m1 * 1.01 ? 1 : m0 < m1 * 0.99 ? -1 : 0;
      const hits = candlePatterns(bars, i, trend).filter((h) => {
        const mode = str(p, "show");
        if (mode === "strong") return STRONG.has(h.name);
        if (mode === "bull") return h.side === "bull";
        if (mode === "bear") return h.side === "bear";
        return true;
      });
      if (!hits.length) continue;
      const h = hits[0];
      markers.push({ time: bars[i].time, position: h.side === "bull" ? "below" : "above", shape: h.side === "bull" ? "arrowUp" : "arrowDown", color: h.side === "bull" ? ctx.up : ctx.down, text: hits.map((x) => x.short).join("+") });
    }
    return { lines: [], markers };
  },
});

registerIndicator({
  id: "htfma",
  name: "Higher-timeframe moving average",
  placement: "overlay",
  params: [
    { key: "tf", label: "Timeframe", type: "select", default: "week", options: [{ value: "week", label: "Weekly" }, { value: "month", label: "Monthly" }] },
    { key: "kind", label: "Type", type: "select", default: "ema", options: [{ value: "ema", label: "EMA" }, { value: "sma", label: "SMA" }] },
    { key: "length", label: "Length", type: "number", default: 10, min: 2, max: 200 },
    { key: "color", label: "Colour", type: "color", default: "#a855f7" },
  ],
  label: (p) => `${str(p, "tf") === "week" ? "W" : "M"} ${str(p, "kind").toUpperCase()} ${num(p, "length")}`,
  compute(bars, p) {
    // Each bar sees the average as of the last *finished* week or month (no repainting).
    const kind = str(p, "tf") === "month" ? "month" : "week";
    const htf = resample(bars, { source: "1D", resample: { kind } });
    const closes = htf.map((b) => b.close);
    const avg = str(p, "kind") === "sma" ? sma(closes, num(p, "length")) : ema(closes, num(p, "length"));
    const out: ValuePoint[] = [];
    const same = htf.length === bars.length; // already on that timeframe: no shift
    let j = 0;
    for (const b of bars) {
      while (j + 1 < htf.length && htf[j + 1].time <= b.time) j++;
      const v = same ? avg[j] : j >= 1 ? avg[j - 1] : null;
      if (v != null) out.push({ time: b.time, value: v });
    }
    return { lines: [{ key: "htf", kind: "line", color: str(p, "color"), lineWidth: 2, lineStyle: "solid", points: out }] };
  },
});
