import type { Marker } from "../../core/renderCore";
import type { ValuePoint } from "../../types";
import { highest, lowest, highs, lows, points, rma, trueRange } from "../math";
import { num, registerIndicator, str } from "../registry";

registerIndicator({
  id: "supertrend",
  name: "Supertrend",
  placement: "overlay",
  params: [
    { key: "length", label: "ATR length", type: "number", default: 10, min: 1, max: 100 },
    { key: "mult", label: "Multiplier", type: "number", default: 3, min: 0.5, max: 10, step: 0.1 },
    { key: "signals", label: "Buy / sell marks", type: "boolean", default: true },
  ],
  label: (p) => `Supertrend ${num(p, "length")} ${num(p, "mult")}`,
  compute(bars, p, ctx) {
    const atr = rma(trueRange(bars), num(p, "length"));
    const k = num(p, "mult");
    const up: ValuePoint[] = [];
    const dn: ValuePoint[] = [];
    const markers: Marker[] = [];
    let finalUpper = 0;
    let finalLower = 0;
    let trend = 1;
    for (let i = 0; i < bars.length; i++) {
      const a = atr[i];
      if (a == null) continue;
      const b = bars[i];
      const hl2 = (b.high + b.low) / 2;
      const basicUpper = hl2 + k * a;
      const basicLower = hl2 - k * a;
      const prevClose = i > 0 ? bars[i - 1].close : b.close;
      const first = finalUpper === 0;
      finalUpper = first || basicUpper < finalUpper || prevClose > finalUpper ? basicUpper : finalUpper;
      finalLower = first || basicLower > finalLower || prevClose < finalLower ? basicLower : finalLower;
      const prevTrend = trend;
      if (trend === 1 && b.close < finalLower) trend = -1;
      else if (trend === -1 && b.close > finalUpper) trend = 1;
      // NaN is a gap: the opposite line breaks instead of joining across the flip.
      up.push({ time: b.time, value: trend === 1 ? finalLower : NaN });
      dn.push({ time: b.time, value: trend === 1 ? NaN : finalUpper });
      if (p.signals && !first && trend !== prevTrend) {
        markers.push(
          trend === 1
            ? { time: b.time, position: "below", shape: "arrowUp", color: ctx.up, text: "Buy" }
            : { time: b.time, position: "above", shape: "arrowDown", color: ctx.down, text: "Sell" }
        );
      }
    }
    return {
      lines: [
        { key: "up", kind: "line", color: ctx.up, lineWidth: 2, points: up },
        { key: "down", kind: "line", color: ctx.down, lineWidth: 2, points: dn },
      ],
      markers,
    };
  },
});

registerIndicator({
  id: "psar",
  name: "Parabolic SAR",
  placement: "overlay",
  params: [
    { key: "start", label: "Start", type: "number", default: 0.02, min: 0.001, max: 0.5, step: 0.005 },
    { key: "step", label: "Step", type: "number", default: 0.02, min: 0.001, max: 0.5, step: 0.005 },
    { key: "max", label: "Maximum", type: "number", default: 0.2, min: 0.01, max: 1, step: 0.01 },
    { key: "color", label: "Colour", type: "color", default: "#f97316" },
  ],
  label: () => "SAR",
  compute(bars, p) {
    const start = num(p, "start");
    const step = num(p, "step");
    const max = num(p, "max");
    const out: ValuePoint[] = [];
    if (bars.length < 2) return { lines: [] };
    let long = bars[1].close >= bars[0].close;
    let sar = long ? bars[0].low : bars[0].high;
    let ep = long ? bars[0].high : bars[0].low;
    let af = start;
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i];
      sar = sar + af * (ep - sar);
      if (long) {
        sar = Math.min(sar, bars[i - 1].low, bars[Math.max(0, i - 2)].low);
        if (b.low < sar) {
          long = false;
          sar = ep;
          ep = b.low;
          af = start;
        } else if (b.high > ep) {
          ep = b.high;
          af = Math.min(max, af + step);
        }
      } else {
        sar = Math.max(sar, bars[i - 1].high, bars[Math.max(0, i - 2)].high);
        if (b.high > sar) {
          long = true;
          sar = ep;
          ep = b.high;
          af = start;
        } else if (b.low < ep) {
          ep = b.low;
          af = Math.min(max, af + step);
        }
      }
      out.push({ time: b.time, value: sar });
    }
    return { lines: [{ key: "sar", kind: "line", color: str(p, "color"), lineStyle: "dotted", lineWidth: 2, points: out }] };
  },
});

registerIndicator({
  id: "ichimoku",
  name: "Ichimoku (conversion, base, spans)",
  placement: "overlay",
  params: [
    { key: "conv", label: "Conversion", type: "number", default: 9, min: 1, max: 100 },
    { key: "base", label: "Base", type: "number", default: 26, min: 1, max: 200 },
    { key: "spanB", label: "Span B", type: "number", default: 52, min: 1, max: 300 },
  ],
  label: (p) => `Ichimoku ${num(p, "conv")} ${num(p, "base")} ${num(p, "spanB")}`,
  compute(bars, p, ctx) {
    const mid = (n: number) => {
      const h = highest(highs(bars), n);
      const l = lowest(lows(bars), n);
      return h.map((v, i) => (v == null || l[i] == null ? null : (v + (l[i] as number)) / 2));
    };
    const conv = mid(num(p, "conv"));
    const base = mid(num(p, "base"));
    const spanA = conv.map((c, i) => (c == null || base[i] == null ? null : (c + (base[i] as number)) / 2));
    const spanB = mid(num(p, "spanB"));
    return {
      lines: [
        { key: "conv", kind: "line", color: "#2962ff", lineWidth: 1, points: points(bars, conv) },
        { key: "base", kind: "line", color: "#b71c1c", lineWidth: 1, points: points(bars, base) },
        { key: "spanA", kind: "line", color: ctx.up, lineWidth: 1, lineStyle: "dashed", points: points(bars, spanA) },
        { key: "spanB", kind: "line", color: ctx.down, lineWidth: 1, lineStyle: "dashed", points: points(bars, spanB) },
      ],
    };
  },
});
