import type { CSSProperties } from "react";
import type { EngineTheme } from "../types";

/** EngineTheme → the --ce-* CSS variables the workspace styles read. Put these on any
 * container that renders workspace pieces (ChartPane, dialogs, menus). */
export function themeVars(t: EngineTheme): CSSProperties {
  return {
    ["--ce-bg" as string]: t.background,
    ["--ce-panel" as string]: t.panel ?? t.background,
    ["--ce-panel-alt" as string]: t.panelAlt ?? t.grid,
    ["--ce-text" as string]: t.text,
    ["--ce-text-strong" as string]: t.textStrong ?? t.text,
    ["--ce-muted" as string]: t.textMuted ?? t.text,
    ["--ce-border" as string]: t.border,
    ["--ce-hover" as string]: t.hover ?? t.grid,
    ["--ce-selected" as string]: t.selected ?? t.grid,
    ["--ce-accent" as string]: t.accent ?? "#2962ff",
    ["--ce-accent-text" as string]: t.accentText ?? "#ffffff",
    ["--ce-up" as string]: t.up,
    ["--ce-down" as string]: t.down,
    ["--ce-font" as string]: t.fontFamily ?? "system-ui, sans-serif",
  };
}
