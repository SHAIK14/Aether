/** More oscillators: Williams %R, Stochastic RSI, Ultimate, Awesome, TRIX, KST, CMO,
 * DPO, PPO, TSI, Fisher transform, Elder ray, Coppock, RVI, Momentum. */

import type { ValuePoint } from "../../types";
import { closes, ema, highest, highs, lowest, lows, points, rma, sma, type Series } from "../math";
import { shift, sum, wma, zip } from "../more";
import { num, registerIndicator } from "../registry";

const hist = (bars: { time: number }[], s: Series, up: string, dn: string): ValuePoint[] =>
  s.flatMap((v, i) => (v == null ? [] : [{ time: bars[i].time, value: v, color: v >= 0 ? up : dn }]));

function rsiOf(s: Series, n: number): Series {
  const gain = s.map((v, i) => (v == null || i === 0 || s[i - 1] == null ? null : Math.max(0, v - s[i - 1]!)));
  const loss = s.map((v, i) => (v == null || i === 0 || s[i - 1] == null ? null : Math.max(0, s[i - 1]! - v)));
  return zip(rma(gain, n), rma(loss, n), (g, l) => (l === 0 ? 100 : 100 - 100 / (1 + g / l)));
}

const roc = (s: Series, n: number) => s.map((v, i) => (v == null || i < n || !s[i - n] ? null : (100 * (v - s[i - n]!)) / s[i - n]!));

registerIndicator({
  id: "willr",
  name: "Williams %R",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 14, min: 2, max: 200 }],
  guides: () => [-20, -80],
  label: (p) => `%R ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const hh = highest(highs(bars), n);
    const ll = lowest(lows(bars), n);
    const v = bars.map((b, i) => (hh[i] == null || ll[i] == null || hh[i] === ll[i] ? null : (-100 * (hh[i]! - b.close)) / (hh[i]! - ll[i]!)));
    return { lines: [{ key: "r", kind: "line", color: "#a855f7", points: points(bars, v) }] };
  },
});

registerIndicator({
  id: "stochrsi",
  name: "Stochastic RSI",
  placement: "pane",
  params: [
    { key: "rsi", label: "RSI length", type: "number", default: 14, min: 2, max: 100 },
    { key: "stoch", label: "Stoch length", type: "number", default: 14, min: 2, max: 100 },
    { key: "k", label: "%K smoothing", type: "number", default: 3, min: 1, max: 20 },
    { key: "d", label: "%D smoothing", type: "number", default: 3, min: 1, max: 20 },
  ],
  guides: () => [80, 20],
  label: (p) => `StochRSI ${num(p, "rsi")} ${num(p, "stoch")}`,
  compute(bars, p) {
    const r = rsiOf(closes(bars), num(p, "rsi"));
    const hh = highest(r, num(p, "stoch"));
    const ll = lowest(r, num(p, "stoch"));
    const raw = r.map((v, i) => (v == null || hh[i] == null || ll[i] == null ? null : hh[i] === ll[i] ? 0 : (100 * (v - ll[i]!)) / (hh[i]! - ll[i]!)));
    const k = sma(raw, num(p, "k"));
    const d = sma(k, num(p, "d"));
    return {
      lines: [
        { key: "k", kind: "line", color: "#2962ff", points: points(bars, k) },
        { key: "d", kind: "line", color: "#f59e0b", points: points(bars, d) },
      ],
    };
  },
});

registerIndicator({
  id: "uo",
  name: "Ultimate oscillator",
  placement: "pane",
  params: [
    { key: "a", label: "Fast", type: "number", default: 7, min: 1, max: 50 },
    { key: "b", label: "Middle", type: "number", default: 14, min: 1, max: 100 },
    { key: "c", label: "Slow", type: "number", default: 28, min: 1, max: 200 },
  ],
  guides: () => [70, 30],
  label: (p) => `UO ${num(p, "a")} ${num(p, "b")} ${num(p, "c")}`,
  compute(bars, p) {
    const bp: Series = bars.map((b, i) => (i ? b.close - Math.min(b.low, bars[i - 1].close) : null));
    const tr: Series = bars.map((b, i) => (i ? Math.max(b.high, bars[i - 1].close) - Math.min(b.low, bars[i - 1].close) : null));
    const avg = (n: number) => zip(sum(bp, n), sum(tr, n), (x, y) => (y ? x / y : NaN));
    const a = avg(num(p, "a"));
    const b = avg(num(p, "b"));
    const c = avg(num(p, "c"));
    const uo = a.map((x, i) => (x == null || b[i] == null || c[i] == null ? null : (100 * (4 * x + 2 * b[i]! + c[i]!)) / 7));
    return { lines: [{ key: "uo", kind: "line", color: "#0ea5e9", points: points(bars, uo) }] };
  },
});

registerIndicator({
  id: "ao",
  name: "Awesome oscillator",
  placement: "pane",
  params: [],
  label: () => "AO",
  compute(bars, _p, ctx) {
    const mid = bars.map((b) => (b.high + b.low) / 2);
    const ao = zip(sma(mid, 5), sma(mid, 34), (a, b) => a - b);
    const pts = ao.flatMap((v, i) => (v == null ? [] : [{ time: bars[i].time, value: v, color: v >= (ao[i - 1] ?? v) ? ctx.up : ctx.down }]));
    return { lines: [{ key: "ao", kind: "histogram", color: ctx.up, points: pts }] };
  },
});

registerIndicator({
  id: "trix",
  name: "TRIX",
  placement: "pane",
  params: [
    { key: "length", label: "Length", type: "number", default: 18, min: 2, max: 100 },
    { key: "signal", label: "Signal", type: "number", default: 9, min: 1, max: 50 },
  ],
  guides: () => [0],
  label: (p) => `TRIX ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const e3 = ema(ema(ema(closes(bars), n), n), n);
    const t = e3.map((v, i) => (v == null || !e3[i - 1] ? null : (10000 * (v - e3[i - 1]!)) / e3[i - 1]!));
    return {
      lines: [
        { key: "t", kind: "line", color: "#ec4899", points: points(bars, t) },
        { key: "s", kind: "line", color: "#64748b", points: points(bars, ema(t, num(p, "signal"))) },
      ],
    };
  },
});

