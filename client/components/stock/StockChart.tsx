"use client";

/** The stock page chart, on the chart engine. Same drawings and storage as the
 * workspace (drawings made here show up there and back). */

import { useEffect, useRef, useState } from "react";
import {
  ChartPane,
  DEFAULT_BADGES,
  EVENT_LABELS,
  Icon,
  IndicatorPicker,
  IndicatorSettings,
  defaultChart,
  listTools,
  themeVars,
  type ChartConfig,
  type ChartEngine,
  type ChartType,
  type EngineState,
  type EventCategory,
  type IndicatorInstance,
  type ScaleMode,
} from "@/chart-engine";
import { useAetherPlugs } from "@/lib/chartEngine/useAetherPlugs";

const RANGES = [
  { label: "3M", bars: 63 },
  { label: "6M", bars: 126 },
  { label: "1Y", bars: 252 },
  { label: "3Y", bars: 756 },
  { label: "All", bars: 0 },
];
const TYPES: { value: ChartType; label: string }[] = [
  { value: "candle", label: "Candles" },
  { value: "bar", label: "Bars" },
  { value: "line", label: "Line" },
  { value: "area", label: "Area" },
];
const SCALES: { value: ScaleMode; label: string }[] = [
  { value: "linear", label: "Lin" },
  { value: "log", label: "Log" },
  { value: "percent", label: "%" },
];
const STORE_KEY = "stockchart";

type Saved = { bars: number; chartType: ChartType; scaleMode: ScaleMode; indicators: IndicatorInstance[]; badges: EventCategory[] };

