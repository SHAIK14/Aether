"use client";

/** Chart settings (the gear): candles, status line, scales, canvas. Applies to every
 * chart in the workspace and is saved with the layout. */

import { useState } from "react";
import { DEFAULT_STYLE, type ChartStyle, type ChartType, type EngineTheme, type ScaleMode } from "../types";
import { Dialog } from "./Menu";
import s from "./workspace.module.css";

type Tab = "symbol" | "status" | "scales" | "canvas";
const TABS: { id: Tab; label: string }[] = [
  { id: "symbol", label: "Symbol" },
  { id: "status", label: "Status line" },
  { id: "scales", label: "Scales" },
  { id: "canvas", label: "Canvas" },
];

export interface SettingsValue {
  style: ChartStyle;
  chartType: ChartType;
  scaleMode: ScaleMode;
  showVolume: boolean;
}

export function SettingsDialog({
  value,
  theme,
  onChange,
  onClose,
}: {
  value: SettingsValue;
  theme: EngineTheme;
  onChange(next: SettingsValue): void;
  onClose(): void;
}) {
  const [tab, setTab] = useState<Tab>("symbol");
  const st = value.style;
  const set = (patch: Partial<ChartStyle>) => onChange({ ...value, style: { ...st, ...patch } });
  const toggle = (label: string, key: keyof ChartStyle) => (
    <label className={s.setRow}>
      <span>{label}</span>
      <input type="checkbox" checked={Boolean(st[key])} onChange={(e) => set({ [key]: e.target.checked } as Partial<ChartStyle>)} />
    </label>
  );
  const color = (label: string, key: "upColor" | "downColor" | "background", fallback: string) => (
    <label className={s.setRow}>
      <span>{label}</span>
      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        <input type="color" className={s.colorInput} value={st[key] || fallback} onChange={(e) => set({ [key]: e.target.value })} />
        {st[key] && (
          <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => set({ [key]: undefined })}>
            Theme
          </button>
        )}
      </span>
    </label>
  );
  const choice = <T extends string>(label: string, current: T, options: { value: T; label: string }[], pick: (v: T) => void) => (
    <div className={s.setRow}>
      <span>{label}</span>
      <span style={{ display: "inline-flex", gap: 2, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {options.map((o) => (
          <button key={o.value} type="button" className={`${s.btn} ${s.btnSmall} ${current === o.value ? s.btnOn : ""}`} onClick={() => pick(o.value)}>
            {o.label}
          </button>
        ))}
      </span>
    </div>
  );

  return (
    <Dialog
      title="Chart settings"
      onClose={onClose}
      actions={
        <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => onChange({ ...value, style: DEFAULT_STYLE })}>
          Reset
        </button>
      }
    >
      <div className={s.settings}>
        <div className={s.settingsTabs}>
          {TABS.map((t) => (
            <button key={t.id} type="button" className={`${s.menuItem} ${tab === t.id ? s.menuItemActive : ""}`} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className={s.settingsBody}>
          {tab === "symbol" && (
            <>
              {choice<ChartType>(
                "Chart type",
                value.chartType,
                [
                  { value: "candle", label: "Candles" },
                  { value: "hollow", label: "Hollow" },
                  { value: "heikin", label: "Heikin Ashi" },
                  { value: "bar", label: "Bars" },
                  { value: "line", label: "Line" },
                  { value: "area", label: "Area" },
                  { value: "renko", label: "Renko" },
                  { value: "range", label: "Range" },
                  { value: "linebreak", label: "Line break" },
                  { value: "baseline", label: "Baseline" },
                  { value: "columns", label: "Columns" },
                  { value: "stepline", label: "Step" },
                ],
                (chartType) => onChange({ ...value, chartType })
              )}
              {color("Up colour", "upColor", theme.up)}
              {color("Down colour", "downColor", theme.down)}
              {toggle("Candle borders", "borders")}
              {toggle("Wicks", "wicks")}
              <label className={s.setRow}>
                <span>Volume</span>
                <input type="checkbox" checked={value.showVolume} onChange={(e) => onChange({ ...value, showVolume: e.target.checked })} />
              </label>
            </>
          )}
          {tab === "status" && (
            <>
              {toggle("Open, high, low, close", "legendOhlc")}
              {toggle("Indicator values", "legendIndicators")}
              {toggle("Events popup on hover", "eventPopup")}
            </>
          )}
          {tab === "scales" && (
            <>
              {choice<ScaleMode>(
                "Price scale",
                value.scaleMode,
                [
                  { value: "linear", label: "Regular" },
                  { value: "log", label: "Logarithmic" },
                  { value: "percent", label: "Percent" },
                  { value: "indexed", label: "Indexed to 100" },
                ],
                (scaleMode) => onChange({ ...value, scaleMode })
              )}
              {toggle("Last price line", "lastPriceLine")}
            </>
          )}
          {tab === "canvas" && (
            <>
              {color("Background", "background", theme.background)}
              {toggle("Vertical grid lines", "gridVertical")}
              {toggle("Horizontal grid lines", "gridHorizontal")}
              {toggle("Crosshair snaps to close", "crosshairMagnet")}
              <label className={s.setRow}>
                <span>Bar spacing ({st.barSpacing}px)</span>
                <input type="range" min={2} max={20} value={st.barSpacing} onChange={(e) => set({ barSpacing: Number(e.target.value) })} />
              </label>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
