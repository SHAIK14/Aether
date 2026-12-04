/** Price-only charts: Renko bricks and range bars. Time drops out: a new brick or bar
 * appears only when price travels a set distance. Each one is stamped with the time of
 * the source bar that completed it (plus a second per extra brick on the same bar, so
 * times stay unique for the chart). */

import type { Bar } from "../types";

/** Keep times strictly increasing (many bricks can come from one source bar). */
function uniqueTimes(out: Bar[]): Bar[] {
  for (let i = 1; i < out.length; i++) if (out[i].time <= out[i - 1].time) out[i] = { ...out[i], time: out[i - 1].time + 1 };
  return out;
}

/** A "nice" box size: ATR(14) of the latest bars, rounded to 1/2/2.5/5 × 10^k. */
export function autoBox(bars: Bar[], length = 14): number {
  if (bars.length < 2) return 1;
  const from = Math.max(1, bars.length - length);
  let sum = 0;
  for (let i = from; i < bars.length; i++) {
    const b = bars[i];
    const pc = bars[i - 1].close;
    sum += Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  }
  const atr = sum / (bars.length - from);
  if (!(atr > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(atr));
  const m = atr / p;
  return (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.75 ? 2.5 : m < 7.5 ? 5 : 10) * p;
}

/** Classic close-based Renko: a brick per `box` move; a reversal needs two boxes. */
export function renko(bars: Bar[], box: number): Bar[] {
  const out: Bar[] = [];
  if (!bars.length || !(box > 0)) return out;
  let level = Math.round(bars[0].close / box) * box; // last brick close
  let dir = 0; // +1 up bricks, -1 down bricks
  let vol = 0;
  for (const b of bars) {
    vol += b.volume ?? 0;
    let k = 0;
    const push = (open: number, close: number) => {
      out.push({ time: b.time + k++, open, close, high: Math.max(open, close), low: Math.min(open, close), volume: vol });
      vol = 0;
    };
    for (;;) {
      if (dir >= 0 && b.close >= level + box) {
        push(level, level + box);
        level += box;
        dir = 1;
      } else if (dir <= 0 && b.close <= level - box) {
        push(level, level - box);
        level -= box;
        dir = -1;
      } else if (dir === 1 && b.close <= level - 2 * box) {
        push(level - box, level - 2 * box);
        level -= 2 * box;
        dir = -1;
      } else if (dir === -1 && b.close >= level + 2 * box) {
        push(level + box, level + 2 * box);
        level += 2 * box;
        dir = 1;
      } else break;
    }
  }
  return uniqueTimes(out);
}

/** Range bars: each bar spans exactly `range` from high to low. Each source bar is
 * walked open → nearer extreme → other extreme → close. */
export function rangeBars(bars: Bar[], range: number): Bar[] {
  const out: Bar[] = [];
  if (!bars.length || !(range > 0)) return out;
  let cur: Bar | null = null;
  let vol = 0;
  for (const b of bars) {
    const upFirst = b.high - b.open < b.open - b.low;
    const path = upFirst ? [b.open, b.high, b.low, b.close] : [b.open, b.low, b.high, b.close];
    let k = 0;
    vol += b.volume ?? 0;
    for (const target of path) {
      if (!cur) cur = { time: b.time + k++, open: target, high: target, low: target, close: target, volume: 0 };
      let price: number = cur.close;
      while (price !== target) {
        // Move toward target, but stop where the bar would exceed its range.
        const limit = target > price ? cur.low + range : cur.high - range;
        const next = target > price ? Math.min(target, limit) : Math.max(target, limit);
        price = next;
        cur.close = price;
        cur.high = Math.max(cur.high, price);
        cur.low = Math.min(cur.low, price);
        if (cur.high - cur.low >= range - 1e-9) {
          cur.volume = vol;
          vol = 0;
          out.push(cur);
          cur = { time: b.time + k++, open: price, high: price, low: price, close: price, volume: 0 };
        }
      }
    }
  }
  if (cur && cur.high !== cur.low) {
    cur.volume = vol;
    out.push(cur); // the bar still forming
  }
  return uniqueTimes(out);
}

/** Three-line break: a new white line when the close beats the last line's high, a new
 * black line when it breaks the low of the last `n` lines (reversal), otherwise nothing. */
export function lineBreak(bars: Bar[], n = 3): Bar[] {
  const out: Bar[] = [];
  if (!bars.length) return out;
  let vol = 0;
  const ref = bars[0].close;
  for (const b of bars.slice(1)) {
    vol += b.volume ?? 0;
    const c = b.close;
    if (!out.length) {
      if (c !== ref) {
        out.push({ time: b.time, open: ref, close: c, high: Math.max(ref, c), low: Math.min(ref, c), volume: vol });
        vol = 0;
      }
      continue;
    }
    const last = out[out.length - 1];
    const up = last.close > last.open;
    const recent = out.slice(-n);
    const hi = Math.max(...recent.map((x) => x.high));
    const lo = Math.min(...recent.map((x) => x.low));
    let line: Bar | null = null;
    if (up && c > last.close) line = { time: b.time, open: last.close, close: c, high: c, low: last.close };
    else if (!up && c < last.close) line = { time: b.time, open: last.close, close: c, high: last.close, low: c };
    else if (up && c < lo) line = { time: b.time, open: last.open, close: c, high: last.open, low: c };
    else if (!up && c > hi) line = { time: b.time, open: last.open, close: c, high: c, low: last.open };
    if (line) {
      out.push({ ...line, volume: vol });
      vol = 0;
    }
  }
  return uniqueTimes(out);
}
