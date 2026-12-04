import { SOURCE_OPTIONS, ema, points, rma, sma, source, type Series } from "../math";
import { num, registerIndicator, str, type Params } from "../registry";

function wma(values: Series, length: number): Series {
  const denom = (length * (length + 1)) / 2;
  return values.map((_, i) => {
    if (i < length - 1) return null;
    let acc = 0;
    for (let j = 0; j < length; j++) {
      const v = values[i - j];
      if (v == null) return null;
      acc += v * (length - j);
    }
    return acc / denom;
  });
}

const KINDS = { sma, ema, wma, rma } as const;
type Kind = keyof typeof KINDS;

for (const kind of Object.keys(KINDS) as Kind[]) {
  const defaults: Record<Kind, { length: number; color: string; name: string }> = {
    sma: { length: 50, color: "#2962ff", name: "Moving average (simple)" },
    ema: { length: 21, color: "#f59e0b", name: "Moving average (exponential)" },
    wma: { length: 20, color: "#0891b2", name: "Moving average (weighted)" },
    rma: { length: 14, color: "#8b5cf6", name: "Moving average (Wilder)" },
  };
  const d = defaults[kind];
  registerIndicator({
    id: kind,
    name: d.name,
    placement: "overlay",
    params: [
      { key: "length", label: "Length", type: "number", default: d.length, min: 1, max: 500 },
      { key: "source", label: "Source", type: "select", default: "close", options: SOURCE_OPTIONS },
      { key: "color", label: "Colour", type: "color", default: d.color },
    ],
    label: (p: Params) => `${kind.toUpperCase()} ${num(p, "length")}`,
    compute: (bars, p) => ({
      lines: [
        {
          key: "ma",
          kind: "line",
          color: str(p, "color"),
          lineWidth: 2,
          points: points(bars, KINDS[kind](source(bars, str(p, "source")), num(p, "length"))),
        },
      ],
    }),
  });
}
