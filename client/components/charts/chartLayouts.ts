import type { IndicatorInstance } from "@/components/charts/indicatorInstances";

/** A named, saved snapshot of the current indicator set (which indicators,
 * all their settings) -- lets a user switch between e.g. "Swing setup" and
 * "Day setup" without reconfiguring every indicator by hand each time.
 * Shared across every chart surface (dossier + scanner grid) via the same
 * localStorage key the indicator instances themselves already use for
 * cross-chart consistency. */
export type ChartLayout = {
  id: string;
  name: string;
  instances: IndicatorInstance[];
};

const KEY = "aether-chart-layouts";

export function loadLayouts(): ChartLayout[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLayouts(layouts: ChartLayout[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(layouts));
}

export function newLayoutId(): string {
  return `layout_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
