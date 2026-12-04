/** Trend systems: HalfTrend, AlphaTrend, Chandelier exit, Aroon, Vortex, Choppiness,
 * TTM squeeze, linear regression channel, ZigZag. */

import type { Marker } from "../../core/renderCore";
import type { ValuePoint } from "../../types";
import { closes, highest, highs, lowest, lows, points, rma, sma, stdev, trueRange, type Series } from "../math";
import { linreg, sum, zip } from "../more";
import { num, registerIndicator } from "../registry";

const signal = (time: number, up: boolean, up_c: string, dn_c: string): Marker =>
  up ? { time, position: "below", shape: "arrowUp", color: up_c, text: "Buy" } : { time, position: "above", shape: "arrowDown", color: dn_c, text: "Sell" };

registerIndicator({
  id: "halftrend",
  name: "HalfTrend",
  placement: "overlay",
  params: [
    { key: "amplitude", label: "Amplitude", type: "number", default: 2, min: 1, max: 20 },
    { key: "dev", label: "Channel deviation", type: "number", default: 2, min: 0.5, max: 10, step: 0.5 },
    { key: "signals", label: "Buy / sell marks", type: "boolean", default: true },
  ],
  label: (p) => `HalfTrend ${num(p, "amplitude")}`,
  compute(bars, p, ctx) {
    const amp = num(p, "amplitude");
    const hh = highest(highs(bars), amp);
    const ll = lowest(lows(bars), amp);
    const highma = sma(highs(bars), amp);
    const lowma = sma(lows(bars), amp);
    const atr2 = rma(trueRange(bars), 100).map((v) => (v == null ? null : v / 2));
    const line: ValuePoint[] = [];
    const upper: ValuePoint[] = [];
    const lower: ValuePoint[] = [];
    const markers: Marker[] = [];
    let trend = 0;
    let next = 0;
    let maxLow = bars[0]?.low ?? 0;
    let minHigh = bars[0]?.high ?? 0;
    let up = 0;
    let down = 0;
    let prevTrend = 0;
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i];
      if (hh[i] == null || ll[i] == null || highma[i] == null || lowma[i] == null) continue;
      if (next === 1) {
        maxLow = Math.max(ll[i]!, maxLow);
        if (highma[i]! < maxLow && b.close < bars[i - 1].low) {
          trend = 1;
          next = 0;
          minHigh = hh[i]!;
        }
      } else {
        minHigh = Math.min(hh[i]!, minHigh);
        if (lowma[i]! > minHigh && b.close > bars[i - 1].high) {
          trend = 0;
          next = 1;
          maxLow = ll[i]!;
        }
      }
      if (trend === 0) up = prevTrend !== 0 ? down : Math.max(maxLow, up || maxLow);
      else down = prevTrend !== 1 ? up : Math.min(minHigh, down || minHigh);
      const ht = trend === 0 ? up : down;
      const color = trend === 0 ? ctx.up : ctx.down;
      line.push({ time: b.time, value: ht, color });
      const dev = atr2[i] == null ? null : num(p, "dev") * atr2[i]!;
      if (dev != null) {
        upper.push({ time: b.time, value: ht + dev });
        lower.push({ time: b.time, value: ht - dev });
      }
      if (p.signals && i > 1 && trend !== prevTrend) markers.push(signal(b.time, trend === 0, ctx.up, ctx.down));
      prevTrend = trend;
    }
    return {
      lines: [
        { key: "ht", kind: "line", color: ctx.up, lineWidth: 2, points: line },
        { key: "u", kind: "line", color: "#94a3b8", lineStyle: "dotted", points: upper },
        { key: "l", kind: "line", color: "#94a3b8", lineStyle: "dotted", points: lower },
      ],
      markers,
    };
  },
});

