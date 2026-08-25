"use client";

import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_CHART_SETTINGS,
  newIndicatorId,
  saveChartSettings,
  type ChartSettings,
  type ChartType,
  type IndicatorSlot,
} from "@/components/charts/chartSettings";
import type { IndicatorType as MaType } from "@/components/charts/indicatorMath";
import {
  INDICATOR_LABELS,
  newIndicatorInstance,
  type IndicatorInstance,
  type IndicatorType,
} from "@/components/charts/indicatorInstances";
import { IndicatorSettingsModal } from "@/components/charts/IndicatorSettingsModal";
import { loadLayouts, newLayoutId, saveLayouts, type ChartLayout } from "@/components/charts/chartLayouts";

const TABS = [
  { id: "symbol", label: "Symbol" },
  { id: "status", label: "Status line" },
  { id: "scales", label: "Scales & lines" },
  { id: "canvas", label: "Canvas" },
  { id: "indicators", label: "Indicators" },
  { id: "events", label: "Events" },
  { id: "colors", label: "Candles" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const CHART_TYPES: ChartType[] = ["Candles", "Bar", "Area", "Line"];
const RANGE_OPTIONS = [
  { sessions: 90, label: "3M" },
  { sessions: 180, label: "6M" },
  { sessions: 252, label: "1Y" },
  { sessions: 756, label: "3Y" },
];
const PALETTE = ["#2f6fed", "#7a828c", "#0f8a6b", "#c9a227", "#b23fd1", "#e08a1a", "#3fa9d1", "#d1477a"];
const ALL_STUDY: IndicatorType[] = ["pocketPivotVolume", "alphaOutperform", "epsTable", "rsi", "macd", "bollinger"];

const MARKER_ROWS: { key: keyof ChartSettings; label: string; hint: string; color: string }[] = [
  { key: "markerPocketPivot", label: "Pocket Pivot", hint: "Up-day volume beats the last N down-days", color: "#7a5cff" },
  { key: "markerGapUp", label: "Buyable Gap-Up", hint: "Gap ≥0.75× ATR14, holds the gap", color: "#e08a1a" },
  { key: "markerStage2", label: "Stage 1→2 breakout", hint: "Crossed SMA50/150/200 on volume", color: "var(--up)" },
  { key: "markerEarnings", label: "Earnings", hint: "NSE broadcast date", color: "#2f6fed" },
  { key: "markerCorpAction", label: "Splits / bonus / rights / div", hint: "Informational — prices already adjusted", color: "#8a8f98" },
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
    <label className="flex items-center justify-between gap-3 py-1 text-[13px]">
      <span className="text-secondary">{label}</span>
      <span className="flex items-center gap-2">
        <input
          type="color"
          value={value || fallback}
          onChange={(e) => onChange(e.target.value)}
          className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent"
        />
        {value ? (
          <button type="button" onClick={onReset} className="text-[11px] text-muted hover:text-primary">
            Reset
          </button>
        ) : null}
      </span>
    </label>
  );
}

function CheckRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-md px-1 py-1.5 hover:bg-hover">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-[13px] font-medium">{label}</span>
        {hint ? <span className="block text-[11px] text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

export function ChartSettingsModal({
  settings,
  onSettingsChange,
  instances,
  onInstancesChange,
  initialTab = "symbol",
  focusInstanceId = null,
  onClose,
}: {
  settings: ChartSettings;
  onSettingsChange: (next: ChartSettings) => void;
  instances: IndicatorInstance[];
  onInstancesChange: (next: IndicatorInstance[]) => void;
  initialTab?: TabId;
  focusInstanceId?: string | null;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const [layouts, setLayouts] = useState<ChartLayout[]>([]);
  const [layoutName, setLayoutName] = useState("");
  const [editId, setEditId] = useState<string | null>(focusInstanceId);
  const [studiesOpen, setStudiesOpen] = useState(false);
  const studiesRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLayouts(loadLayouts());
  }, []);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (studiesRef.current && !studiesRef.current.contains(e.target as Node)) setStudiesOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const focusableSelector =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const first = panelRef.current?.querySelector<HTMLElement>(focusableSelector);
    (first ?? panelRef.current)?.focus();
    return () => previouslyFocused?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(focusableSelector));
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeydown);
    return () => document.removeEventListener("keydown", onKeydown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function patch<K extends keyof ChartSettings>(key: K, value: ChartSettings[K]) {
    const next = { ...settings, [key]: value };
    onSettingsChange(next);
    saveChartSettings(next);
  }

  function updateMa(id: string, part: Partial<IndicatorSlot>) {
    patch(
      "indicators",
      settings.indicators.map((ind) => (ind.id === id ? { ...ind, ...part } : ind))
    );
  }

  const editing = instances.find((i) => i.id === editId) ?? null;

  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="chart-settings-title"
        tabIndex={-1}
        className="flex h-[min(92vh,720px)] w-full max-w-[860px] flex-col overflow-hidden rounded-t-2xl border border-border bg-surface shadow-2xl outline-none sm:h-[min(86vh,680px)] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2.5">
          <h2 id="chart-settings-title" className="text-[15px] font-semibold tracking-tight">Chart settings</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-[13px] text-muted hover:text-primary" aria-label="Close">
            ✕
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-border px-2 py-1.5 md:w-44 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r md:py-2">
            {TABS.map((t) => {
              const on = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`shrink-0 rounded-lg px-3 py-2 text-left text-[13px] font-semibold whitespace-nowrap ${on ? "is-selected-slab" : ""}`}
                  style={on ? undefined : { color: "var(--text-secondary)" }}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {tab === "symbol" && (
              <div className="flex max-w-md flex-col gap-4">
                <label className="flex items-center justify-between text-[13px]">
                  Chart type
                  <select
                    value={settings.chartType}
                    onChange={(e) => patch("chartType", e.target.value as ChartType)}
                    className="rounded-md border border-border bg-page px-2 py-1 font-data text-[12px]"
                  >
                    {CHART_TYPES.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center justify-between text-[13px]">
                  Default range
                  <select
                    value={settings.defaultSessions}
                    onChange={(e) => patch("defaultSessions", parseInt(e.target.value, 10))}
                    className="rounded-md border border-border bg-page px-2 py-1 font-data text-[12px]"
                  >
                    {RANGE_OPTIONS.map((r) => (
                      <option key={r.sessions} value={r.sessions}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex items-center justify-between text-[13px]">
                  Grid layout
                  <span className="flex overflow-hidden rounded-md border border-border">
                    {([1, 2, 4] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => patch("defaultCols", c)}
                        className={`px-2.5 py-1 font-data text-[12px] font-semibold ${settings.defaultCols === c ? "is-selected-slab" : ""}`}
                        style={settings.defaultCols === c ? undefined : { color: "var(--text-secondary)" }}
                      >
                        {c}
                      </button>
                    ))}
                  </span>
                </div>
                <p className="text-[11px] text-muted">EOD only — one bar per session. No 1m / 5m / hourly feed.</p>
              </div>
            )}

            {tab === "status" && (
              <div className="max-w-md">
                <CheckRow
                  checked={settings.hoverTooltip}
                  onChange={(v) => patch("hoverTooltip", v)}
                  label="Hover OHLCV tooltip"
                  hint="O / H / L / C / V in the chart corner while you hover"
                />
                <CheckRow
                  checked={settings.volume}
                  onChange={(v) => patch("volume", v)}
                  label="Volume pane"
                  hint="Histogram under price"
                />
              </div>
            )}

            {tab === "scales" && (
              <div className="max-w-md">
                <label className="flex items-center justify-between py-1.5 text-[13px]">
                  Scale mode
                  <select
                    value={settings.priceScaleMode}
                    onChange={(e) => patch("priceScaleMode", e.target.value as ChartSettings["priceScaleMode"])}
                    className="rounded-md border border-border bg-page px-2 py-1 font-data text-[12px]"
                  >
                    <option value="normal">Normal</option>
                    <option value="log">Logarithmic</option>
                    <option value="percent">Percent</option>
                    <option value="indexed100">Indexed to 100</option>
                  </select>
                </label>
                <p className="mb-2 text-[11px] text-muted">Volume pane always stays linear (zero baseline).</p>
                <CheckRow
                  checked={settings.invertScale}
                  onChange={(v) => patch("invertScale", v)}
                  label="Invert scale"
                  hint="High at the bottom — same as TradingView invert"
                />
                <CheckRow
                  checked={settings.magnetSnap}
                  onChange={(v) => patch("magnetSnap", v)}
                  label="Magnet"
                  hint="Drawings snap to the nearest bar's open / high / low / close"
                />
                <CheckRow
                  checked={settings.week52Lines}
                  onChange={(v) => patch("week52Lines", v)}
                  label="52-week high / low"
                  hint="Dotted lines at the trailing 52-week range"
                />
                <label className="mt-3 flex flex-col gap-1.5 text-[13px]">
                  Right-side gap: {settings.rightOffset} bar{settings.rightOffset === 1 ? "" : "s"}
                  <input
                    type="range"
                    min={0}
                    max={15}
                    value={settings.rightOffset}
                    onChange={(e) => patch("rightOffset", parseInt(e.target.value, 10))}
                  />
                  <span className="text-[11px] text-muted">Empty bars after the last candle.</span>
                </label>
              </div>
            )}

            {tab === "canvas" && (
              <div className="max-w-md">
                <CheckRow checked={settings.gridVertical} onChange={(v) => patch("gridVertical", v)} label="Vertical grid" />
                <CheckRow checked={settings.gridHorizontal} onChange={(v) => patch("gridHorizontal", v)} label="Horizontal grid" />
                <CheckRow
                  checked={settings.crosshairHorizontal}
                  onChange={(v) => patch("crosshairHorizontal", v)}
                  label="Crosshair horizontal line"
                />
              </div>
            )}

            {tab === "indicators" && (
              <div className="flex flex-col gap-4 lg:flex-row">
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Moving averages</p>
                    <button
                      type="button"
                      onClick={() =>
                        patch("indicators", [
                          ...settings.indicators,
                          {
                            id: newIndicatorId(),
                            type: "SMA",
                            length: 20,
                            color: PALETTE[settings.indicators.length % PALETTE.length],
                            visible: true,
                          },
                        ])
                      }
                      className="is-cta-charcoal rounded-md px-2 py-1 text-[11px] font-semibold"
                    >
                      + MA
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {settings.indicators.map((ind) => (
                      <div key={ind.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-2 py-1.5">
                        <input type="checkbox" checked={ind.visible} onChange={(e) => updateMa(ind.id, { visible: e.target.checked })} />
                        <select
                          value={ind.type}
                          onChange={(e) => updateMa(ind.id, { type: e.target.value as MaType })}
                          className="rounded border border-border bg-page px-1.5 py-0.5 font-data text-[12px]"
                        >
                          <option value="SMA">SMA</option>
                          <option value="EMA">EMA</option>
                        </select>
                        <input
                          type="number"
                          min={2}
                          max={400}
                          value={ind.length}
                          onChange={(e) =>
                            updateMa(ind.id, { length: Math.max(2, Math.min(400, parseInt(e.target.value, 10) || 2)) })
                          }
                          className="w-14 rounded border border-border bg-page px-1.5 py-0.5 font-data text-[12px]"
                        />
                        <input
                          type="color"
                          value={ind.color}
                          onChange={(e) => updateMa(ind.id, { color: e.target.value })}
                          className="h-6 w-8 cursor-pointer rounded border border-border"
                        />
                        <button type="button" onClick={() => patch("indicators", settings.indicators.filter((x) => x.id !== ind.id))} className="ml-auto text-[11px] text-muted hover:text-down">
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 mb-2" ref={studiesRef}>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted">Studies</p>
                    <button
                      type="button"
                      onClick={() => setStudiesOpen((v) => !v)}
                      className="flex w-full items-center justify-between rounded-lg border border-border bg-page px-3 py-2 text-left text-[13px] font-semibold"
                    >
                      <span>
                        {instances.filter((i) => i.visible).length
                          ? instances
                              .filter((i) => i.visible)
                              .map((i) => INDICATOR_LABELS[i.type])
                              .join(", ")
                          : "None selected"}
                      </span>
                      <span className="text-[11px] text-muted">{studiesOpen ? "▴" : "▾"}</span>
                    </button>
                    {studiesOpen && (
                      <div className="mt-1 rounded-lg border border-border bg-surface p-1 shadow-lg">
                        {ALL_STUDY.map((t) => {
                          const inst = instances.find((i) => i.type === t);
                          const checked = !!inst?.visible;
                          return (
                            <label
                              key={t}
                              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  if (!inst) {
                                    const created = newIndicatorInstance(t);
                                    onInstancesChange([...instances, created]);
                                    setEditId(created.id);
                                    return;
                                  }
                                  const next = instances.map((i) => (i.id === inst.id ? { ...i, visible: !i.visible } : i));
                                  onInstancesChange(next);
                                  if (!inst.visible) setEditId(inst.id);
                                }}
                              />
                              <button
                                type="button"
                                className="flex-1 text-left font-medium"
                                onClick={(e) => {
                                  e.preventDefault();
                                  if (inst) setEditId(inst.id);
                                }}
                              >
                                {INDICATOR_LABELS[t]}
                              </button>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
                {editing && (
                  <div className="min-w-0 flex-1 rounded-xl border border-border">
                    <IndicatorSettingsModal
                      embedded
                      instance={editing}
                      onChange={(next) => onInstancesChange(instances.map((i) => (i.id === next.id ? next : i)))}
                      onClose={() => setEditId(null)}
                    />
                  </div>
                )}
              </div>
            )}

            {tab === "events" && (
              <div className="max-w-lg">
                {MARKER_ROWS.map((row) => (
                  <label key={row.key} className="flex cursor-pointer items-start gap-2.5 rounded-md px-1 py-1.5 hover:bg-hover">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={Boolean(settings[row.key])}
                      onChange={(e) => patch(row.key, e.target.checked as ChartSettings[typeof row.key])}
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
            )}

            {tab === "colors" && (
              <div className="grid max-w-xl gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Body</p>
                  <ColorField label="Up" value={settings.upColor} fallback="#0f8a4b" onChange={(v) => patch("upColor", v)} onReset={() => patch("upColor", "")} />
                  <ColorField label="Down" value={settings.downColor} fallback="#c9143a" onChange={(v) => patch("downColor", v)} onReset={() => patch("downColor", "")} />
                  <p className="mt-2 mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Border</p>
                  <ColorField label="Up" value={settings.borderUpColor} fallback={settings.upColor || "#0f8a4b"} onChange={(v) => patch("borderUpColor", v)} onReset={() => patch("borderUpColor", "")} />
                  <ColorField label="Down" value={settings.borderDownColor} fallback={settings.downColor || "#c9143a"} onChange={(v) => patch("borderDownColor", v)} onReset={() => patch("borderDownColor", "")} />
                  <p className="mt-2 mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Wick</p>
                  <ColorField label="Up" value={settings.wickUpColor} fallback={settings.upColor || "#0f8a4b"} onChange={(v) => patch("wickUpColor", v)} onReset={() => patch("wickUpColor", "")} />
                  <ColorField label="Down" value={settings.wickDownColor} fallback={settings.downColor || "#c9143a"} onChange={(v) => patch("wickDownColor", v)} onReset={() => patch("wickDownColor", "")} />
                </div>
                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Volume</p>
                  <ColorField label="Up" value={settings.volumeUpColor} fallback={settings.upColor || "#0f8a4b"} onChange={(v) => patch("volumeUpColor", v)} onReset={() => patch("volumeUpColor", "")} />
                  <ColorField label="Down" value={settings.volumeDownColor} fallback={settings.downColor || "#c9143a"} onChange={(v) => patch("volumeDownColor", v)} onReset={() => patch("volumeDownColor", "")} />
                  <p className="mt-3 text-[11px] text-muted">Empty uses theme --up / --down (follows Light / Dark).</p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-4 py-2.5">
          <select
            className="rounded-md border border-border bg-page px-2 py-1.5 font-data text-[12px]"
            defaultValue=""
            onChange={(e) => {
              const id = e.target.value;
              const layout = layouts.find((l) => l.id === id);
              if (layout) onInstancesChange(layout.instances);
              e.target.value = "";
            }}
          >
            <option value="">Template…</option>
            {layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const name = layoutName.trim();
              if (!name) return;
              const next = [...layouts, { id: newLayoutId(), name, instances }];
              setLayouts(next);
              saveLayouts(next);
              setLayoutName("");
            }}
          >
            <input
              value={layoutName}
              onChange={(e) => setLayoutName(e.target.value)}
              placeholder="Save as…"
              className="w-28 rounded-md border border-border bg-page px-2 py-1 font-data text-[11px] sm:w-36"
            />
            <button type="submit" className="text-[11px] font-semibold text-secondary hover:text-primary">
              Save
            </button>
          </form>
          <button
            type="button"
            onClick={() => {
              onSettingsChange(DEFAULT_CHART_SETTINGS);
              saveChartSettings(DEFAULT_CHART_SETTINGS);
            }}
            className="text-[12px] font-semibold text-secondary hover:text-primary"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onClose}
            className="is-cta-charcoal ml-auto rounded-lg px-4 py-1.5 text-[13px] font-semibold"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
