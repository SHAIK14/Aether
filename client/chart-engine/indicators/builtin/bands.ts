import { ema, highest, lowest, points, sma, source, stdev, trueRange, closes, highs, lows, SOURCE_OPTIONS } from "../math";
import { num, registerIndicator, str } from "../registry";

registerIndicator({
  id: "bollinger",
  name: "Bollinger Bands",
  placement: "overlay",
  params: [
    { key: "length", label: "Length", type: "number", default: 20, min: 2, max: 200 },
    { key: "mult", label: "Std dev", type: "number", default: 2, min: 0.5, max: 5, step: 0.1 },
    { key: "source", label: "Source", type: "select", default: "close", options: SOURCE_OPTIONS },
    { key: "color", label: "Colour", type: "color", default: "#0ea5e9" },
  ],
  label: (p) => `BB ${num(p, "length")} ${num(p, "mult")}`,
  compute(bars, p) {
    const src = source(bars, str(p, "source"));
    const n = num(p, "length");
    const mid = sma(src, n);
    const sd = stdev(src, n);
    const k = num(p, "mult");
    const c = str(p, "color");
    return {
      lines: [
        { key: "upper", kind: "line", color: c, points: points(bars, mid.map((m, i) => (m == null || sd[i] == null ? null : m + k * (sd[i] as number)))) },
        { key: "mid", kind: "line", color: c, lineStyle: "dashed", points: points(bars, mid) },
        { key: "lower", kind: "line", color: c, points: points(bars, mid.map((m, i) => (m == null || sd[i] == null ? null : m - k * (sd[i] as number)))) },
      ],
    };
  },
});

registerIndicator({
  id: "donchian",
  name: "Donchian Channels",
  placement: "overlay",
  params: [
    { key: "length", label: "Length", type: "number", default: 20, min: 2, max: 300 },
    { key: "color", label: "Colour", type: "color", default: "#14b8a6" },
  ],
  label: (p) => `DC ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const up = highest(highs(bars), n);
    const dn = lowest(lows(bars), n);
    const c = str(p, "color");
    return {
      lines: [
        { key: "upper", kind: "line", color: c, points: points(bars, up) },
        { key: "mid", kind: "line", color: c, lineStyle: "dotted", points: points(bars, up.map((u, i) => (u == null || dn[i] == null ? null : (u + (dn[i] as number)) / 2))) },
        { key: "lower", kind: "line", color: c, points: points(bars, dn) },
      ],
    };
  },
});

registerIndicator({
  id: "keltner",
  name: "Keltner Channels",
  placement: "overlay",
  params: [
    { key: "length", label: "Length", type: "number", default: 20, min: 2, max: 200 },
    { key: "mult", label: "ATR multiple", type: "number", default: 2, min: 0.5, max: 5, step: 0.1 },
    { key: "color", label: "Colour", type: "color", default: "#a855f7" },
  ],
  label: (p) => `KC ${num(p, "length")} ${num(p, "mult")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const mid = ema(closes(bars), n);
    const atr = ema(trueRange(bars), n);
    const k = num(p, "mult");
    const c = str(p, "color");
    const band = (sign: number) => mid.map((m, i) => (m == null || atr[i] == null ? null : m + sign * k * (atr[i] as number)));
    return {
      lines: [
        { key: "upper", kind: "line", color: c, points: points(bars, band(1)) },
        { key: "mid", kind: "line", color: c, lineStyle: "dashed", points: points(bars, mid) },
        { key: "lower", kind: "line", color: c, points: points(bars, band(-1)) },
      ],
    };
  },
});

registerIndicator({
  id: "hilo52",
  name: "52-week high / low",
  placement: "overlay",
  params: [
    { key: "length", label: "Sessions", type: "number", default: 252, min: 20, max: 1000 },
    { key: "color", label: "Colour", type: "color", default: "#64748b" },
  ],
  label: (p) => `Hi/Lo ${num(p, "length")}`,
  compute(bars, p) {
    const n = num(p, "length");
    const c = str(p, "color");
    return {
      lines: [
        { key: "high", kind: "line", color: c, lineStyle: "dashed", lineWidth: 1, points: points(bars, highest(highs(bars), n)) },
        { key: "low", kind: "line", color: c, lineStyle: "dashed", lineWidth: 1, points: points(bars, lowest(lows(bars), n)) },
      ],
    };
  },
});
