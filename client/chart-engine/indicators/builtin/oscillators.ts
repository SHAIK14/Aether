import { closes, ema, highest, highs, lowest, lows, points, rma, sma, source, trueRange, volumes, SOURCE_OPTIONS, type Series } from "../math";
import { withAlpha } from "../../util/color";
import { num, registerIndicator, str } from "../registry";

function rsiOf(values: Series, n: number): Series {
  const gain: Series = values.map((v, i) => (i === 0 || v == null || values[i - 1] == null ? (i === 0 ? null : 0) : Math.max(0, v - (values[i - 1] as number))));
  const loss: Series = values.map((v, i) => (i === 0 || v == null || values[i - 1] == null ? (i === 0 ? null : 0) : Math.max(0, (values[i - 1] as number) - v)));
  const g = rma(gain.slice(1), n);
  const l = rma(loss.slice(1), n);
  return [null, ...g.map((gv, i) => (gv == null || l[i] == null ? null : l[i] === 0 ? 100 : 100 - 100 / (1 + gv / (l[i] as number))))];
}

registerIndicator({
  id: "rsi",
  name: "Relative Strength Index (RSI)",
  placement: "pane",
  params: [
    { key: "length", label: "Length", type: "number", default: 14, min: 2, max: 100 },
    { key: "source", label: "Source", type: "select", default: "close", options: SOURCE_OPTIONS },
    { key: "color", label: "Colour", type: "color", default: "#7e57c2" },
  ],
  guides: () => [30, 50, 70],
  label: (p) => `RSI ${num(p, "length")}`,
  compute: (bars, p) => ({
    lines: [{ key: "rsi", kind: "line", color: str(p, "color"), lineWidth: 2, points: points(bars, rsiOf(source(bars, str(p, "source")), num(p, "length"))) }],
  }),
});

registerIndicator({
  id: "macd",
  name: "MACD",
  placement: "pane",
  params: [
    { key: "fast", label: "Fast", type: "number", default: 12, min: 1, max: 100 },
    { key: "slow", label: "Slow", type: "number", default: 26, min: 2, max: 200 },
    { key: "signal", label: "Signal", type: "number", default: 9, min: 1, max: 100 },
  ],
  guides: () => [0],
  label: (p) => `MACD ${num(p, "fast")} ${num(p, "slow")} ${num(p, "signal")}`,
  compute(bars, p, ctx) {
    const c = closes(bars);
    const f = ema(c, num(p, "fast"));
    const s = ema(c, num(p, "slow"));
    const macd = f.map((v, i) => (v == null || s[i] == null ? null : v - (s[i] as number)));
    const firstValid = macd.findIndex((v) => v != null);
    const sig = firstValid < 0 ? macd.map(() => null) : [...macd.slice(0, firstValid), ...ema(macd.slice(firstValid), num(p, "signal"))];
    const hist = macd.map((v, i) => (v == null || sig[i] == null ? null : v - (sig[i] as number)));
    return {
      lines: [
        {
          key: "hist",
          kind: "histogram",
          color: ctx.up,
          points: points(bars, hist).map((pt) => ({ ...pt, color: withAlpha(pt.value >= 0 ? ctx.up : ctx.down, 0.6) })),
        },
        { key: "macd", kind: "line", color: "#2962ff", lineWidth: 2, points: points(bars, macd) },
        { key: "signal", kind: "line", color: "#ff6d00", lineWidth: 1, points: points(bars, sig) },
      ],
    };
  },
});

registerIndicator({
  id: "stoch",
  name: "Stochastic",
  placement: "pane",
  params: [
    { key: "k", label: "%K length", type: "number", default: 14, min: 1, max: 100 },
    { key: "smooth", label: "%K smoothing", type: "number", default: 3, min: 1, max: 20 },
    { key: "d", label: "%D length", type: "number", default: 3, min: 1, max: 20 },
  ],
  guides: () => [20, 80],
  label: (p) => `Stoch ${num(p, "k")} ${num(p, "smooth")} ${num(p, "d")}`,
  compute(bars, p) {
    const n = num(p, "k");
    const h = highest(highs(bars), n);
    const l = lowest(lows(bars), n);
    const raw = bars.map((b, i) => (h[i] == null || l[i] == null || h[i] === l[i] ? null : (100 * (b.close - (l[i] as number))) / ((h[i] as number) - (l[i] as number))));
    const k = sma(raw, num(p, "smooth"));
    const d = sma(k, num(p, "d"));
    return {
      lines: [
        { key: "k", kind: "line", color: "#2962ff", lineWidth: 2, points: points(bars, k) },
        { key: "d", kind: "line", color: "#ff6d00", lineWidth: 1, points: points(bars, d) },
      ],
    };
  },
});

