/** Order flow. When the feed supplies buyVolume / sellVolume (live ticks split by the
 * tick rule: a trade above the last price is a buy, below is a sell) these studies use
 * them. Without it, each bar's volume is split by where it closed in its range and the
 * legend says "est." so an estimate never passes for the real thing. */

import type { Bar, ValuePoint } from "../../types";
import { withAlpha } from "../../util/color";
import { clv, periodKey } from "../more";
import { num, registerIndicator, str } from "../registry";

/** Real split when the feed has it, otherwise the close-location estimate. */
export function splitVolume(b: Bar): { buy: number; sell: number; real: boolean } {
  if (b.buyVolume != null && b.sellVolume != null) return { buy: b.buyVolume, sell: b.sellVolume, real: true };
  const v = b.volume ?? 0;
  const buy = (v * (1 + clv(b))) / 2;
  return { buy, sell: v - buy, real: false };
}

const anyReal = (bars: Bar[]) => bars.some((b) => b.buyVolume != null);

registerIndicator({
  id: "delta",
  name: "Volume delta (order flow)",
  placement: "pane",
  params: [],
  guides: () => [0],
  label: () => "Volume delta",
  compute(bars, _p, ctx) {
    const real = anyReal(bars);
    const pts: ValuePoint[] = bars.map((b) => {
      const s = splitVolume(b);
      const d = s.buy - s.sell;
      return { time: b.time, value: d, color: withAlpha(d >= 0 ? ctx.up : ctx.down, real && !s.real ? 0.35 : 0.85) };
    });
    return { lines: [{ key: real ? "delta" : "delta (est.)", kind: "histogram", color: ctx.up, points: pts }] };
  },
});

registerIndicator({
  id: "cvd",
  name: "Cumulative volume delta",
  placement: "pane",
  params: [
    {
      key: "reset",
      label: "Reset",
      type: "select",
      default: "auto",
      options: [
        { value: "auto", label: "Auto (daily intraday, never on daily)" },
        { value: "day", label: "Every day" },
        { value: "week", label: "Every week" },
        { value: "month", label: "Every month" },
        { value: "none", label: "Never" },
      ],
    },
  ],
  label: (p) => `CVD ${str(p, "reset")}`,
  compute(bars, p, ctx) {
    const step = bars.length > 1 ? bars[bars.length - 1].time - bars[bars.length - 2].time : 86400;
    const reset = str(p, "reset") === "auto" ? (step < 86400 ? "day" : "none") : str(p, "reset");
    let key = NaN;
    let acc = 0;
    const out: Bar[] = [];
    for (const b of bars) {
      const k = reset === "none" ? 0 : periodKey(b.time, reset);
      const open = k !== key ? 0 : acc;
      key = k;
      const s = splitVolume(b);
      acc = open + s.buy - s.sell;
      out.push({ time: b.time, open, close: acc, high: Math.max(open, acc), low: Math.min(open, acc) });
    }
    // Drawn as a line of closes plus a soft area: candles of delta read badly in a thin pane.
    return {
      lines: [
        { key: "cvd", kind: "area", color: ctx.up, points: out.map((b) => ({ time: b.time, value: b.close })) },
      ],
    };
  },
});

registerIndicator({
  id: "buysell",
  name: "Buy / sell volume",
  placement: "pane",
  params: [],
  label: () => "Buy / sell volume",
  compute(bars, _p, ctx) {
    const buy: ValuePoint[] = [];
    const sell: ValuePoint[] = [];
    for (const b of bars) {
      const s = splitVolume(b);
      buy.push({ time: b.time, value: s.buy, color: withAlpha(ctx.up, s.real ? 0.9 : 0.55) });
      sell.push({ time: b.time, value: -s.sell, color: withAlpha(ctx.down, s.real ? 0.9 : 0.55) });
    }
    return {
      lines: [
        { key: "buy", kind: "histogram", color: ctx.up, points: buy },
        { key: "sell", kind: "histogram", color: ctx.down, points: sell },
      ],
    };
  },
});

registerIndicator({
  id: "imbalance",
  name: "Order book imbalance (live)",
  placement: "pane",
  params: [{ key: "smooth", label: "Smoothing", type: "number", default: 3, min: 1, max: 50 }],
  guides: () => [0, 20, -20],
  label: () => "Book imbalance",
  compute(bars, p, ctx) {
    // (bids − asks) / (bids + asks): +100 = only buyers waiting, −100 = only sellers.
    const n = num(p, "smooth");
    const raw = bars.map((b) => (b.bidQty != null && b.askQty != null && b.bidQty + b.askQty > 0 ? (100 * (b.bidQty - b.askQty)) / (b.bidQty + b.askQty) : null));
    const pts: ValuePoint[] = [];
    let acc: number | null = null;
    raw.forEach((v, i) => {
      if (v == null) return;
      acc = acc == null ? v : acc + (2 / (n + 1)) * (v - acc);
      pts.push({ time: bars[i].time, value: acc, color: acc >= 0 ? ctx.up : ctx.down });
    });
    return { lines: [{ key: pts.length ? "imbalance" : "no live book data", kind: "histogram", color: ctx.up, points: pts }] };
  },
});

registerIndicator({
  id: "deltadiv",
  name: "Delta divergence marks",
  placement: "overlay",
  params: [{ key: "length", label: "Look-back", type: "number", default: 20, min: 5, max: 200 }],
  label: (p) => `Delta divergence ${num(p, "length")}`,
  compute(bars, p, ctx) {
    // New price high with falling cumulative delta (or the reverse): buyers/sellers fading.
    const n = num(p, "length");
    let cvd = 0;
    const c: number[] = bars.map((b) => {
      const s = splitVolume(b);
      return (cvd += s.buy - s.sell);
    });
    const markers = [];
    let last = -n;
    for (let i = n; i < bars.length; i++) {
      if (i - last < n / 2) continue;
      let hi = true;
      let lo = true;
      let cvdHi = -Infinity;
      let cvdLo = Infinity;
      for (let j = i - n; j < i; j++) {
        if (bars[j].high >= bars[i].high) hi = false;
        if (bars[j].low <= bars[i].low) lo = false;
        cvdHi = Math.max(cvdHi, c[j]);
        cvdLo = Math.min(cvdLo, c[j]);
      }
      if (hi && c[i] < cvdHi) {
        markers.push({ time: bars[i].time, position: "above" as const, shape: "arrowDown" as const, color: ctx.down, text: "Δ÷" });
        last = i;
      } else if (lo && c[i] > cvdLo) {
        markers.push({ time: bars[i].time, position: "below" as const, shape: "arrowUp" as const, color: ctx.up, text: "Δ÷" });
        last = i;
      }
    }
    return { lines: [], markers };
  },
});
