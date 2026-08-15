"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import {
  DEFAULT_CHART_SETTINGS,
  loadChartSettings,
  newIndicatorId,
  saveChartSettings,
  type ChartSettings,
  type ChartType,
  type IndicatorSlot,
} from "@/components/charts/chartSettings";
import type { IndicatorType } from "@/components/charts/indicatorMath";

const PALETTE = ["#2f6fed", "#7a828c", "#0f8a6b", "#c9a227", "#b23fd1", "#e08a1a", "#3fa9d1", "#d1477a"];
const CHART_TYPES: ChartType[] = ["Candles", "Bar", "Area", "Line"];
const RANGE_OPTIONS = [
  { sessions: 90, label: "3M" },
  { sessions: 180, label: "6M" },
  { sessions: 252, label: "1Y" },
  { sessions: 756, label: "3Y" },
];
const COLS_OPTIONS: (1 | 2 | 4)[] = [1, 2, 4];

const BOOL_ROWS: { key: keyof ChartSettings; label: string; hint: string }[] = [
  { key: "volume", label: "Volume pane", hint: "Histogram below price, colored by day's direction" },
  { key: "week52Lines", label: "52-week high/low lines", hint: "Dotted horizontal lines at the trailing 52W range" },
  { key: "hoverTooltip", label: "Hover OHLCV tooltip", hint: "Small O/H/L/C/V readout while you hover" },
];

const MARKER_ROWS: { key: keyof ChartSettings; label: string; hint: string; color: string }[] = [
  { key: "markerPocketPivot", label: "Pocket Pivot", hint: "Kacher & Morales — up-day volume beats the last 10 down-days", color: "#7a5cff" },
  { key: "markerGapUp", label: "Buyable Gap-Up", hint: "Kacher & Morales — gap ≥0.75× ATR14, holds the gap", color: "#e08a1a" },
  { key: "markerStage2", label: "Stage 1→2 breakout", hint: "Crossed above SMA50/150/200 with volume expansion", color: "var(--up)" },
  { key: "markerEarnings", label: "Earnings", hint: "Real NSE broadcast dates — the day results were actually reported", color: "#2f6fed" },
  {
    key: "markerCorpAction",
    label: "Splits / bonus / rights / dividends",
    hint: "Prices are already adjusted for these, so it's a record of what happened, not a price-gap explanation",
    color: "#8a8f98",
  },
];

const CANVAS_ROWS: { key: keyof ChartSettings; label: string; hint: string }[] = [
  { key: "gridVertical", label: "Vertical grid lines", hint: "Faint columns at each time tick" },
  { key: "gridHorizontal", label: "Horizontal grid lines", hint: "Faint rows at each price tick" },
  { key: "crosshairHorizontal", label: "Crosshair horizontal line", hint: "A guide line across the chart following your cursor on hover" },
];

function ColorField({
  label,
  value,
  fallback,
  onChange,
  onReset,
}: {
  label: string;
  value: string;
  fallback: string;
  onChange: (v: string) => void;
  onReset: () => void;
}) {
  return (
    <label className="flex items-center justify-between text-[13px]">
      {label}
      <span className="flex items-center gap-2">
        <input
          type="color"
          value={value || fallback}
          onChange={(e) => onChange(e.target.value)}
          className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent"
        />
        {value && (
          <button type="button" onClick={onReset} className="text-[11px] text-muted hover:text-primary">
            Reset
          </button>
        )}
      </span>
    </label>
  );
}