registerIndicator({
  id: "alphatrend",
  name: "AlphaTrend",
  placement: "overlay",
  params: [
    { key: "length", label: "Period", type: "number", default: 14, min: 2, max: 100 },
    { key: "coeff", label: "Multiplier", type: "number", default: 1, min: 0.1, max: 5, step: 0.1 },
    { key: "signals", label: "Buy / sell marks", type: "boolean", default: true },
  ],
  label: (p) => `AlphaTrend ${num(p, "length")} ${num(p, "coeff")}`,
  compute(bars, p, ctx) {
    const n = num(p, "length");
    const atr = sma(trueRange(bars), n);
    // Money flow when there is volume, RSI otherwise: decides which band the line follows.
    const hasVol = bars.some((b) => (b.volume ?? 0) > 0);
    const strength: Series = [];
    {
      const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
      for (let i = 0; i < bars.length; i++) {
        if (i < n) {
          strength.push(null);
          continue;
        }
        let pos = 0;
        let neg = 0;
        for (let j = i - n + 1; j <= i; j++) {
          const d = hasVol ? tp[j] - tp[j - 1] : bars[j].close - bars[j - 1].close;
          const w = hasVol ? tp[j] * (bars[j].volume ?? 0) : Math.abs(d);
          if (d > 0) pos += w;
          else if (d < 0) neg += w;
        }
        strength.push(pos + neg > 0 ? (100 * pos) / (pos + neg) : 50);
      }
    }
    const at: (number | null)[] = [];
    const markers: Marker[] = [];
    for (let i = 0; i < bars.length; i++) {
      const a = atr[i];
      const s = strength[i];
      const prev = at[i - 1] ?? null;
      if (a == null || s == null) {
        at.push(prev);
        continue;
      }
      const b = bars[i];
      const upT = b.low - a * num(p, "coeff");
      const dnT = b.high + a * num(p, "coeff");
      const v = s >= 50 ? (prev != null && upT < prev ? prev : upT) : prev != null && dnT > prev ? prev : dnT;
      at.push(v);
      const lag1 = at[i - 2];
      const lag0 = at[i - 1];
      if (p.signals && lag1 != null && lag0 != null && at[i - 3] != null) {
        const crossUp = v > lag1 && lag0 <= (at[i - 3] ?? lag0);
        const crossDn = v < lag1 && lag0 >= (at[i - 3] ?? lag0);
        if (crossUp && (markers.length === 0 || markers[markers.length - 1].text === "Sell")) markers.push(signal(b.time, true, ctx.up, ctx.down));
        else if (crossDn && (markers.length === 0 || markers[markers.length - 1].text === "Buy")) markers.push(signal(b.time, false, ctx.up, ctx.down));
      }
    }
    const lag2 = at.map((_, i) => (i >= 2 ? at[i - 2] : null));
    return {
      lines: [
        { key: "at", kind: "line", color: "#2962ff", lineWidth: 2, points: points(bars, at) },
        { key: "lag", kind: "line", color: "#ef4444", lineWidth: 1, points: points(bars, lag2) },
      ],
      markers,
    };
  },
});

registerIndicator({
  id: "chandelier",
  name: "Chandelier exit",
  placement: "overlay",
  params: [
    { key: "length", label: "ATR period", type: "number", default: 22, min: 2, max: 100 },
    { key: "mult", label: "Multiplier", type: "number", default: 3, min: 0.5, max: 10, step: 0.5 },
  ],
  label: (p) => `Chandelier ${num(p, "length")} ${num(p, "mult")}`,
  compute(bars, p, ctx) {
    const n = num(p, "length");
    const atr = rma(trueRange(bars), n);
    const hh = highest(highs(bars), n);
    const ll = lowest(lows(bars), n);
    const long: ValuePoint[] = [];
    const short: ValuePoint[] = [];
    const markers: Marker[] = [];
    let dir = 1;
    let ls = 0;
    let ss = 0;
    for (let i = 1; i < bars.length; i++) {
      if (atr[i] == null || hh[i] == null || ll[i] == null) continue;
      const b = bars[i];
      const prevClose = bars[i - 1].close;
      const nl = hh[i]! - num(p, "mult") * atr[i]!;
      const ns = ll[i]! + num(p, "mult") * atr[i]!;
      ls = ls && prevClose > ls ? Math.max(nl, ls) : nl;
      ss = ss && prevClose < ss ? Math.min(ns, ss) : ns;
      const prev = dir;
      dir = b.close > ss ? 1 : b.close < ls ? -1 : dir;
      long.push({ time: b.time, value: dir === 1 ? ls : NaN });
      short.push({ time: b.time, value: dir === -1 ? ss : NaN });
      if (prev !== dir) markers.push(signal(b.time, dir === 1, ctx.up, ctx.down));
    }
    return {
      lines: [
        { key: "l", kind: "line", color: ctx.up, lineStyle: "dashed", points: long },
        { key: "s", kind: "line", color: ctx.down, lineStyle: "dashed", points: short },
      ],
      markers,
    };
  },
});

