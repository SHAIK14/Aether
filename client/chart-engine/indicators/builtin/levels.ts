/** Levels and volatility: pivot points (classic, Fibonacci, Camarilla, Woodie),
 * previous period high/low/close, historical volatility, standard deviation, Williams
 * fractals. */

import type { ValuePoint } from "../../types";
import { closes, points, stdev } from "../math";
import { periodKey } from "../more";
import { num, registerIndicator, str } from "../registry";

type Levels = Record<string, number>;

function pivots(kind: string, h: number, l: number, c: number, o: number): Levels {
  const r = h - l;
  switch (kind) {
    case "fibonacci": {
      const p = (h + l + c) / 3;
      return { P: p, R1: p + 0.382 * r, R2: p + 0.618 * r, R3: p + r, S1: p - 0.382 * r, S2: p - 0.618 * r, S3: p - r };
    }
    case "camarilla":
      return { P: (h + l + c) / 3, R1: c + (r * 1.1) / 12, R2: c + (r * 1.1) / 6, R3: c + (r * 1.1) / 4, R4: c + (r * 1.1) / 2, S1: c - (r * 1.1) / 12, S2: c - (r * 1.1) / 6, S3: c - (r * 1.1) / 4, S4: c - (r * 1.1) / 2 };
    case "woodie": {
      const p = (h + l + 2 * o) / 4;
      return { P: p, R1: 2 * p - l, R2: p + r, S1: 2 * p - h, S2: p - r };
    }
    default: {
      const p = (h + l + c) / 3;
      return { P: p, R1: 2 * p - l, R2: p + r, R3: h + 2 * (p - l), S1: 2 * p - h, S2: p - r, S3: l - 2 * (h - p) };
    }
  }
}