registerIndicator({
  id: "atr",
  name: "Average True Range (ATR)",
  placement: "pane",
  params: [
    { key: "length", label: "Length", type: "number", default: 14, min: 1, max: 100 },
    { key: "pct", label: "As % of price", type: "boolean", default: false },
    { key: "color", label: "Colour", type: "color", default: "#ef4444" },
  ],
  label: (p) => `ATR ${num(p, "length")}${p.pct ? " %" : ""}`,
  compute(bars, p) {
    const atr = rma(trueRange(bars), num(p, "length"));
    const vals = p.pct ? atr.map((a, i) => (a == null ? null : (100 * a) / bars[i].close)) : atr;
    return { lines: [{ key: "atr", kind: "line", color: str(p, "color"), lineWidth: 2, points: points(bars, vals) }] };
  },
});

registerIndicator({
  id: "adx",
  name: "ADX / DMI",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 14, min: 2, max: 100 }],
  guides: () => [20, 40],
  label: (p) => `ADX ${num(p, "length")}`,
  compute(bars, p, ctx) {
    const n = num(p, "length");
    const plusDm: Series = bars.map((b, i) => {
      if (i === 0) return 0;
      const up = b.high - bars[i - 1].high;
      const down = bars[i - 1].low - b.low;
      return up > down && up > 0 ? up : 0;
    });
    const minusDm: Series = bars.map((b, i) => {
      if (i === 0) return 0;
      const up = b.high - bars[i - 1].high;
      const down = bars[i - 1].low - b.low;
      return down > up && down > 0 ? down : 0;
    });
    const tr = rma(trueRange(bars), n);
    const pdi = rma(plusDm, n).map((v, i) => (v == null || !tr[i] ? null : (100 * v) / (tr[i] as number)));
    const mdi = rma(minusDm, n).map((v, i) => (v == null || !tr[i] ? null : (100 * v) / (tr[i] as number)));
    const dx = pdi.map((v, i) => (v == null || mdi[i] == null || v + (mdi[i] as number) === 0 ? null : (100 * Math.abs(v - (mdi[i] as number))) / (v + (mdi[i] as number))));
    const first = dx.findIndex((v) => v != null);
    const adx = first < 0 ? dx : [...dx.slice(0, first), ...rma(dx.slice(first), n)];
    return {
      lines: [
        { key: "adx", kind: "line", color: "#f59e0b", lineWidth: 2, points: points(bars, adx) },
        { key: "pdi", kind: "line", color: ctx.up, lineWidth: 1, points: points(bars, pdi) },
        { key: "mdi", kind: "line", color: ctx.down, lineWidth: 1, points: points(bars, mdi) },
      ],
    };
  },
});

registerIndicator({
  id: "cci",
  name: "Commodity Channel Index (CCI)",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 20, min: 2, max: 200 }],
  guides: () => [-100, 0, 100],
  label: (p) => `CCI ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const tp = source(bars, "hlc3");
    const m = sma(tp, n);
    const out = tp.map((v, i) => {
      if (m[i] == null || v == null) return null;
      let dev = 0;
      for (let j = i - n + 1; j <= i; j++) dev += Math.abs((tp[j] as number) - (m[i] as number));
      dev /= n;
      return dev === 0 ? 0 : (v - (m[i] as number)) / (0.015 * dev);
    });
    return { lines: [{ key: "cci", kind: "line", color: "#06b6d4", lineWidth: 2, points: points(bars, out) }] };
  },
});

registerIndicator({
  id: "mfi",
  name: "Money Flow Index (MFI)",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 14, min: 2, max: 100 }],
  guides: () => [20, 80],
  label: (p) => `MFI ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const tp = source(bars, "hlc3") as number[];
    const vol = volumes(bars) as number[];
    const out: Series = bars.map((_, i) => {
      if (i < n) return null;
      let pos = 0;
      let neg = 0;
      for (let j = i - n + 1; j <= i; j++) {
        const flow = tp[j] * vol[j];
        if (tp[j] > tp[j - 1]) pos += flow;
        else if (tp[j] < tp[j - 1]) neg += flow;
      }
      return neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
    });
    return { lines: [{ key: "mfi", kind: "line", color: "#10b981", lineWidth: 2, points: points(bars, out) }] };
  },
});

registerIndicator({
  id: "roc",
  name: "Rate of Change (ROC)",
  placement: "pane",
  params: [{ key: "length", label: "Length", type: "number", default: 21, min: 1, max: 300 }],
  guides: () => [0],
  label: (p) => `ROC ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const out = bars.map((b, i) => (i < n ? null : (100 * (b.close - bars[i - n].close)) / bars[i - n].close));
    return { lines: [{ key: "roc", kind: "line", color: "#3b82f6", lineWidth: 2, points: points(bars, out) }] };
  },
});

registerIndicator({
  id: "obv",
  name: "On-Balance Volume (OBV)",
  placement: "pane",
  params: [{ key: "color", label: "Colour", type: "color", default: "#64748b" }],
  label: () => "OBV",
  compute(bars, p) {
    let acc = 0;
    const out = bars.map((b, i) => {
      if (i > 0) acc += b.close > bars[i - 1].close ? (b.volume ?? 0) : b.close < bars[i - 1].close ? -(b.volume ?? 0) : 0;
      return acc;
    });
    return { lines: [{ key: "obv", kind: "line", color: str(p, "color"), lineWidth: 2, points: points(bars, out) }] };
  },
});
