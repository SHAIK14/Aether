/** Volume studies: VWAP with bands, CMF, A/D line, Chaikin oscillator, Klinger, Force
 * index, PVT, Ease of movement, Volume oscillator, Volume flow indicator (VFI), NVI,
 * Relative volume. */

import type { ValuePoint } from "../../types";
import { withAlpha } from "../../util/color";
import { ema, points, sma, stdev, volumes, type Series } from "../math";
import { clv, cumulative, periodKey, sum, zip } from "../more";
import { num, registerIndicator, str } from "../registry";

registerIndicator({
  id: "vwap",
  name: "VWAP (session, with bands)",
  placement: "overlay",
  params: [
    {
      key: "anchor",
      label: "Reset every",
      type: "select",
      default: "auto",
      options: [
        { value: "auto", label: "Auto (day intraday, month daily)" },
        { value: "day", label: "Day" },
        { value: "week", label: "Week" },
        { value: "month", label: "Month" },
        { value: "year", label: "Year" },
      ],
    },
    { key: "bands", label: "Std-dev bands", type: "number", default: 1, min: 0, max: 3, step: 0.5 },
  ],
  label: (p) => `VWAP ${str(p, "anchor")}`,
  compute(bars, p) {
    const step = bars.length > 1 ? bars[bars.length - 1].time - bars[bars.length - 2].time : 86400;
    const anchor = str(p, "anchor") === "auto" ? (step < 86400 ? "day" : "month") : str(p, "anchor");
    const mid: ValuePoint[] = [];
    const up: ValuePoint[] = [];
    const dn: ValuePoint[] = [];
    let key = NaN;
    let pv = 0;
    let vv = 0;
    let p2v = 0;
    const k = num(p, "bands");
    for (const b of bars) {
      const kk = periodKey(b.time, anchor);
      if (kk !== key) {
        key = kk;
        pv = vv = p2v = 0;
        // NaN breaks the line at each reset, like TradingView.
        mid.push({ time: b.time, value: NaN });
      }
      const tp = (b.high + b.low + b.close) / 3;
      const v = b.volume ?? 0;
      pv += tp * v;
      vv += v;
      p2v += tp * tp * v;
      if (vv <= 0) continue;
      const vw = pv / vv;
      const sd = Math.sqrt(Math.max(0, p2v / vv - vw * vw));
      if (mid[mid.length - 1]?.time === b.time) mid[mid.length - 1] = { time: b.time, value: vw };
      else mid.push({ time: b.time, value: vw });
      if (k > 0) {
        up.push({ time: b.time, value: vw + k * sd });
        dn.push({ time: b.time, value: vw - k * sd });
      }
    }
    return {
      lines: [
        { key: "v", kind: "line", color: "#2962ff", lineWidth: 2, points: mid },
        ...(k > 0
          ? [
              { key: "u", kind: "line" as const, color: "#16a34a", lineStyle: "dotted" as const, points: up },
              { key: "d", kind: "line" as const, color: "#dc2626", lineStyle: "dotted" as const, points: dn },
            ]
          : []),
      ],
    };
  },
});

registerIndicator({
  id: "cmf",
  name: "Chaikin money flow",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 20, min: 2, max: 200 }],
  guides: () => [0],
  label: (p) => `CMF ${num(p, "length")}`,
  compute(bars, p, ctx) {
    const n = num(p, "length");
    const mfv = bars.map((b) => clv(b) * (b.volume ?? 0));
    const cmf = zip(sum(mfv, n), sum(volumes(bars), n), (a, b) => (b ? a / b : 0));
    return { lines: [{ key: "c", kind: "histogram", color: ctx.up, points: cmf.flatMap((v, i) => (v == null ? [] : [{ time: bars[i].time, value: v, color: v >= 0 ? ctx.up : ctx.down }])) }] };
  },
});

registerIndicator({
  id: "adl",
  name: "Accumulation / distribution line",
  placement: "pane",
  params: [],
  label: () => "A/D",
  compute: (bars) => ({ lines: [{ key: "a", kind: "line", color: "#0891b2", points: points(bars, cumulative(bars.map((b) => clv(b) * (b.volume ?? 0)))) }] }),
});

