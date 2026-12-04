/** Extra series maths for the second wave of indicators. Same contract as math.ts:
 * arrays as long as the input, null where the window isn't full. */

import type { Bar } from "../types";
import { ema, sma, type Series } from "./math";

export function wma(values: Series, length: number): Series {
  const denom = (length * (length + 1)) / 2;
  return values.map((_, i) => {
    if (i < length - 1) return null;
    let acc = 0;
    for (let j = 0; j < length; j++) {
      const v = values[i - j];
      if (v == null) return null;
      acc += v * (length - j);
    }
    return acc / denom;
  });
}

export function sum(values: Series, length: number): Series {
  return sma(values, length).map((v) => (v == null ? null : v * length));
}

/** Combine two series element-wise; null if either side is null. */
export function zip(a: Series, b: Series, f: (x: number, y: number) => number): Series {
  return a.map((x, i) => {
    const y = b[i];
    return x == null || y == null ? null : f(x, y);
  });
}

export function shift(values: Series, k: number): Series {
  return values.map((_, i) => (i - k >= 0 ? values[i - k] : null));
}

/** Least-squares line over the window: value at the last bar (offset 0), and slope. */
export function linreg(values: Series, length: number): { value: Series; slope: Series } {
  const value: Series = [];
  const slope: Series = [];
  const sx = (length * (length - 1)) / 2;
  const sxx = ((length - 1) * length * (2 * length - 1)) / 6;
  for (let i = 0; i < values.length; i++) {
    if (i < length - 1) {
      value.push(null);
      slope.push(null);
      continue;
    }
    let sy = 0;
    let sxy = 0;
    let ok = true;
    for (let j = 0; j < length; j++) {
      const v = values[i - length + 1 + j];
      if (v == null) {
        ok = false;
        break;
      }
      sy += v;
      sxy += j * v;
    }
    if (!ok) {
      value.push(null);
      slope.push(null);
      continue;
    }
    const m = (length * sxy - sx * sy) / (length * sxx - sx * sx);
    const b = (sy - m * sx) / length;
    value.push(b + m * (length - 1));
    slope.push(m);
  }
  return { value, slope };
}

/** Exponential average that tolerates nulls at the start (for chained smoothing). */
export function emaN(values: Series, length: number): Series {
  return ema(values, length);
}

/** Money-flow multiplier: where the close sits in the bar's range, −1…+1. */
export function clv(b: Bar): number {
  const r = b.high - b.low;
  return r > 0 ? (2 * b.close - b.high - b.low) / r : 0;
}

export function cumulative(values: Series): Series {
  let acc = 0;
  return values.map((v) => (v == null ? acc : (acc += v)));
}

/** Calendar bucket (UTC day / ISO week / month) of a bar time, for resets. */
export function periodKey(t: number, period: string): number {
  const d = new Date(t * 1000);
  if (period === "month") return d.getUTCFullYear() * 12 + d.getUTCMonth();
  if (period === "year") return d.getUTCFullYear();
  const day = Math.floor(t / 86400);
  if (period === "week") return Math.floor((day + 3) / 7); // weeks start Monday
  return day;
}
