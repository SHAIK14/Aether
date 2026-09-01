"use client";

import { useEffect, useMemo, useState } from "react";
import { ChartTile } from "@/components/charts/ChartTile";
import { ChartSettingsModal } from "@/components/charts/ChartSettingsModal";
import {
  CHART_SETTINGS_EVENT,
  DEFAULT_CHART_SETTINGS,
  loadChartSettings,
  saveChartSettings,
  type ChartSettings,
  type ChartType,
} from "@/components/charts/chartSettings";
import {
  IconArea,
  IconBar,
  IconCandles,
  IconCollapse,
  IconExpand,
  IconGrid1,
  IconGrid2,
  IconGrid3,
  IconGrid4,
  IconGrid5,
  IconLine,
  IconSettings,
} from "@/components/charts/LayoutIcons";
import { loadIndicatorInstances, saveIndicatorInstances, type IndicatorInstance } from "@/components/charts/indicatorInstances";

type PaneDef = { count: 1 | 2 | 3 | 4 | 5; icon: typeof IconGrid1; colsClass: string; title: string };
const PANES: readonly PaneDef[] = [
  { count: 1, icon: IconGrid1, colsClass: "grid-cols-1", title: "1 column" },
  { count: 2, icon: IconGrid2, colsClass: "grid-cols-1 md:grid-cols-2", title: "2 columns" },
  { count: 3, icon: IconGrid3, colsClass: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3", title: "3 columns" },
  { count: 4, icon: IconGrid4, colsClass: "grid-cols-1 sm:grid-cols-2 xl:grid-cols-4", title: "4 columns" },
  { count: 5, icon: IconGrid5, colsClass: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5", title: "5 columns" },
] as const;

const RANGES = [
  { sessions: 90, label: "3M" },
  { sessions: 180, label: "6M" },
  { sessions: 252, label: "1Y" },
  { sessions: 756, label: "3Y" },
] as const;

const TYPES: { type: ChartType; Icon: typeof IconCandles; title: string }[] = [
  { type: "Candles", Icon: IconCandles, title: "Candles" },
  { type: "Bar", Icon: IconBar, title: "Bar" },
  { type: "Area", Icon: IconArea, title: "Area" },
  { type: "Line", Icon: IconLine, title: "Line" },
];

const pagerBtn =
  "flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 font-data text-[12px] font-semibold text-secondary hover:text-primary disabled:opacity-30 disabled:hover:text-secondary";

function isTypingTarget(el: EventTarget | null): boolean {
  const tag = (el as HTMLElement | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || (el as HTMLElement | null)?.isContentEditable === true;
}

export function ChartGrid({
  items,
  selected,
  onToggleSelect,
}: {
  items: { symbol: string; label?: string }[];
  selected?: Set<string>;
  onToggleSelect?: (symbol: string) => void;
}) {
  const [cols, setCols] = useState<1 | 2 | 3 | 4 | 5>(2);
  const [pageStart, setPageStart] = useState(0);
  const [settings, setSettings] = useState<ChartSettings>(DEFAULT_CHART_SETTINGS);
  const [instances, setInstances] = useState<IndicatorInstance[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"symbol" | "indicators">("symbol");
  const [fullscreen, setFullscreen] = useState(false);
  const [compareInput, setCompareInput] = useState("");
  const [compareSymbol, setCompareSymbol] = useState<string | null>(null);

  useEffect(() => {
    const s = loadChartSettings();
    setSettings(s);
    setCols(s.defaultCols as 1 | 2 | 3 | 4 | 5);
    setInstances(loadIndicatorInstances());
    const onExt = (e: Event) => {
      const next = (e as CustomEvent<ChartSettings>).detail;
      if (next) setSettings(next);
    };
    window.addEventListener(CHART_SETTINGS_EVENT, onExt);
    return () => window.removeEventListener(CHART_SETTINGS_EVENT, onExt);
  }, []);

  function updateSettings(next: ChartSettings) {
    setSettings(next);
    saveChartSettings(next);
  }

  function updateInstances(next: IndicatorInstance[]) {
    setInstances(next);
    saveIndicatorInstances(next);
  }

  const itemsKey = `${items.length}:${items[0]?.symbol ?? ""}:${items[items.length - 1]?.symbol ?? ""}`;
  useEffect(() => {
    setPageStart(0);
  }, [itemsKey]);

  useEffect(() => {
    setPageStart((p) => Math.min(p, Math.max(0, items.length - 1)));
  }, [cols, items.length]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const goPrev = () => setPageStart((p) => Math.max(0, p - cols));
  const goNext = () => setPageStart((p) => (p + cols < items.length ? p + cols : p));

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(document.activeElement)) return;
      if (e.key === "ArrowDown" || e.key === "PageDown") {
        e.preventDefault();
        goNext();
      } else if (e.key === "ArrowUp" || e.key === "PageUp") {
        e.preventDefault();
        goPrev();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen, cols, items.length]);

  function toggleFullscreen() {
    if (!fullscreen) {
      setFullscreen(true);
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      setFullscreen(false);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    }
  }

  function expandTo(symbol: string) {
    const idx = items.findIndex((it) => it.symbol === symbol);
    setCols(1);
    setPageStart(idx >= 0 ? idx : 0);
    if (!fullscreen) {
      setFullscreen(true);
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }

  const pane = PANES.find((p) => p.count === cols) ?? PANES[1];
  const pagedVisible = useMemo(() => items.slice(pageStart, pageStart + cols), [items, pageStart, cols]);
  const from = items.length ? pageStart + 1 : 0;
  const to = Math.min(pageStart + cols, items.length);

  const pill = (on: boolean) => (on ? "is-selected-slab" : "");

  const openSettings = (tab: "symbol" | "indicators") => {
    setModalTab(tab);
    setModalOpen(true);
  };

  const toolbar = (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <div className="flex overflow-hidden rounded-md border border-border">
          {RANGES.map((r) => (
            <button
              key={r.sessions}
              type="button"
              onClick={() => updateSettings({ ...settings, defaultSessions: r.sessions })}
              className={`px-2 py-1 font-data text-[11px] font-semibold ${pill(settings.defaultSessions === r.sessions)}`}
              style={settings.defaultSessions === r.sessions ? undefined : { color: "var(--text-secondary)" }}
            >
              {r.label}
            </button>
          ))}
        </div>
        <div className="flex overflow-hidden rounded-md border border-border">
          {TYPES.map((t) => {
            const Icon = t.Icon;
            return (
              <button
                key={t.type}
                type="button"
                title={t.title}
                aria-label={t.title}
                onClick={() => updateSettings({ ...settings, chartType: t.type })}
                className={`flex items-center justify-center px-2 py-1.5 ${pill(settings.chartType === t.type)}`}
                style={settings.chartType === t.type ? undefined : { color: "var(--text-secondary)" }}
              >
                <Icon />
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => openSettings("indicators")}
          className="rounded-md border border-border px-2.5 py-1 text-[12px] font-semibold text-secondary hover:text-primary"
        >
          Indicators
        </button>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const v = compareInput.trim().toUpperCase();
            setCompareSymbol(v || null);
          }}
        >
          <input
            type="text"
            value={compareInput}
            onChange={(e) => setCompareInput(e.target.value)}
            placeholder="Compare…"
            className="w-24 rounded-md border border-border bg-page px-1.5 py-1 font-data text-[11px] text-primary placeholder:text-muted"
          />
          {compareSymbol ? (
            <button
              type="button"
              onClick={() => {
                setCompareSymbol(null);
                setCompareInput("");
              }}
              className="text-[11px] font-semibold text-secondary hover:text-primary"
            >
              Clear
            </button>
          ) : null}
        </form>
        {/* Pager is fullscreen-only — the windowed grid just scrolls. */}
        {fullscreen && items.length > cols && (
          <span className="flex items-center gap-1.5">
            <button type="button" onClick={goPrev} disabled={from <= 1} className={pagerBtn}>
              ‹ Prev
            </button>
            <span className="font-data text-[11px] text-muted">
              {from}-{to} of {items.length}
            </span>
            <button type="button" onClick={goNext} disabled={to >= items.length} className={pagerBtn}>
              Next ›
            </button>
          </span>
        )}
        {!fullscreen && items.length > 0 && (
          <span className="font-data text-[11px] text-muted">{items.length} charts</span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <div className="flex overflow-hidden rounded-md border border-border">
          {PANES.map((l) => {
            const Icon = l.icon;
            return (
              <button
                key={l.count}
                type="button"
                title={l.title}
                aria-label={l.title}
                onClick={() => setCols(l.count)}
                className={`flex min-w-8 items-center justify-center px-2 py-1.5 font-data text-[11px] font-semibold ${pill(cols === l.count)}`}
                style={cols === l.count ? undefined : { color: "var(--text-secondary)" }}
              >
                <Icon />
              </button>
            );
          })}
        </div>
        <button
          type="button"
          title="Chart settings"
          onClick={() => openSettings("symbol")}
          className="flex items-center justify-center rounded-md border border-border px-2 py-1.5 text-secondary hover:text-primary"
        >
          <IconSettings />
        </button>
        <button
          type="button"
          title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
          onClick={toggleFullscreen}
          className="flex items-center justify-center rounded-md border border-border px-2 py-1.5 text-secondary hover:text-primary"
        >
          {fullscreen ? <IconCollapse /> : <IconExpand />}
        </button>
      </div>
    </div>
  );

  const tileProps = {
    size: "lg" as const,
    settings,
    instances,
    onInstancesChange: updateInstances,
    onOpenAllSettings: () => openSettings("indicators"),
    onToggleMa: (id: string) =>
      updateSettings({
        ...settings,
        indicators: settings.indicators.map((ind) => (ind.id === id ? { ...ind, visible: !ind.visible } : ind)),
      }),
    compareSymbol,
  };

  const grid = fullscreen ? (
    // FULLSCREEN — untouched: exact-N panes, arrow-key paging, stretch+interactive.
    <div className={`grid min-h-0 flex-1 gap-2 p-2 ${pane.colsClass} ${cols >= 4 ? "grid-rows-2" : "grid-rows-1"}`}>
      {pagedVisible.map((it) => (
        <ChartTile
          key={it.symbol}
          symbol={it.symbol}
          label={it.label}
          {...tileProps}
          stretch
          interactive
          selected={selected?.has(it.symbol)}
          onToggleSelect={onToggleSelect ? () => onToggleSelect(it.symbol) : undefined}
        />
      ))}
      {pagedVisible.length === 0 && (
        <p className="col-span-full self-center py-8 text-center text-[12px] text-muted">No matches to chart.</p>
      )}
    </div>
  ) : (
    // NORMAL — every match, N columns, one scroll. Tiles virtualize (ChartTile's
    // IntersectionObserver tears the chart down when it's far off-screen), so a
    // 500-row scan doesn't hold 500 live charts. Wheel over a chart zooms that
    // chart; the always-visible scrollbar on the right edge (extra pr + stable
    // gutter) scrolls the page.
    <div
      className={`grid min-h-0 flex-1 content-start gap-3 overflow-y-auto p-3 pr-5 ${pane.colsClass}`}
      style={{ scrollbarGutter: "stable" }}
    >
      {items.map((it) => (
        <ChartTile
          key={it.symbol}
          symbol={it.symbol}
          label={it.label}
          {...tileProps}
          interactive={false}
          onExpand={() => expandTo(it.symbol)}
          selected={selected?.has(it.symbol)}
          onToggleSelect={onToggleSelect ? () => onToggleSelect(it.symbol) : undefined}
        />
      ))}
      {items.length === 0 && (
        <p className="col-span-full py-8 text-center text-[12px] text-muted">No matches to chart.</p>
      )}
    </div>
  );

  const chrome = (
    <>
      {toolbar}
      {grid}
      {modalOpen && (
        <ChartSettingsModal
          settings={settings}
          onSettingsChange={setSettings}
          instances={instances}
          onInstancesChange={updateInstances}
          initialTab={modalTab}
          onClose={() => setModalOpen(false)}
        />
      )}
    </>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-999 flex flex-col" style={{ background: "var(--bg-page)" }}>
        {chrome}
      </div>
    );
  }

  return <div className="flex h-full flex-col">{chrome}</div>;
}
