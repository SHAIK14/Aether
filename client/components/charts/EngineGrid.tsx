"use client";

/** A scrolling grid of small charts on the chart engine: scanner chart view, index
 * members, movers, industries. Charts mount only while on screen, so 500 results stay
 * fast. Settings (range, type, columns, indicators) are shared by every tile and kept
 * in the browser. "Open" sends the whole list to the chart workspace. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChartPane,
  DEFAULT_BADGES,
  IndicatorPicker,
  IndicatorSettings,
  defaultChart,
  getIndicatorDef,
  themeVars,
  type ChartConfig,
  type ChartEngine,
  type ChartType,
  type IndicatorInstance,
} from "@/chart-engine";
import { IconGrid1, IconGrid2, IconGrid3, IconGrid4, IconGrid5 } from "@/components/charts/LayoutIcons";
import { openInChart } from "@/lib/chartEngine/handoff";
import { useAetherPlugs } from "@/lib/chartEngine/useAetherPlugs";

type Item = { symbol: string; label?: string };
type Cols = 1 | 2 | 3 | 4 | 5;

const RANGES = [
  { label: "3M", bars: 63 },
  { label: "6M", bars: 126 },
  { label: "1Y", bars: 252 },
  { label: "3Y", bars: 756 },
];
const TYPES: { value: ChartType; label: string }[] = [
  { value: "candle", label: "Candles" },
  { value: "bar", label: "Bars" },
  { value: "line", label: "Line" },
  { value: "area", label: "Area" },
];
const COLS: { n: Cols; Icon: typeof IconGrid1 }[] = [
  { n: 1, Icon: IconGrid1 },
  { n: 2, Icon: IconGrid2 },
  { n: 3, Icon: IconGrid3 },
  { n: 4, Icon: IconGrid4 },
  { n: 5, Icon: IconGrid5 },
];
const TILE_HEIGHT: Record<Cols, number> = { 1: 520, 2: 380, 3: 320, 4: 280, 5: 250 };
const SETTINGS_KEY = "aether-grid-settings";

type GridSettings = { bars: number; chartType: ChartType; cols: Cols; indicators: IndicatorInstance[] };

function loadSettings(): GridSettings {
  const base: GridSettings = { bars: 126, chartType: "candle", cols: 2, indicators: defaultChart("X").indicators };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...base, ...(JSON.parse(raw) as Partial<GridSettings>) } : base;
  } catch {
    return base;
  }
}

export function EngineGrid({
  items,
  selected,
  onToggleSelect,
  listName = "Chart grid",
  hideOpenAll = false,
}: {
  items: Item[];
  selected?: Set<string>;
  onToggleSelect?: (symbol: string) => void;
  /** Name of the list when it is opened in the workspace. */
  listName?: string;
  /** Hide the toolbar's "Open in chart" when the host page already has one. */
  hideOpenAll?: boolean;
}) {
  const plugs = useAetherPlugs();
  const [settings, setSettings] = useState<GridSettings | null>(null);
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const engines = useRef(new Map<string, ChartEngine>());

  useEffect(() => setSettings(loadSettings()), []);

  const update = useCallback((patch: Partial<GridSettings>) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Settings just won't persist.
      }
      return next;
    });
  }, []);

  // Indicators are pushed to live engines; new tiles pick them up from their config.
  useEffect(() => {
    if (!settings) return;
    for (const e of engines.current.values()) e.setIndicators(settings.indicators);
  }, [settings?.indicators]); // eslint-disable-line react-hooks/exhaustive-deps

  const symbols = useMemo(() => items.map((i) => i.symbol), [items]);

  if (!plugs || !settings) return <div className="h-full" />;
  const editingInst = editing ? settings.indicators.find((i) => i.uid === editing) : undefined;
  const pill = (on: boolean) => (on ? "is-selected-slab" : "text-secondary");

  return (
    <div className="flex h-full min-h-0 flex-col" style={themeVars(plugs.theme)}>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1.5">
        <div className="ui-segmented">
          {RANGES.map((r) => (
            <button key={r.label} type="button" onClick={() => update({ bars: r.bars })} className={`px-2 py-1 font-data text-xs font-semibold ${pill(settings.bars === r.bars)}`}>
              {r.label}
            </button>
          ))}
        </div>
        <div className="ui-segmented">
          {TYPES.map((t) => (
            <button key={t.value} type="button" onClick={() => update({ chartType: t.value })} className={`px-2 py-1 text-xs ${pill(settings.chartType === t.value)}`}>
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" className="ui-button" data-variant="secondary" onClick={() => setPicker(true)}>
          Indicators
        </button>
        {settings.indicators.map((ind) => {
          const def = getIndicatorDef(ind.id);
          if (!def) return null;
          return (
            <span key={ind.uid} className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-xs">
              <button type="button" className="text-secondary hover:text-primary" onClick={() => setEditing(ind.uid)} title="Settings">
                {def.label(ind.params)}
              </button>
              <button type="button" className="text-muted hover:text-down" aria-label={`Remove ${def.label(ind.params)}`} onClick={() => update({ indicators: settings.indicators.filter((x) => x.uid !== ind.uid) })}>
                ✕
              </button>
            </span>
          );
        })}
        <span className="flex-1" />
        <span className="font-data text-xs text-muted">{items.length.toLocaleString("en-IN")} charts</span>
        <div className="ui-segmented">
          {COLS.map(({ n, Icon }) => (
            <button key={n} type="button" title={`${n} per row`} aria-label={`${n} per row`} onClick={() => update({ cols: n })} className={`flex items-center justify-center px-2 py-1.5 ${pill(settings.cols === n)}`}>
              <Icon />
            </button>
          ))}
        </div>
        {!hideOpenAll && (
          <button type="button" className="ui-button" data-variant="secondary" disabled={!items.length} onClick={() => openInChart(listName, symbols)} title="Open this list in the chart workspace (new tab)">
            Open in chart ↗
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">No charts to show.</p>
        ) : (
          <div className="grid gap-px bg-border" style={{ gridTemplateColumns: `repeat(${settings.cols}, minmax(0, 1fr))` }}>
            {items.map((it) => (
              <LazyTile key={it.symbol} height={TILE_HEIGHT[settings.cols]}>
                <ChartPane
                  {...plugs}
                  config={tileConfig(it.symbol, settings)}
                  label={it.label}
                  compact={settings.cols > 1}
                  visibleBars={settings.bars}
                  active={false}
                  magnet
                  onActivate={() => {}}
                  onEngine={(e) => {
                    if (e) {
                      engines.current.set(it.symbol, e);
                      e.setEventCategories(DEFAULT_BADGES);
                    } else engines.current.delete(it.symbol);
                  }}
                  onState={() => {}}
                  onCrosshair={() => {}}
                  onEditIndicator={setEditing}
                  corner={
                    <>
                      {onToggleSelect && (
                        <label className="flex items-center rounded bg-surface/80 px-1" title="Select">
                          <input type="checkbox" checked={selected?.has(it.symbol) ?? false} onChange={() => onToggleSelect(it.symbol)} aria-label={`Select ${it.symbol}`} />
                        </label>
                      )}
                      <button type="button" className="rounded bg-surface/80 px-1.5 text-xs text-secondary hover:text-primary" title="Open in the chart workspace with this list" onClick={() => openInChart(listName, symbols, it.symbol)}>
                        Open ↗
                      </button>
                    </>
                  }
                />
              </LazyTile>
            ))}
          </div>
        )}
      </div>

      {picker && (
        <IndicatorPicker
          onAdd={(id) => {
            const def = getIndicatorDef(id);
            if (def) update({ indicators: [...settings.indicators, { uid: `g${Date.now().toString(36)}`, id, params: Object.fromEntries(def.params.map((p) => [p.key, p.default])), visible: true }] });
            setPicker(false);
          }}
          onClose={() => setPicker(false)}
        />
      )}
      {editingInst && (
        <IndicatorSettings
          id={editingInst.id}
          params={editingInst.params}
          onChange={(params) => update({ indicators: settings.indicators.map((x) => (x.uid === editingInst.uid ? { ...x, params } : x)) })}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** Stable config object per symbol and settings, so tiles don't reload on unrelated renders. */
const configCache = new WeakMap<GridSettings, Map<string, ChartConfig>>();
function tileConfig(symbol: string, settings: GridSettings): ChartConfig {
  let bySymbol = configCache.get(settings);
  if (!bySymbol) {
    bySymbol = new Map();
    configCache.set(settings, bySymbol);
  }
  let cfg = bySymbol.get(symbol);
  if (!cfg) {
    cfg = { ...defaultChart(symbol), chartType: settings.chartType, indicators: settings.indicators };
    bySymbol.set(symbol, cfg);
  }
  return cfg;
}

/** Mounts its child only while near the viewport. */
function LazyTile({ height, children }: { height: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="relative bg-surface" style={{ height }}>
      {visible ? children : null}
    </div>
  );
}
