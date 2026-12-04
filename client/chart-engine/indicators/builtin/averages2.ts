/** More moving averages: Hull, DEMA, TEMA, zero-lag, Kaufman adaptive, ALMA,
 * volume-weighted, McGinley, least squares. */

import { SOURCE_OPTIONS, ema, points, source, sma, type Series } from "../math";
import { linreg, sum, wma, zip } from "../more";
import { num, registerIndicator, str, type Params } from "../registry";

type Def = { id: string; name: string; length: number; color: string; calc(src: Series, n: number, p: Params, vol: Series): Series };

const DEFS: Def[] = [
  {
    id: "hma",
    name: "Hull moving average",
    length: 21,
    color: "#14b8a6",
    calc: (s, n) => wma(zip(wma(s, Math.max(1, Math.round(n / 2))), wma(s, n), (a, b) => 2 * a - b), Math.max(1, Math.round(Math.sqrt(n)))),
  },
  {
    id: "dema",
    name: "Double EMA",
    length: 21,
    color: "#f97316",
    calc: (s, n) => {
      const e1 = ema(s, n);
      return zip(e1, ema(e1, n), (a, b) => 2 * a - b);
    },
  },
  {
    id: "tema",
    name: "Triple EMA",
    length: 21,
    color: "#ec4899",
    calc: (s, n) => {
      const e1 = ema(s, n);
      const e2 = ema(e1, n);
      const e3 = ema(e2, n);
      return e1.map((a, i) => (a == null || e2[i] == null || e3[i] == null ? null : 3 * a - 3 * e2[i]! + e3[i]!));
    },
  },
  {
    id: "zlema",
    name: "Zero-lag EMA",
    length: 21,
    color: "#84cc16",
    calc: (s, n) => {
      const lag = Math.floor((n - 1) / 2);
      return ema(s.map((v, i) => (v == null || i < lag || s[i - lag] == null ? null : 2 * v - s[i - lag]!)), n);
    },
  },
  {
    id: "kama",
    name: "Kaufman adaptive MA",
    length: 10,
    color: "#eab308",
    calc: (s, n) => {
      const fast = 2 / 3;
      const slow = 2 / 31;
      const out: Series = [];
      let prev: number | null = null;
      for (let i = 0; i < s.length; i++) {
        const v = s[i];
        if (v == null || i < n || s[i - n] == null) {
          out.push(prev);
          continue;
        }
        let noise = 0;
        for (let j = i - n + 1; j <= i; j++) noise += Math.abs((s[j] ?? 0) - (s[j - 1] ?? 0));
        const er = noise > 0 ? Math.abs(v - s[i - n]!) / noise : 0;
        const sc = (er * (fast - slow) + slow) ** 2;
        prev = prev == null ? v : prev + sc * (v - prev);
        out.push(prev);
      }
      return out;
    },
  },
  {
    id: "alma",
    name: "Arnaud Legoux MA",
    length: 21,
    color: "#06b6d4",
    calc: (s, n) => {
      const offset = 0.85;
      const sigma = 6;
      const m = offset * (n - 1);
      const sd = n / sigma;
      const w = Array.from({ length: n }, (_, j) => Math.exp(-((j - m) ** 2) / (2 * sd * sd)));
      const wsum = w.reduce((a, b) => a + b, 0);
      return s.map((_, i) => {
        if (i < n - 1) return null;
        let acc = 0;
        for (let j = 0; j < n; j++) {
          const v = s[i - n + 1 + j];
          if (v == null) return null;
          acc += v * w[j];
        }
        return acc / wsum;
      });
    },
  },
  {
    id: "vwma",
    name: "Volume-weighted MA",
    length: 20,
    color: "#a855f7",
    calc: (s, n, _p, vol) => zip(sum(zip(s, vol, (a, b) => a * b), n), sum(vol, n), (a, b) => (b > 0 ? a / b : NaN)),
  },
  {
    id: "mcginley",
    name: "McGinley dynamic",
    length: 14,
    color: "#0ea5e9",
    calc: (s, n) => {
      const out: Series = [];
      let md: number | null = null;
      for (const v of s) {
        if (v == null) {
          out.push(md);
          continue;
        }
        md = md == null ? v : md + (v - md) / (n * (v / md) ** 4);
        out.push(md);
      }
      return out;
    },
  },
  { id: "lsma", name: "Least squares MA", length: 25, color: "#64748b", calc: (s, n) => linreg(s, n).value },
];

for (const d of DEFS) {
  registerIndicator({
    id: d.id,
    name: d.name,
    placement: "overlay",
    params: [
      { key: "length", label: "Length", type: "number", default: d.length, min: 2, max: 500 },
      { key: "source", label: "Source", type: "select", default: "close", options: SOURCE_OPTIONS },
      { key: "color", label: "Colour", type: "color", default: d.color },
    ],
    label: (p) => `${d.id.toUpperCase()} ${num(p, "length")}`,
    compute: (bars, p) => ({
      lines: [
        {
          key: "ma",
          kind: "line",
          color: str(p, "color"),
          lineWidth: 2,
          points: points(bars, d.calc(source(bars, str(p, "source")), num(p, "length"), p, bars.map((b) => b.volume ?? 0))),
        },
      ],
    }),
  });
}

registerIndicator({
  id: "maribbon",
  name: "Moving average ribbon",
  placement: "overlay",
  params: [
    { key: "kind", label: "Type", type: "select", default: "ema", options: [{ value: "ema", label: "EMA" }, { value: "sma", label: "SMA" }] },
    { key: "start", label: "Shortest", type: "number", default: 10, min: 2, max: 200 },
    { key: "step", label: "Step", type: "number", default: 10, min: 1, max: 100 },
  ],
  label: (p) => `MA ribbon ${str(p, "kind").toUpperCase()} ${num(p, "start")}+${num(p, "step")}`,
  compute(bars, p) {
    const src = source(bars, "close");
    const f = str(p, "kind") === "sma" ? sma : ema;
    const colors = ["#22c55e", "#4ade80", "#a3e635", "#facc15", "#fb923c", "#f87171", "#e11d48", "#9f1239"];
    return {
      lines: colors.map((c, i) => ({ key: `r${i}`, kind: "line" as const, color: c, lineWidth: 1 as const, points: points(bars, f(src, num(p, "start") + i * num(p, "step"))) })),
    };
  },
});
