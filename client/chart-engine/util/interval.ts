/** Intervals as strings: "1m", "45m", "2h", "1D", "1W", "1M". The engine builds any
 * interval the feed doesn't serve from one it does (45m from 15m, 4h from 1h, weekly
 * and monthly from daily). */

import type { Bar } from "../types";

export type Unit = "m" | "h" | "D" | "W" | "M";
export interface ParsedInterval {
  n: number;
  unit: Unit;
}

export const STANDARD_INTERVALS = ["1m", "3m", "5m", "10m", "15m", "30m", "45m", "1h", "2h", "3h", "4h", "1D", "1W", "1M"];

export function parseInterval(i: string): ParsedInterval | null {
  const m = /^(\d+)\s*(m|h|D|W|M)$/.exec(i.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 && n <= 1440 ? { n, unit: m[2] as Unit } : null;
}

/** Typed input → interval: "45" → 45m, "2h", "d" → 1D, "w" → 1W, "m"/"mo" → 1M. */
export function normalizeInterval(input: string): string | null {
  const t = input.trim();
  if (/^\d+$/.test(t)) return `${Number(t)}m`;
  if (/^(d|D)$/.test(t)) return "1D";
  if (/^(w|W)$/.test(t)) return "1W";
  if (/^(mo|M|MO)$/.test(t)) return "1M";
  const m = /^(\d+)\s*(m|min|h|H|hr|d|D|w|W|M|mo)$/.exec(t);
  if (!m) return null;
  const unit = { m: "m", min: "m", h: "h", H: "h", hr: "h", d: "D", D: "D", w: "W", W: "W", M: "M", mo: "M" }[m[2]] as Unit;
  const out = `${Number(m[1])}${unit}`;
  return parseInterval(out) ? out : null;
}

export function isIntraday(i: string): boolean {
  const p = parseInterval(i);
  return p != null && (p.unit === "m" || p.unit === "h");
}

/** Seconds per bar for minute/hour intervals. */
export function intervalSeconds(i: string): number | null {
  const p = parseInterval(i);
  if (!p) return null;
  if (p.unit === "m") return p.n * 60;
  if (p.unit === "h") return p.n * 3600;
  return null;
}

export function formatInterval(i: string): string {
  const p = parseInterval(i);
  if (!p) return i;
  if (p.unit === "D" || p.unit === "W" || p.unit === "M") return p.n === 1 ? p.unit : `${p.n}${p.unit}`;
  return `${p.n}${p.unit}`;
}

export type Plan = { source: string; resample: null | { kind: "minutes"; seconds: number } | { kind: "week" } | { kind: "month" } };

/** How to serve `interval` from the feed's intervals, or null when it can't be. */
export function planInterval(interval: string, supported: readonly string[]): Plan | null {
  if (supported.includes(interval)) return { source: interval, resample: null };
  const p = parseInterval(interval);
  if (!p) return null;
  if ((p.unit === "W" || p.unit === "M") && p.n === 1 && supported.includes("1D")) {
    return { source: "1D", resample: { kind: p.unit === "W" ? "week" : "month" } };
  }
  const want = intervalSeconds(interval);
  if (want == null) return null;
  let best: { i: string; s: number } | null = null;
  for (const s of supported) {
    const sec = intervalSeconds(s);
    if (sec && sec < want && want % sec === 0 && (!best || sec > best.s)) best = { i: s, s: sec };
  }
  return best ? { source: best.i, resample: { kind: "minutes", seconds: want } } : null;
}

const DAY = 86400;

function weekKey(t: number): number {
  const d = new Date(t * 1000);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) / 1000;
}

function monthKey(t: number): number {
  const d = new Date(t * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
}

/** Bucket start for intraday bars, anchored at the session open (09:15 for NSE). */
function minuteKey(t: number, seconds: number, sessionStart: number): number {
  const day = t - (((t % DAY) + DAY) % DAY);
  const offset = t - day - sessionStart;
  return day + sessionStart + Math.floor(offset / seconds) * seconds;
}

/** Roll bars up. Each bucket is stamped with its start (minutes) or its first bar's time (week, month). */
export function resample(bars: Bar[], plan: Plan, sessionStart = 0): Bar[] {
  const r = plan.resample;
  if (!r) return bars;
  const key = r.kind === "week" ? weekKey : r.kind === "month" ? monthKey : (t: number) => minuteKey(t, r.seconds, sessionStart);
  const out: Bar[] = [];
  let current = NaN;
  for (const b of bars) {
    const k = key(b.time);
    const last = out[out.length - 1];
    if (k !== current || !last) {
      current = k;
      out.push({ ...b, time: r.kind === "minutes" ? k : b.time });
    } else {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume = (last.volume ?? 0) + (b.volume ?? 0);
      // Order flow rolls up the same way; book totals are a snapshot, so the latest wins.
      if (b.buyVolume != null || last.buyVolume != null) last.buyVolume = (last.buyVolume ?? 0) + (b.buyVolume ?? 0);
      if (b.sellVolume != null || last.sellVolume != null) last.sellVolume = (last.sellVolume ?? 0) + (b.sellVolume ?? 0);
      if (b.bidQty != null) last.bidQty = b.bidQty;
      if (b.askQty != null) last.askQty = b.askQty;
      if (b.footprint) last.footprint = mergeFootprint(last.footprint, b.footprint);
    }
  }
  return out;
}

/** Add two footprints price by price. */
export function mergeFootprint(a: [number, number, number][] | undefined, b: [number, number, number][]): [number, number, number][] {
  const m = new Map<number, [number, number, number]>();
  for (const [p, buy, sell] of [...(a ?? []), ...b]) {
    const cur = m.get(p);
    if (cur) {
      cur[1] += buy;
      cur[2] += sell;
    } else m.set(p, [p, buy, sell]);
  }
  return [...m.values()].sort((x, y) => x[0] - y[0]);
}

/** How many source bars to fetch so the resampled chart has about `bars` bars. */
export function sourceCountBack(plan: Plan, interval: string, bars: number): number {
  const r = plan.resample;
  if (!r) return bars;
  if (r.kind === "week") return bars * 5;
  if (r.kind === "month") return bars * 21;
  const src = intervalSeconds(plan.source) ?? 60;
  return Math.ceil((bars * (intervalSeconds(interval) ?? src)) / src);
}
