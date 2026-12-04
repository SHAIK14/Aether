import type { Marker } from "../../core/renderCore";
import { points, sma, volumes } from "../math";
import { num, registerIndicator, str } from "../registry";

registerIndicator({
  id: "volma",
  name: "Volume moving average",
  placement: "volume",
  params: [
    { key: "length", label: "Length", type: "number", default: 50, min: 1, max: 300 },
    { key: "color", label: "Colour", type: "color", default: "#f59e0b" },
  ],
  label: (p) => `Vol MA ${num(p, "length")}`,
  compute: (bars, p) => ({
    lines: [{ key: "ma", kind: "line", color: str(p, "color"), lineWidth: 1, points: points(bars, sma(volumes(bars), num(p, "length"))) }],
  }),
});

/** Pocket pivot (Morales & Kacher): an up day whose volume beats every down day's
 * volume in the prior `lookback` sessions. */
registerIndicator({
  id: "pocketpivot",
  name: "Pocket pivots",
  placement: "overlay",
  params: [
    { key: "lookback", label: "Look-back sessions", type: "number", default: 10, min: 3, max: 50 },
    { key: "color", label: "Colour", type: "color", default: "#7c3aed" },
  ],
  label: (p) => `Pocket pivot ${num(p, "lookback")}`,
  compute(bars, p) {
    const n = num(p, "lookback");
    const markers: Marker[] = [];
    for (let i = n + 1; i < bars.length; i++) {
      const b = bars[i];
      if (b.close <= bars[i - 1].close) continue;
      let maxDown = 0;
      for (let j = i - n; j < i; j++) if (bars[j].close < bars[j - 1].close) maxDown = Math.max(maxDown, bars[j].volume ?? 0);
      if ((b.volume ?? 0) > maxDown && maxDown > 0) markers.push({ time: b.time, position: "below", shape: "circle", color: str(p, "color") });
    }
    return { lines: [], markers };
  },
});