export default function ChartSettingsPage() {
  const router = useRouter();
  const [settings, setSettings] = useState<ChartSettings>(DEFAULT_CHART_SETTINGS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSettings(loadChartSettings());
    setReady(true);
  }, []);

  function update<K extends keyof ChartSettings>(key: K, value: ChartSettings[K]) {
    const next = { ...settings, [key]: value };
    setSettings(next);
    saveChartSettings(next);
  }

  function updateIndicator(id: string, patch: Partial<IndicatorSlot>) {
    update(
      "indicators",
      settings.indicators.map((ind) => (ind.id === id ? { ...ind, ...patch } : ind))
    );
  }

  function addIndicator() {
    const color = PALETTE[settings.indicators.length % PALETTE.length];
    update("indicators", [...settings.indicators, { id: newIndicatorId(), type: "SMA", length: 20, color, visible: true }]);
  }

  function removeIndicator(id: string) {
    update("indicators", settings.indicators.filter((ind) => ind.id !== id));
  }

  function resetDefaults() {
    setSettings(DEFAULT_CHART_SETTINGS);
    saveChartSettings(DEFAULT_CHART_SETTINGS);
  }

  if (!ready) return null;

  return (
    <AppShell dense>
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? router.back() : router.push("/scan"))}
        className="mb-3 flex items-center gap-1 text-[12px] font-semibold text-secondary hover:text-primary"
      >
        ← Back
      </button>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">Chart type &amp; range</h2>
          <div className="flex flex-col gap-3">
            <label className="flex items-center justify-between text-[13px]">
              Chart type
              <select
                value={settings.chartType}
                onChange={(e) => update("chartType", e.target.value as ChartType)}
                className="rounded border border-border bg-page px-2 py-1 font-data text-[12px]"
              >
                {CHART_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center justify-between text-[13px]">
              Default date range
              <select
                value={settings.defaultSessions}
                onChange={(e) => update("defaultSessions", parseInt(e.target.value, 10))}
                className="rounded border border-border bg-page px-2 py-1 font-data text-[12px]"
              >
                {RANGE_OPTIONS.map((r) => (
                  <option key={r.sessions} value={r.sessions}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center justify-between text-[13px]">
              Default chart layout (scanner/Fullscreen)
              <span className="flex overflow-hidden rounded-md border border-border">
                {COLS_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => update("defaultCols", c)}
                    className="px-2.5 py-1 font-data text-[12px] font-semibold"
                    style={{
                      background: settings.defaultCols === c ? "var(--accent)" : "transparent",
                      color: settings.defaultCols === c ? "var(--accent-ink)" : "var(--text-secondary)",
                    }}
                  >
                    {c}
                  </button>
                ))}
              </span>
            </label>
            <p className="text-[11px] text-muted">
              Interval / intraday timeframes aren't available — the app is EOD (one bar per day), not a live intraday feed.
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">Price scale</h2>
          <label className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 hover:bg-hover">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={settings.priceScaleLog}
              onChange={(e) => update("priceScaleLog", e.target.checked)}
            />
            <span>
              <span className="block text-[13px] font-medium">Logarithmic scale</span>
              <span className="block text-[11px] text-muted">Equal % moves take equal vertical space — useful for wide-range stocks</span>
            </span>
          </label>
        </section>

        <section className="rounded-xl border border-border bg-surface p-3 lg:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">Indicators</h2>
            <button
              type="button"
              onClick={addIndicator}
              className="rounded-md px-2 py-1 text-[11px] font-semibold"
              style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
            >
              + Add indicator
            </button>
          </div>
          <p className="mb-2 text-[11px] text-muted">
            Any moving average, any length, any color — computed from the same price series the chart already loads.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {settings.indicators.length === 0 && <p className="text-[12px] text-muted">No indicators — add one above.</p>}
            {settings.indicators.map((ind) => (
              <div key={ind.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
                <input
                  type="checkbox"
                  checked={ind.visible}
                  onChange={(e) => updateIndicator(ind.id, { visible: e.target.checked })}
                  title="Show on chart"
                />
                <select
                  value={ind.type}
                  onChange={(e) => updateIndicator(ind.id, { type: e.target.value as IndicatorType })}
                  className="rounded border border-border bg-page px-1.5 py-1 font-data text-[12px]"
                >
                  <option value="SMA">SMA</option>
                  <option value="EMA">EMA</option>
                </select>
                <input
                  type="number"
                  min={2}
                  max={400}
                  value={ind.length}
                  onChange={(e) => updateIndicator(ind.id, { length: Math.max(2, Math.min(400, parseInt(e.target.value, 10) || 2)) })}
                  className="w-16 rounded border border-border bg-page px-1.5 py-1 font-data text-[12px]"
                  title="Period (sessions)"
                />
                <input
                  type="color"
                  value={ind.color}
                  onChange={(e) => updateIndicator(ind.id, { color: e.target.value })}
                  className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent"
                  title="Line color"
                />
                <button
                  type="button"
                  onClick={() => removeIndicator(ind.id)}
                  className="ml-auto text-[11px] text-muted hover:text-down"
                  title="Remove"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">Markers</h2>
          <div className="flex flex-col gap-1.5">
            {MARKER_ROWS.map((row) => (
              <label key={row.key} className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 hover:bg-hover">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(settings[row.key])}
                  onChange={(e) => update(row.key, e.target.checked as ChartSettings[typeof row.key])}
                />
                <span>
                  <span className="flex items-center gap-1.5 text-[13px] font-medium">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: row.color }} />
                    {row.label}
                  </span>
                  <span className="block text-[11px] text-muted">{row.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">Overlays</h2>
          <div className="flex flex-col gap-1.5">
            {BOOL_ROWS.map((row) => (
              <label key={row.key} className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 hover:bg-hover">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(settings[row.key])}
                  onChange={(e) => update(row.key, e.target.checked as ChartSettings[typeof row.key])}
                />
                <span>
                  <span className="block text-[13px] font-medium">{row.label}</span>
                  <span className="block text-[11px] text-muted">{row.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">Candles</h2>
          <div className="flex flex-col gap-2">
            <p className="text-[11px] font-semibold text-secondary">Body</p>
            <ColorField label="Up" value={settings.upColor} fallback="#0f8a4b" onChange={(v) => update("upColor", v)} onReset={() => update("upColor", "")} />
            <ColorField label="Down" value={settings.downColor} fallback="#c9143a" onChange={(v) => update("downColor", v)} onReset={() => update("downColor", "")} />
            <p className="mt-1 text-[11px] font-semibold text-secondary">Border</p>
            <ColorField label="Up" value={settings.borderUpColor} fallback={settings.upColor || "#0f8a4b"} onChange={(v) => update("borderUpColor", v)} onReset={() => update("borderUpColor", "")} />
            <ColorField label="Down" value={settings.borderDownColor} fallback={settings.downColor || "#c9143a"} onChange={(v) => update("borderDownColor", v)} onReset={() => update("borderDownColor", "")} />
            <p className="mt-1 text-[11px] font-semibold text-secondary">Wick</p>
            <ColorField label="Up" value={settings.wickUpColor} fallback={settings.upColor || "#0f8a4b"} onChange={(v) => update("wickUpColor", v)} onReset={() => update("wickUpColor", "")} />
            <ColorField label="Down" value={settings.wickDownColor} fallback={settings.downColor || "#c9143a"} onChange={(v) => update("wickDownColor", v)} onReset={() => update("wickDownColor", "")} />
            <p className="text-[11px] text-muted">Empty/reset uses the app's theme colors (changes with Light/Dark).</p>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">Volume colors</h2>
          <div className="flex flex-col gap-2">
            <ColorField label="Up" value={settings.volumeUpColor} fallback={settings.upColor || "#0f8a4b"} onChange={(v) => update("volumeUpColor", v)} onReset={() => update("volumeUpColor", "")} />
            <ColorField label="Down" value={settings.volumeDownColor} fallback={settings.downColor || "#c9143a"} onChange={(v) => update("volumeDownColor", v)} onReset={() => update("volumeDownColor", "")} />
            <p className="text-[11px] text-muted">
              Independent from candle colors — defaults to matching them. Only applies when Volume scheme above is
              set to Simple up/down.
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">Canvas</h2>
          <div className="flex flex-col gap-1.5">
            {CANVAS_ROWS.map((row) => (
              <label key={row.key} className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 hover:bg-hover">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(settings[row.key])}
                  onChange={(e) => update(row.key, e.target.checked as ChartSettings[typeof row.key])}
                />
                <span>
                  <span className="block text-[13px] font-medium">{row.label}</span>
                  <span className="block text-[11px] text-muted">{row.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">Candle spacing</h2>
          <label className="flex flex-col gap-1.5 text-[13px]">
            Right-side gap: {settings.rightOffset} bar{settings.rightOffset === 1 ? "" : "s"}
            <input
              type="range"
              min={0}
              max={15}
              value={settings.rightOffset}
              onChange={(e) => update("rightOffset", parseInt(e.target.value, 10))}
            />
            <span className="text-[11px] text-muted">
              Empty space reserved to the right of the last candle. Lower = candles fill the chart edge-to-edge.
            </span>
          </label>
        </section>
      </div>

      <button
        type="button"
        onClick={resetDefaults}
        className="mt-3 rounded-lg border border-border px-3 py-2 text-[12px] font-semibold text-secondary hover:text-primary"
      >
        Reset all to defaults
      </button>
    </AppShell>
  );
}