registerIndicator({
  id: "chaikinosc",
  name: "Chaikin oscillator",
  placement: "pane",
  params: [
    { key: "fast", label: "Fast", type: "number", default: 3, min: 1, max: 50 },
    { key: "slow", label: "Slow", type: "number", default: 10, min: 2, max: 100 },
  ],
  guides: () => [0],
  label: (p) => `Chaikin osc ${num(p, "fast")} ${num(p, "slow")}`,
  compute(bars, p) {
    const ad = cumulative(bars.map((b) => clv(b) * (b.volume ?? 0)));
    return { lines: [{ key: "c", kind: "line", color: "#ec4899", points: points(bars, zip(ema(ad, num(p, "fast")), ema(ad, num(p, "slow")), (a, b) => a - b)) }] };
  },
});

registerIndicator({
  id: "klinger",
  name: "Klinger volume oscillator",
  placement: "pane",
  params: [
    { key: "fast", label: "Fast", type: "number", default: 34, min: 2, max: 100 },
    { key: "slow", label: "Slow", type: "number", default: 55, min: 2, max: 200 },
    { key: "signal", label: "Signal", type: "number", default: 13, min: 1, max: 50 },
  ],
  guides: () => [0],
  label: (p) => `Klinger ${num(p, "fast")} ${num(p, "slow")}`,
  compute(bars, p) {
    const hlc = bars.map((b) => b.high + b.low + b.close);
    const sv: Series = bars.map((b, i) => (i === 0 ? null : (hlc[i] >= hlc[i - 1] ? 1 : -1) * (b.volume ?? 0)));
    const kvo = zip(ema(sv, num(p, "fast")), ema(sv, num(p, "slow")), (a, b) => a - b);
    return {
      lines: [
        { key: "k", kind: "line", color: "#2962ff", points: points(bars, kvo) },
        { key: "s", kind: "line", color: "#f59e0b", points: points(bars, ema(kvo, num(p, "signal"))) },
      ],
    };
  },
});

registerIndicator({
  id: "force",
  name: "Force index",
  placement: "pane",
  params: [{ key: "length", label: "EMA", type: "number", default: 13, min: 1, max: 100 }],
  guides: () => [0],
  label: (p) => `Force ${num(p, "length")}`,
  compute(bars, p) {
    const f: Series = bars.map((b, i) => (i ? (b.close - bars[i - 1].close) * (b.volume ?? 0) : null));
    return { lines: [{ key: "f", kind: "line", color: "#dc2626", points: points(bars, ema(f, num(p, "length"))) }] };
  },
});

registerIndicator({
  id: "pvt",
  name: "Price volume trend",
  placement: "pane",
  params: [],
  label: () => "PVT",
  compute: (bars) => ({
    lines: [{ key: "p", kind: "line", color: "#0d9488", points: points(bars, cumulative(bars.map((b, i) => (i && bars[i - 1].close ? ((b.close - bars[i - 1].close) / bars[i - 1].close) * (b.volume ?? 0) : 0)))) }],
  }),
});

registerIndicator({
  id: "eom",
  name: "Ease of movement",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 14, min: 1, max: 100 }],
  guides: () => [0],
  label: (p) => `EOM ${num(p, "length")}`,
  compute(bars, p) {
    const e: Series = bars.map((b, i) => {
      if (!i || !b.volume || b.high === b.low) return null;
      const move = (b.high + b.low) / 2 - (bars[i - 1].high + bars[i - 1].low) / 2;
      return (move * (b.high - b.low) * 1e6) / b.volume;
    });
    return { lines: [{ key: "e", kind: "line", color: "#7c3aed", points: points(bars, sma(e, num(p, "length"))) }] };
  },
});

registerIndicator({
  id: "volosc",
  name: "Volume oscillator",
  placement: "pane",
  params: [
    { key: "fast", label: "Fast", type: "number", default: 5, min: 1, max: 50 },
    { key: "slow", label: "Slow", type: "number", default: 10, min: 2, max: 200 },
  ],
  guides: () => [0],
  label: (p) => `Vol osc ${num(p, "fast")} ${num(p, "slow")}`,
  compute(bars, p) {
    const v = volumes(bars);
    return { lines: [{ key: "o", kind: "line", color: "#0ea5e9", points: points(bars, zip(ema(v, num(p, "fast")), ema(v, num(p, "slow")), (a, b) => (b ? (100 * (a - b)) / b : 0))) }] };
  },
});