registerIndicator({
  id: "kst",
  name: "Know Sure Thing",
  placement: "pane",
  params: [{ key: "signal", label: "Signal", type: "number", default: 9, min: 1, max: 50 }],
  guides: () => [0],
  label: () => "KST",
  compute(bars, p) {
    const c = closes(bars);
    const parts = [
      [10, 10, 1],
      [15, 10, 2],
      [20, 10, 3],
      [30, 15, 4],
    ].map(([r, s, w]) => sma(roc(c, r), s).map((v) => (v == null ? null : v * w)));
    const kst = parts[0].map((v, i) => (parts.some((x) => x[i] == null) ? null : parts.reduce((a, x) => a + x[i]!, 0)));
    return {
      lines: [
        { key: "k", kind: "line", color: "#16a34a", points: points(bars, kst) },
        { key: "s", kind: "line", color: "#ef4444", points: points(bars, sma(kst, num(p, "signal"))) },
      ],
    };
  },
});

registerIndicator({
  id: "cmo",
  name: "Chande momentum oscillator",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 9, min: 2, max: 100 }],
  guides: () => [50, -50],
  label: (p) => `CMO ${num(p, "length")}`,
  compute(bars, p) {
    const c = closes(bars);
    const up = c.map((v, i) => (i && v != null && c[i - 1] != null ? Math.max(0, v - c[i - 1]!) : null));
    const dn = c.map((v, i) => (i && v != null && c[i - 1] != null ? Math.max(0, c[i - 1]! - v) : null));
    const n = num(p, "length");
    return { lines: [{ key: "c", kind: "line", color: "#0891b2", points: points(bars, zip(sum(up, n), sum(dn, n), (u, d) => (u + d ? (100 * (u - d)) / (u + d) : 0))) }] };
  },
});