registerIndicator({
  id: "aroon",
  name: "Aroon",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 14, min: 2, max: 200 }],
  guides: () => [70, 30],
  label: (p) => `Aroon ${num(p, "length")}`,
  compute(bars, p, ctx) {
    const n = num(p, "length");
    const up: Series = [];
    const dn: Series = [];
    for (let i = 0; i < bars.length; i++) {
      if (i < n) {
        up.push(null);
        dn.push(null);
        continue;
      }
      let hi = i;
      let lo = i;
      for (let j = i - n; j <= i; j++) {
        if (bars[j].high >= bars[hi].high) hi = j;
        if (bars[j].low <= bars[lo].low) lo = j;
      }
      up.push((100 * (n - (i - hi))) / n);
      dn.push((100 * (n - (i - lo))) / n);
    }
    return {
      lines: [
        { key: "up", kind: "line", color: ctx.up, points: points(bars, up) },
        { key: "dn", kind: "line", color: ctx.down, points: points(bars, dn) },
      ],
    };
  },
});

registerIndicator({
  id: "vortex",
  name: "Vortex",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 14, min: 2, max: 200 }],
  guides: () => [1],
  label: (p) => `Vortex ${num(p, "length")}`,
  compute(bars, p, ctx) {
    const n = num(p, "length");
    const vmp: Series = bars.map((b, i) => (i ? Math.abs(b.high - bars[i - 1].low) : null));
    const vmm: Series = bars.map((b, i) => (i ? Math.abs(b.low - bars[i - 1].high) : null));
    const tr = sum(trueRange(bars), n);
    return {
      lines: [
        { key: "p", kind: "line", color: ctx.up, points: points(bars, zip(sum(vmp, n), tr, (a, b) => a / b)) },
        { key: "m", kind: "line", color: ctx.down, points: points(bars, zip(sum(vmm, n), tr, (a, b) => a / b)) },
      ],
    };
  },
});

