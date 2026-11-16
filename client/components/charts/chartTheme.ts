// Chart colours come from the Signal Spectrum CSS tokens in app/globals.css,
// so lightweight-charts (which needs concrete colour strings, not var())
// follows the active light/dark theme. Fallbacks are the light-theme values
// and only apply before styles load (or during SSR).

export function cssVar(name: string): string {
  if (typeof window === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Fixed colors used by native color inputs and persisted chart settings.
 * Keep these as literal hex values: <input type="color"> cannot consume CSS
 * variables, and localStorage/layout exports must remain theme-independent. */
export const CHART_COLOR_PRESETS = {
  blue: "#3b82f6",
  violet: "#8b5cf6",
  amber: "#d97706",
  cyan: "#0891b2",
  teal: "#0f766e",
  green: "#16a34a",
  red: "#dc2626",
  orange: "#c2410c",
  pink: "#db2777",
  slate: "#64748b",
} as const;

export const CHART_COLOR_PICKER_PRESETS = [
  CHART_COLOR_PRESETS.blue,
  CHART_COLOR_PRESETS.slate,
  CHART_COLOR_PRESETS.teal,
  CHART_COLOR_PRESETS.amber,
  CHART_COLOR_PRESETS.violet,
  CHART_COLOR_PRESETS.orange,
  CHART_COLOR_PRESETS.cyan,
  CHART_COLOR_PRESETS.pink,
] as const;

export const DEFAULT_DRAW_COLOR = CHART_COLOR_PRESETS.amber;

const FALLBACK = {
  up: "#11713a",
  down: "#c42020",
  border: "#e5e5e5",
  quietVolume: "#d4d4d4",
  text: "#525252",
  bench: "#8a8a8a",
  focus: "#1d5fd6",
  draw: "#c2680c",
  markerPocketPivot: "#7c3aed",
  markerGapUp: "#c2680c",
  markerEarnings: "#1d5fd6",
  markerCorpAction: "#666666",
} as const;

export type ChartPalette = Record<keyof typeof FALLBACK, string>;

export function chartPalette(): ChartPalette {
  const read = (name: string, key: keyof typeof FALLBACK) => cssVar(name) || FALLBACK[key];
  return {
    up: read("--up", "up"),
    down: read("--down", "down"),
    border: read("--border", "border"),
    // "Noise" volume bars: quiet but still visible on both canvases.
    quietVolume: read("--border-strong", "quietVolume"),
    text: read("--text-secondary", "text"),
    bench: read("--series-bench", "bench"),
    focus: read("--series-focus", "focus"),
    draw: read("--series-draw", "draw"),
    markerPocketPivot: read("--marker-pocket-pivot", "markerPocketPivot"),
    markerGapUp: read("--marker-gap-up", "markerGapUp"),
    markerEarnings: read("--marker-earnings", "markerEarnings"),
    markerCorpAction: read("--marker-corp-action", "markerCorpAction"),
  };
}

/** CSS var() strings for chart legends rendered as normal DOM (no JS read needed). */
export const MARKER_CSS = {
  pocketPivot: "var(--marker-pocket-pivot)",
  gapUp: "var(--marker-gap-up)",
  earnings: "var(--marker-earnings)",
  corpAction: "var(--marker-corp-action)",
} as const;