registerIndicator({
  id: "dpo",
  name: "Detrended price oscillator",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 21, min: 2, max: 200 }],
  guides: () => [0],
  label: (p) => `DPO ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const ma = shift(sma(closes(bars), n), Math.floor(n / 2) + 1);
    return { lines: [{ key: "d", kind: "line", color: "#d97706", points: points(bars, zip(closes(bars), ma, (a, b) => a - b)) }] };
  },
});

registerIndicator({
  id: "ppo",
  name: "Percentage price oscillator",
  placement: "pane",
  params: [
    { key: "fast", label: "Fast", type: "number", default: 12, min: 2, max: 100 },
    { key: "slow", label: "Slow", type: "number", default: 26, min: 2, max: 200 },
    { key: "signal", label: "Signal", type: "number", default: 9, min: 1, max: 50 },
  ],
  guides: () => [0],
  label: (p) => `PPO ${num(p, "fast")} ${num(p, "slow")}`,
  compute(bars, p, ctx) {
    const c = closes(bars);
    const ppo = zip(ema(c, num(p, "fast")), ema(c, num(p, "slow")), (a, b) => (100 * (a - b)) / b);
    const sig = ema(ppo, num(p, "signal"));
    return {
      lines: [
        { key: "h", kind: "histogram", color: ctx.up, points: hist(bars, zip(ppo, sig, (a, b) => a - b), ctx.up, ctx.down) },
        { key: "p", kind: "line", color: "#2962ff", points: points(bars, ppo) },
        { key: "s", kind: "line", color: "#f59e0b", points: points(bars, sig) },
      ],
    };
  },
});

registerIndicator({
  id: "tsi",
  name: "True strength index",
  placement: "pane",
  params: [
    { key: "long", label: "Long", type: "number", default: 25, min: 2, max: 100 },
    { key: "short", label: "Short", type: "number", default: 13, min: 2, max: 100 },
    { key: "signal", label: "Signal", type: "number", default: 13, min: 1, max: 50 },
  ],
  guides: () => [0],
  label: (p) => `TSI ${num(p, "long")} ${num(p, "short")}`,
  compute(bars, p) {
    const c = closes(bars);
    const m = c.map((v, i) => (i && v != null && c[i - 1] != null ? v - c[i - 1]! : null));
    const ds = (s: Series) => ema(ema(s, num(p, "long")), num(p, "short"));
    const tsi = zip(ds(m), ds(m.map((v) => (v == null ? null : Math.abs(v)))), (a, b) => (b ? (100 * a) / b : 0));
    return {
      lines: [
        { key: "t", kind: "line", color: "#2962ff", points: points(bars, tsi) },
        { key: "s", kind: "line", color: "#ef4444", points: points(bars, ema(tsi, num(p, "signal"))) },
      ],
    };
  },
});

registerIndicator({
  id: "fisher",
  name: "Fisher transform",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 9, min: 2, max: 100 }],
  guides: () => [1.5, -1.5],
  label: (p) => `Fisher ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const mid = bars.map((b) => (b.high + b.low) / 2);
    const hh = highest(mid, n);
    const ll = lowest(mid, n);
    const fish: Series = [];
    let val = 0;
    let f = 0;
    for (let i = 0; i < bars.length; i++) {
      if (hh[i] == null || ll[i] == null) {
        fish.push(null);
        continue;
      }
      const r = hh[i]! - ll[i]!;
      val = 0.66 * ((r ? (mid[i] - ll[i]!) / r : 0.5) - 0.5) + 0.67 * val;
      val = Math.max(-0.999, Math.min(0.999, val));
      f = 0.5 * Math.log((1 + val) / (1 - val)) + 0.5 * f;
      fish.push(f);
    }
    return {
      lines: [
        { key: "f", kind: "line", color: "#2962ff", points: points(bars, fish) },
        { key: "t", kind: "line", color: "#f59e0b", points: points(bars, shift(fish, 1)) },
      ],
    };
  },
});

registerIndicator({
  id: "elder",
  name: "Elder ray (bull / bear power)",
  placement: "pane",
  params: [{ key: "length", label: "EMA", type: "number", default: 13, min: 2, max: 100 }],
  guides: () => [0],
  label: (p) => `Elder ray ${num(p, "length")}`,
  compute(bars, p, ctx) {
    const e = ema(closes(bars), num(p, "length"));
    return {
      lines: [
        { key: "bull", kind: "histogram", color: ctx.up, points: points(bars, zip(highs(bars), e, (a, b) => a - b)) },
        { key: "bear", kind: "line", color: ctx.down, points: points(bars, zip(lows(bars), e, (a, b) => a - b)) },
      ],
    };
  },
});

registerIndicator({
  id: "coppock",
  name: "Coppock curve",
  placement: "pane",
  params: [{ key: "wma", label: "WMA", type: "number", default: 10, min: 2, max: 50 }],
  guides: () => [0],
  label: () => "Coppock",
  compute(bars, p, ctx) {
    const c = closes(bars);
    const cc = wma(zip(roc(c, 14), roc(c, 11), (a, b) => a + b), num(p, "wma"));
    return { lines: [{ key: "c", kind: "histogram", color: ctx.up, points: hist(bars, cc, ctx.up, ctx.down) }] };
  },
});

registerIndicator({
  id: "rvi",
  name: "Relative vigor index",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 10, min: 2, max: 100 }],
  guides: () => [0],
  label: (p) => `RVI ${num(p, "length")}`,
  compute(bars, p) {
    const sw = (f: (i: number) => number): Series => bars.map((_, i) => (i < 3 ? null : (f(i) + 2 * f(i - 1) + 2 * f(i - 2) + f(i - 3)) / 6));
    const num_ = sw((i) => bars[i].close - bars[i].open);
    const den = sw((i) => bars[i].high - bars[i].low);
    const n = num(p, "length");
    const rvi = zip(sum(num_, n), sum(den, n), (a, b) => (b ? a / b : 0));
    const sig = rvi.map((_, i) => (i < 3 || rvi[i] == null || rvi[i - 3] == null ? null : (rvi[i]! + 2 * rvi[i - 1]! + 2 * rvi[i - 2]! + rvi[i - 3]!) / 6));
    return {
      lines: [
        { key: "r", kind: "line", color: "#16a34a", points: points(bars, rvi) },
        { key: "s", kind: "line", color: "#ef4444", points: points(bars, sig) },
      ],
    };
  },
});

registerIndicator({
  id: "mom",
  name: "Momentum",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 10, min: 1, max: 200 }],
  guides: () => [0],
  label: (p) => `Mom ${num(p, "length")}`,
  compute(bars, p) {
    const c = closes(bars);
    const n = num(p, "length");
    return { lines: [{ key: "m", kind: "line", color: "#2962ff", points: points(bars, c.map((v, i) => (v == null || i < n || c[i - n] == null ? null : v - c[i - n]!))) }] };
  },
});