registerIndicator({
  id: "chop",
  name: "Choppiness index",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 14, min: 2, max: 200 }],
  guides: () => [61.8, 38.2],
  label: (p) => `Chop ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const s = sum(trueRange(bars), n);
    const range = zip(highest(highs(bars), n), lowest(lows(bars), n), (a, b) => a - b);
    return { lines: [{ key: "c", kind: "line", color: "#a855f7", points: points(bars, zip(s, range, (a, r) => (r > 0 ? (100 * Math.log10(a / r)) / Math.log10(n) : NaN))) }] };
  },
});

registerIndicator({
  id: "squeeze",
  name: "TTM squeeze",
  placement: "pane",
  params: [
    { key: "length", label: "Length", type: "number", default: 20, min: 5, max: 100 },
    { key: "bb", label: "Bollinger mult", type: "number", default: 2, min: 0.5, max: 4, step: 0.1 },
    { key: "kc", label: "Keltner mult", type: "number", default: 1.5, min: 0.5, max: 4, step: 0.1 },
  ],
  label: (p) => `Squeeze ${num(p, "length")}`,
  compute(bars, p, ctx) {
    const n = num(p, "length");
    const c = closes(bars);
    const basis = sma(c, n);
    const dev = stdev(c, n);
    const atr = sma(trueRange(bars), n);
    const hh = highest(highs(bars), n);
    const ll = lowest(lows(bars), n);
    const mid = basis.map((b, i) => (b == null || hh[i] == null || ll[i] == null ? null : ((hh[i]! + ll[i]!) / 2 + b) / 2));
    const mom = linreg(zip(c, mid, (a, b) => a - b), n).value;
    const hist: ValuePoint[] = [];
    const dots: ValuePoint[] = [];
    for (let i = 0; i < bars.length; i++) {
      const m = mom[i];
      if (m == null || dev[i] == null || atr[i] == null) continue;
      const prev = mom[i - 1] ?? m;
      const color = m >= 0 ? (m >= prev ? ctx.up : "#86efac") : m <= prev ? ctx.down : "#fca5a5";
      hist.push({ time: bars[i].time, value: m, color });
      const on = num(p, "bb") * dev[i]! < num(p, "kc") * atr[i]!; // bands inside Keltner = squeeze on
      dots.push({ time: bars[i].time, value: 0, color: on ? "#ef4444" : "#22c55e" });
    }
    return {
      lines: [
        { key: "h", kind: "histogram", color: ctx.up, points: hist },
        { key: "d", kind: "line", color: "#64748b", lineWidth: 3, lineStyle: "dotted", points: dots },
      ],
    };
  },
});

registerIndicator({
  id: "linregch",
  name: "Linear regression channel",
  placement: "overlay",
  params: [
    { key: "length", label: "Bars", type: "number", default: 100, min: 10, max: 1000 },
    { key: "mult", label: "Std devs", type: "number", default: 2, min: 0.5, max: 4, step: 0.5 },
  ],
  label: (p) => `LinReg ${num(p, "length")} ±${num(p, "mult")}σ`,
  compute(bars, p) {
    const n = Math.min(num(p, "length"), bars.length);
    if (n < 3) return { lines: [] };
    const seg = bars.slice(-n);
    const ys = seg.map((b) => b.close);
    const xm = (n - 1) / 2;
    const ym = ys.reduce((a, b) => a + b, 0) / n;
    let sxy = 0;
    let sxx = 0;
    ys.forEach((y, x) => {
      sxy += (x - xm) * (y - ym);
      sxx += (x - xm) ** 2;
    });
    const m = sxy / sxx;
    const fit = (x: number) => ym + m * (x - xm);
    const sd = Math.sqrt(ys.reduce((a, y, x) => a + (y - fit(x)) ** 2, 0) / n);
    const k = num(p, "mult") * sd;
    const line = (off: number) => seg.map((b, x) => ({ time: b.time, value: fit(x) + off }));
    return {
      lines: [
        { key: "mid", kind: "line", color: "#2962ff", lineWidth: 2, points: line(0) },
        { key: "up", kind: "line", color: "#ef4444", lineStyle: "dashed", points: line(k) },
        { key: "dn", kind: "line", color: "#22c55e", lineStyle: "dashed", points: line(-k) },
      ],
    };
  },
});

registerIndicator({
  id: "zigzag",
  name: "ZigZag",
  placement: "overlay",
  params: [{ key: "pct", label: "Deviation %", type: "number", default: 5, min: 0.5, max: 50, step: 0.5 }],
  label: (p) => `ZigZag ${num(p, "pct")}%`,
  compute(bars, p) {
    const dev = num(p, "pct") / 100;
    const pivots: ValuePoint[] = [];
    if (!bars.length) return { lines: [] };
    let dir = 0;
    let extIdx = 0;
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i];
      const ext = bars[extIdx];
      if (dir >= 0) {
        if (b.high >= ext.high) extIdx = i;
        else if (b.low <= ext.high * (1 - dev)) {
          pivots.push({ time: ext.time, value: ext.high });
          dir = -1;
          extIdx = i;
        }
      }
      if (dir < 0) {
        if (b.low <= bars[extIdx].low) extIdx = i;
        else if (b.high >= bars[extIdx].low * (1 + dev)) {
          pivots.push({ time: bars[extIdx].time, value: bars[extIdx].low });
          dir = 1;
          extIdx = i;
        }
      }
    }
    const last = bars[extIdx];
    pivots.push({ time: last.time, value: dir < 0 ? last.low : last.high });
    const uniq = pivots.filter((v, i) => i === 0 || v.time > pivots[i - 1].time);
    return { lines: [{ key: "z", kind: "line", color: "#f59e0b", lineWidth: 2, points: uniq }] };
  },
});