const PERIODS = [
  { value: "auto", label: "Auto (day intraday, month daily, year weekly)" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

function autoPeriod(bars: { time: number }[], chosen: string): string {
  if (chosen !== "auto") return chosen;
  const step = bars.length > 1 ? bars[bars.length - 1].time - bars[bars.length - 2].time : 86400;
  return step < 86400 ? "day" : step < 5 * 86400 ? "month" : "year";
}

registerIndicator({
  id: "pivots",
  name: "Pivot points",
  placement: "overlay",
  params: [
    {
      key: "kind",
      label: "Type",
      type: "select",
      default: "classic",
      options: [
        { value: "classic", label: "Classic" },
        { value: "fibonacci", label: "Fibonacci" },
        { value: "camarilla", label: "Camarilla" },
        { value: "woodie", label: "Woodie" },
      ],
    },
    { key: "period", label: "From the previous", type: "select", default: "auto", options: PERIODS },
  ],
  label: (p) => `Pivots ${str(p, "kind")}`,
  compute(bars, p) {
    // Each period's levels come from the period before it, so nothing peeks ahead.
    const period = autoPeriod(bars, str(p, "period"));
    const series: Record<string, ValuePoint[]> = {};
    let key = NaN;
    let cur: { h: number; l: number; c: number; o: number } | null = null;
    let levels: Levels | null = null;
    for (const b of bars) {
      const k = periodKey(b.time, period);
      if (k !== key) {
        if (cur) levels = pivots(str(p, "kind"), cur.h, cur.l, cur.c, b.open);
        cur = { h: b.high, l: b.low, c: b.close, o: b.open };
        key = k;
        if (levels) for (const name of Object.keys(levels)) (series[name] ??= []).push({ time: b.time, value: NaN });
      } else if (cur) {
        cur.h = Math.max(cur.h, b.high);
        cur.l = Math.min(cur.l, b.low);
        cur.c = b.close;
      }
      if (levels) for (const [name, v] of Object.entries(levels)) {
        const arr = (series[name] ??= []);
        if (arr[arr.length - 1]?.time === b.time) arr[arr.length - 1] = { time: b.time, value: v };
        else arr.push({ time: b.time, value: v });
      }
    }
    const color = (name: string) => (name === "P" ? "#f59e0b" : name.startsWith("R") ? "#ef4444" : "#22c55e");
    return { lines: Object.entries(series).map(([name, pts]) => ({ key: name, kind: "line" as const, color: color(name), lineStyle: name === "P" ? ("solid" as const) : ("dashed" as const), points: pts })) };
  },
});

registerIndicator({
  id: "prevhlc",
  name: "Previous period high / low / close",
  placement: "overlay",
  params: [{ key: "period", label: "Period", type: "select", default: "auto", options: PERIODS }],
  label: (p) => `Prev ${str(p, "period")} H/L/C`,
  compute(bars, p) {
    const period = autoPeriod(bars, str(p, "period"));
    const out: Record<"h" | "l" | "c", ValuePoint[]> = { h: [], l: [], c: [] };
    let key = NaN;
    let cur: { h: number; l: number; c: number } | null = null;
    let prev: { h: number; l: number; c: number } | null = null;
    for (const b of bars) {
      const k = periodKey(b.time, period);
      if (k !== key) {
        prev = cur;
        cur = { h: b.high, l: b.low, c: b.close };
        key = k;
        for (const s of Object.values(out)) s.push({ time: b.time, value: NaN });
      } else if (cur) {
        cur.h = Math.max(cur.h, b.high);
        cur.l = Math.min(cur.l, b.low);
        cur.c = b.close;
      }
      if (prev) for (const name of ["h", "l", "c"] as const) {
        const arr = out[name];
        if (arr[arr.length - 1]?.time === b.time) arr[arr.length - 1] = { time: b.time, value: prev[name] };
        else arr.push({ time: b.time, value: prev[name] });
      }
    }
    return {
      lines: [
        { key: "h", kind: "line", color: "#16a34a", lineStyle: "dashed", points: out.h },
        { key: "l", kind: "line", color: "#dc2626", lineStyle: "dashed", points: out.l },
        { key: "c", kind: "line", color: "#64748b", lineStyle: "dotted", points: out.c },
      ],
    };
  },
});

registerIndicator({
  id: "hv",
  name: "Historical volatility",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 20, min: 2, max: 252 }],
  label: (p) => `HV ${num(p, "length")}`,
  compute(bars, p) {
    const c = closes(bars);
    const lr = c.map((v, i) => (i && v != null && c[i - 1] ? Math.log(v / c[i - 1]!) : null));
    const step = bars.length > 1 ? bars[bars.length - 1].time - bars[bars.length - 2].time : 86400;
    const perYear = step >= 25 * 86400 ? 12 : step >= 5 * 86400 ? 52 : step >= 86400 ? 252 : 252 * Math.round((6.25 * 3600) / step);
    const hv = stdev(lr, num(p, "length")).map((v) => (v == null ? null : v * Math.sqrt(perYear) * 100));
    return { lines: [{ key: "hv", kind: "line", color: "#f97316", points: points(bars, hv) }] };
  },
});

registerIndicator({
  id: "stdev",
  name: "Standard deviation",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 20, min: 2, max: 400 }],
  label: (p) => `StdDev ${num(p, "length")}`,
  compute: (bars, p) => ({ lines: [{ key: "s", kind: "line", color: "#8b5cf6", points: points(bars, stdev(closes(bars), num(p, "length"))) }] }),
});

registerIndicator({
  id: "fractals",
  name: "Williams fractals",
  placement: "overlay",
  params: [{ key: "n", label: "Bars each side", type: "number", default: 2, min: 1, max: 10 }],
  label: (p) => `Fractals ${num(p, "n")}`,
  compute(bars, p, ctx) {
    const n = num(p, "n");
    const markers = [];
    for (let i = n; i < bars.length - n; i++) {
      let top = true;
      let bot = true;
      for (let j = i - n; j <= i + n; j++) {
        if (j === i) continue;
        if (bars[j].high >= bars[i].high) top = false;
        if (bars[j].low <= bars[i].low) bot = false;
      }
      if (top) markers.push({ time: bars[i].time, position: "above" as const, shape: "arrowDown" as const, color: ctx.down });
      if (bot) markers.push({ time: bars[i].time, position: "below" as const, shape: "arrowUp" as const, color: ctx.up });
    }
    return { lines: [], markers };
  },
});
