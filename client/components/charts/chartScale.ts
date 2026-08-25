import { PriceScaleMode } from "lightweight-charts";
import type { PriceScaleKind } from "@/components/charts/chartSettings";
import type { DrawingPoint } from "@/components/charts/drawings";
import type { PricePoint } from "@/lib/api";

export function toPriceScaleMode(kind: PriceScaleKind): PriceScaleMode {
  switch (kind) {
    case "log":
      return PriceScaleMode.Logarithmic;
    case "percent":
      return PriceScaleMode.Percentage;
    case "indexed100":
      return PriceScaleMode.IndexedTo100;
    default:
      return PriceScaleMode.Normal;
  }
}

function barTime(d: string): number {
  return Date.parse(`${d}T00:00:00Z`) / 1000;
}

/** Snap a drawing point onto the nearest session's open/high/low/close. */
export function snapToBar(points: PricePoint[], time: number, price: number): DrawingPoint {
  if (!points.length) return { time, price };
  let best = points[0];
  let bestD = Infinity;
  for (const p of points) {
    const d = Math.abs(barTime(p.trading_date) - time);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  const levels = [best.open, best.high, best.low, best.close].map((v) => parseFloat(v));
  let snapP = levels[3] ?? price;
  let pd = Infinity;
  for (const lv of levels) {
    if (!Number.isFinite(lv)) continue;
    const d = Math.abs(lv - price);
    if (d < pd) {
      pd = d;
      snapP = lv;
    }
  }
  return { time: barTime(best.trading_date), price: snapP };
}
