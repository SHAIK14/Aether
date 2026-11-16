"use client";

import { IconCursor, IconDownload, IconHLine, IconTrendline, IconTrash } from "@/components/charts/LayoutIcons";

export type DrawMode = "none" | "trendline" | "hline";

/** Floating draw-mode toolbar: cursor (off) / trendline / horizontal ray,
 * a color swatch, a clear-all button, and PNG export. Lives on the stock
 * dossier chart and the Explore fullscreen single-chart view only -- a full
 * drawing surface doesn't fit meaningfully in scanner-grid tiles. */
export function DrawToolbar({
  mode,
  onModeChange,
  color,
  onColorChange,
  onClear,
  onExport,
  hasDrawings,
}: {
  mode: DrawMode;
  onModeChange: (m: DrawMode) => void;
  color: string;
  onColorChange: (c: string) => void;
  onClear: () => void;
  onExport: () => void;
  hasDrawings: boolean;
}) {
  const btn = (active: boolean) =>
    `ui-icon-button ${active ? "is-selected-slab" : ""}`;

  return (
    <div className="ui-panel pointer-events-auto absolute right-1 top-1 z-20 flex items-center gap-0.5 p-1 shadow-[var(--shadow-popover)]">
      <button type="button" title="Cursor (no drawing)" onClick={() => onModeChange("none")} className={btn(mode === "none")}>
        <IconCursor />
      </button>
      <button type="button" title="Trendline — click a start point, then an end point" onClick={() => onModeChange("trendline")} className={btn(mode === "trendline")}>
        <IconTrendline />
      </button>
      <button type="button" title="Horizontal ray — click a price" onClick={() => onModeChange("hline")} className={btn(mode === "hline")}>
        <IconHLine />
      </button>
      <label title="Drawing color" className="relative flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded">
        <span className="h-3.5 w-3.5 rounded-full border border-border" style={{ background: color }} />
        <input
          type="color"
          value={color}
          onChange={(e) => onColorChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
      {hasDrawings && (
        <button type="button" title="Clear all drawings" aria-label="Clear all drawings" onClick={onClear} className="ui-icon-button hover:text-down">
          <IconTrash />
        </button>
      )}
      <button type="button" title="Export chart as PNG" aria-label="Export chart as PNG" onClick={onExport} className="ui-icon-button">
        <IconDownload />
      </button>
    </div>
  );
}