registerIndicator({
  id: "vfi",
  name: "Volume flow indicator (VFI)",
  placement: "pane",
  params: [
    { key: "length", label: "Length", type: "number", default: 130, min: 10, max: 400 },
    { key: "coef", label: "Cutoff coefficient", type: "number", default: 0.2, min: 0.05, max: 1, step: 0.05 },
    { key: "vcoef", label: "Volume cap (× average)", type: "number", default: 2.5, min: 1, max: 10, step: 0.5 },
    { key: "signal", label: "Signal", type: "number", default: 5, min: 1, max: 50 },
  ],
  guides: () => [0],
  label: (p) => `VFI ${num(p, "length")}`,
  compute(bars, p, ctx) {
    // Markos Katsanos: money flowing in only when the move beats a volatility cutoff,
    // with volume capped so one block trade can't dominate.
    const n = num(p, "length");
    const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
    const inter: Series = tp.map((v, i) => (i && tp[i - 1] > 0 && v > 0 ? Math.log(v) - Math.log(tp[i - 1]) : null));
    const vinter = stdev(inter, 30);
    const vave = sma(volumes(bars), n).map((v, i) => (i ? v : null));
    const vfiRaw: Series = bars.map((b, i) => {
      if (i === 0 || vinter[i] == null || vave[i - 1] == null || !vave[i - 1]) return null;
      const cutoff = num(p, "coef") * vinter[i]! * b.close;
      const vmax = vave[i - 1]! * num(p, "vcoef");
      const vc = Math.min(b.volume ?? 0, vmax);
      const mf = tp[i] - tp[i - 1];
      return mf > cutoff ? vc : mf < -cutoff ? -vc : 0;
    });
    const vfi = zip(sum(vfiRaw, n), vave, (a, v) => (v ? a / v : 0));
    const smooth = ema(vfi, 3);
    return {
      lines: [
        { key: "h", kind: "histogram", color: ctx.up, points: smooth.flatMap((v, i) => (v == null ? [] : [{ time: bars[i].time, value: v, color: withAlpha(v >= 0 ? ctx.up : ctx.down, 0.18) }])) },
        { key: "v", kind: "line", color: "#2962ff", lineWidth: 2, points: points(bars, smooth) },
        { key: "s", kind: "line", color: "#f59e0b", points: points(bars, ema(smooth, num(p, "signal"))) },
      ],
    };
  },
});

registerIndicator({
  id: "nvi",
  name: "Negative volume index",
  placement: "pane",
  params: [{ key: "signal", label: "Signal EMA", type: "number", default: 255, min: 10, max: 400 }],
  label: () => "NVI",
  compute(bars, p) {
    let v = 1000;
    const nvi: Series = bars.map((b, i) => {
      if (i && (b.volume ?? 0) < (bars[i - 1].volume ?? 0) && bars[i - 1].close) v *= b.close / bars[i - 1].close;
      return v;
    });
    return {
      lines: [
        { key: "n", kind: "line", color: "#2962ff", points: points(bars, nvi) },
        { key: "s", kind: "line", color: "#f59e0b", points: points(bars, ema(nvi, num(p, "signal"))) },
      ],
    };
  },
});

registerIndicator({
  id: "rvol",
  name: "Relative volume",
  placement: "pane",
  params: [{ key: "length", label: "Average of", type: "number", default: 50, min: 2, max: 400 }],
  guides: () => [1, 2],
  label: (p) => `RVOL ${num(p, "length")}`,
  compute(bars, p, ctx) {
    const avg = sma(volumes(bars), num(p, "length"));
    const pts = bars.flatMap((b, i) => {
      const a = i ? avg[i - 1] : null;
      if (!a) return [];
      const r = (b.volume ?? 0) / a;
      const up = b.close >= (bars[i - 1]?.close ?? b.open);
      return [{ time: b.time, value: r, color: r >= 2 ? (up ? ctx.up : ctx.down) : withAlpha(up ? ctx.up : ctx.down, 0.4) }];
    });
    return { lines: [{ key: "r", kind: "histogram", color: ctx.up, points: pts }] };
  },
});

