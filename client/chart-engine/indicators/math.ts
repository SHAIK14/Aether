/** Series maths shared by indicators. Every function returns an array the same length
 * as its input, with null where the window is not yet full (no invented values). */

import type { Bar, ValuePoint } from "../types";

export type Series = (number | null)[];

export function sma(values: Series, length: number): Series {
  const out: Series = [];
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v != null) {
      sum += v;
      count++;
    }
    const drop = i >= length ? values[i - length] : null;
    if (drop != null) {
      sum -= drop;
      count--;
    }
    out.push(i >= length - 1 && count === length ? sum / length : null);
  }
  return out;
}

/** Exponential average seeded with the simple average of the first `length` values. */
export function ema(values: Series, length: number, alpha = 2 / (length + 1)): Series {
  const out: Series = [];
  let prev: number | null = null;
  let seed = 0;
  let seen = 0;
  for (const v of values) {
    if (v == null) {
      out.push(prev);
      continue;
    }
    if (prev == null) {
      seed += v;
      seen++;
      if (seen === length) prev = seed / length;
      out.push(prev);
      continue;
    }
    prev = prev + alpha * (v - prev);
    out.push(prev);
  }
  return out;
}

/** Wilder's smoothing (RSI, ATR, ADX). */
export function rma(values: Series, length: number): Series {
  return ema(values, length, 1 / length);
}

export function stdev(values: Series, length: number): Series {
  const mean = sma(values, length);
  return values.map((_, i) => {
    const m = mean[i];
    if (m == null) return null;
    let acc = 0;
    for (let j = i - length + 1; j <= i; j++) acc += ((values[j] as number) - m) ** 2;
    return Math.sqrt(acc / length);
  });
}

export function highest(values: Series, length: number): Series {
  return values.map((_, i) => {
    if (i < length - 1) return null;
    let h = -Infinity;
    for (let j = i - length + 1; j <= i; j++) h = Math.max(h, values[j] ?? -Infinity);
    return Number.isFinite(h) ? h : null;
  });
}

export function lowest(values: Series, length: number): Series {
  return values.map((_, i) => {
    if (i < length - 1) return null;
    let l = Infinity;
    for (let j = i - length + 1; j <= i; j++) l = Math.min(l, values[j] ?? Infinity);
    return Number.isFinite(l) ? l : null;
  });
}

export function trueRange(bars: Bar[]): Series {
  return bars.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const pc = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  });
}

export const closes = (bars: Bar[]): Series => bars.map((b) => b.close);
export const highs = (bars: Bar[]): Series => bars.map((b) => b.high);
export const lows = (bars: Bar[]): Series => bars.map((b) => b.low);
export const volumes = (bars: Bar[]): Series => bars.map((b) => b.volume ?? 0);

export function source(bars: Bar[], kind: string): Series {
  switch (kind) {
    case "open":
      return bars.map((b) => b.open);
    case "high":
      return highs(bars);
    case "low":
      return lows(bars);
    case "hl2":
      return bars.map((b) => (b.high + b.low) / 2);
    case "hlc3":
      return bars.map((b) => (b.high + b.low + b.close) / 3);
    default:
      return closes(bars);
  }
}

export const SOURCE_OPTIONS = [
  { value: "close", label: "Close" },
  { value: "open", label: "Open" },
  { value: "high", label: "High" },
  { value: "low", label: "Low" },
  { value: "hl2", label: "(H+L)/2" },
  { value: "hlc3", label: "(H+L+C)/3" },
];

/** Pair a series with bar times, dropping nulls. */
export function points(bars: Bar[], values: Series): ValuePoint[] {
  const out: ValuePoint[] = [];
  for (let i = 0; i < bars.length; i++) {
    const v = values[i];
    if (v != null && Number.isFinite(v)) out.push({ time: bars[i].time, value: v });
  }
  return out;
}