export function StockChart({ symbol }: { symbol: string }) {
  const plugs = useAetherPlugs({ live: true });
  const [saved, setSaved] = useState<Saved | null>(null);
  const [state, setState] = useState<EngineState | null>(null);
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<"draw" | "events" | null>(null);
  const [compare, setCompare] = useState("");
  const engineRef = useRef<ChartEngine | null>(null);

  useEffect(() => {
    if (!plugs) return;
    let on = true;
    const base: Saved = { bars: 252, chartType: "candle", scaleMode: "linear", indicators: defaultChart(symbol).indicators, badges: DEFAULT_BADGES };
    void plugs.storage.load<Partial<Saved>>(STORE_KEY).then((v) => on && setSaved({ ...base, ...(v ?? {}) }));
    return () => {
      on = false;
    };
    // Load once per storage; the symbol only seeds defaults.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plugs?.storage]);

  const persist = (patch: Partial<Saved>) => {
    setSaved((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      void plugs?.storage.save(STORE_KEY, next);
      return next;
    });
  };

  // Indicators edited on the chart (legend hide/remove) flow back into what we save.
  const onState = (st: EngineState) => {
    setState(st);
    const e = engineRef.current;
    if (e && saved && e.getIndicators() !== saved.indicators) persist({ indicators: e.getIndicators() });
  };

  useEffect(() => {
    if (saved) engineRef.current?.setEventCategories(saved.badges);
  }, [saved?.badges]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!plugs || !saved) return <div className="ui-surface h-[650px]" />;
  const config: ChartConfig = { ...defaultChart(symbol), chartType: saved.chartType, scaleMode: saved.scaleMode, indicators: saved.indicators };
  const engine = engineRef.current;
  const editingInst = editing ? engine?.getIndicators().find((i) => i.uid === editing) : undefined;
  const pill = (on: boolean) => (on ? "is-selected-slab" : "text-secondary");

  return (
    <section className="ui-surface overflow-hidden p-0" style={themeVars(plugs.theme)}>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2 py-1.5">
        <div className="ui-segmented">
          {RANGES.map((r) => (
            <button key={r.label} type="button" onClick={() => persist({ bars: r.bars })} className={`px-2 py-1 font-data text-xs font-semibold ${pill(saved.bars === r.bars)}`}>
              {r.label}
            </button>
          ))}
        </div>
        <div className="ui-segmented">
          {TYPES.map((t) => (
            <button key={t.value} type="button" onClick={() => persist({ chartType: t.value })} className={`px-2 py-1 text-xs ${pill(saved.chartType === t.value)}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="ui-segmented">
          {SCALES.map((m) => (
            <button key={m.value} type="button" onClick={() => persist({ scaleMode: m.value })} className={`px-2 py-1 text-xs ${pill(saved.scaleMode === m.value)}`}>
              {m.label}
            </button>
          ))}
        </div>
        <button type="button" className="ui-button" data-variant="secondary" onClick={() => setPicker(true)}>
          Indicators
        </button>
        <div className="relative">
          <button type="button" className="ui-button" data-variant={state?.activeTool ? "primary" : "secondary"} onClick={() => setMenu(menu === "draw" ? null : "draw")}>
            Draw
          </button>
          {menu === "draw" && (
            <div className="absolute left-0 top-full z-40 mt-1 grid w-56 gap-0.5 rounded-lg border border-border bg-surface p-1 shadow-[var(--shadow-card)]">
              {listTools().map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`flex items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-hover ${state?.activeTool === t.id ? "is-selected-slab" : ""}`}
                  onClick={() => {
                    engine?.setTool(t.id);
                    setMenu(null);
                  }}
                >
                  <Icon path={t.icon} size={16} /> {t.name}
                </button>
              ))}
              <button type="button" className="rounded px-2 py-1 text-left text-sm text-down hover:bg-hover" onClick={() => (engine?.clearDrawings(), setMenu(null))}>
                Delete all drawings on {symbol}
              </button>
            </div>
          )}
        </div>
        <div className="relative">
          <button type="button" className="ui-button" data-variant="secondary" onClick={() => setMenu(menu === "events" ? null : "events")}>
            Events
          </button>
          {menu === "events" && (
            <div className="absolute left-0 top-full z-40 mt-1 w-80 rounded-lg border border-border bg-surface p-1 shadow-[var(--shadow-card)]">
              {(Object.keys(EVENT_LABELS) as EventCategory[]).map((c) => (
                <label key={c} className="flex items-center justify-between gap-2 rounded px-2 py-1 text-sm hover:bg-hover">
                  {EVENT_LABELS[c]}
                  <input
                    type="checkbox"
                    checked={saved.badges.includes(c)}
                    onChange={(e) => persist({ badges: e.target.checked ? [...saved.badges, c] : saved.badges.filter((x) => x !== c) })}
                  />
                </label>
              ))}
            </div>
          )}
        </div>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (compare.trim()) void engine?.addCompare(compare);
            setCompare("");
          }}
        >
          <input value={compare} onChange={(e) => setCompare(e.target.value)} placeholder="Compare…" aria-label="Compare with symbol" className="ui-field w-28 font-data text-xs uppercase" />
        </form>
        <span className="flex-1" />
        <a href={`/chart?symbol=${encodeURIComponent(symbol)}`} target="_blank" rel="noreferrer" className="ui-button" data-variant="secondary">
          Open in chart ↗
        </a>
      </div>
      <div style={{ height: 600 }} onMouseDown={() => menu && setMenu(null)}>
        <ChartPane
          {...plugs}
          config={config}
          visibleBars={saved.bars}
          active={false}
          magnet
          onActivate={() => {}}
          onEngine={(e) => {
            engineRef.current = e;
            e?.setEventCategories(saved.badges);
          }}
          onState={onState}
          onCrosshair={() => {}}
          onEditIndicator={setEditing}
        />
      </div>
      {picker && (
        <IndicatorPicker
          onAdd={(id) => {
            engine?.addIndicator(id);
            setPicker(false);
          }}
          onClose={() => setPicker(false)}
        />
      )}
      {editingInst && (
        <IndicatorSettings
          id={editingInst.id}
          params={editingInst.params}
          onChange={(params) => engine?.updateIndicator(editingInst.uid, { params })}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
