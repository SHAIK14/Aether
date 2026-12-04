/** Aether's design tokens (app/globals.css) mapped onto the engine's theme. */

import type { EngineTheme } from "@/chart-engine";

function cssVar(name: string): string {
  if (typeof window === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const LIGHT_FALLBACK: Required<Omit<EngineTheme, "fontFamily">> = {
  background: "#ffffff",
  text: "#4b5168",
  grid: "#eef0f6",
  border: "#dde1ee",
  crosshair: "#4b5168",
  up: "#087a55",
  down: "#c62c52",
  panel: "#ffffff",
  panelAlt: "#f3f5fa",
  textStrong: "#171a2b",
  textMuted: "#6b7189",
  hover: "#eceffe",
  selected: "#e4e7fb",
  accent: "#5b5ce2",
  accentText: "#ffffff",
};

export function aetherEngineTheme(): EngineTheme {
  const read = (name: string, fallback: string) => cssVar(name) || fallback;
  const f = LIGHT_FALLBACK;
  return {
    background: read("--bg-surface", f.background),
    text: read("--text-secondary", f.text),
    grid: read("--bg-hover", f.grid),
    border: read("--border", f.border),
    crosshair: read("--text-secondary", f.crosshair),
    up: read("--up", f.up),
    down: read("--down", f.down),
    panel: read("--bg-surface", f.panel),
    panelAlt: read("--bg-page", f.panelAlt),
    textStrong: read("--text-primary", f.textStrong),
    textMuted: read("--text-muted", read("--text-secondary", f.textMuted)),
    hover: read("--bg-hover", f.hover),
    selected: read("--bg-selected", f.selected),
    accent: read("--series-focus", f.accent),
    accentText: "#ffffff",
    fontFamily: typeof window === "undefined" ? undefined : getComputedStyle(document.body).fontFamily,
  };
}
