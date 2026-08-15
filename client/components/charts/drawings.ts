/** Trendlines and horizontal rays, drawn by clicking on the chart.
 * Persisted per-symbol (a trendline drawn on RELIANCE has no meaning on
 * TCS) under its own localStorage key, same pattern as chartSettings.ts. */

export type DrawingPoint = { time: number; price: number };

export type Drawing =
  | { id: string; kind: "trendline"; color: string; points: [DrawingPoint, DrawingPoint] }
  | { id: string; kind: "hline"; color: string; price: number };

const KEY_PREFIX = "aether-drawings-";

export function loadDrawings(symbol: string): Drawing[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + symbol);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDrawings(symbol: string, drawings: Drawing[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY_PREFIX + symbol, JSON.stringify(drawings));
}

export function newDrawingId(): string {
  return `draw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
