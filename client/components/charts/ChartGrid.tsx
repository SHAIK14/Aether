"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChartTile } from "@/components/charts/ChartTile";
import { DEFAULT_CHART_SETTINGS, loadChartSettings, saveChartSettings, type ChartSettings } from "@/components/charts/chartSettings";
import { IconCollapse, IconExpand, IconGrid1, IconGrid2, IconGrid4, IconSettings } from "@/components/charts/LayoutIcons";
import { loadIndicatorInstances, saveIndicatorInstances, type IndicatorInstance } from "@/components/charts/indicatorInstances";

const PANES = [
  { count: 1, icon: IconGrid1, colsClass: "grid-cols-1", title: "1 column" },
  { count: 2, icon: IconGrid2, colsClass: "grid-cols-1 md:grid-cols-2", title: "2 columns" },
  { count: 4, icon: IconGrid4, colsClass: "grid-cols-1 sm:grid-cols-2", title: "4 columns (2×2)" },
] as const;

type BoolSettingKey = "volume" | "week52Lines" | "hoverTooltip";

const TOGGLES: { key: BoolSettingKey; label: string }[] = [
  { key: "volume", label: "Volume" },
  { key: "week52Lines", label: "52W high/low lines" },
  { key: "hoverTooltip", label: "Hover OHLCV tooltip" },
];

const pagerBtn =
  "flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 font-data text-[12px] font-semibold text-secondary hover:text-primary disabled:opacity-30 disabled:hover:text-secondary";

function isTypingTarget(el: EventTarget | null): boolean {
  const tag = (el as HTMLElement | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || (el as HTMLElement | null)?.isContentEditable === true;
}

/** Two different views sharing one column-count picker and one settings
 * popover:
 *  - Normal (inline): every matching symbol, big tiles, scrollable, zoom
 *    OFF -- the wheel always scrolls the page, no matter where the cursor
 *    sits, since nothing on screen claims it.
 *  - Fullscreen: exactly N panes filling the screen (fixed, no scroll),
 *    zoom ON for all of them -- there's nothing else for the wheel to do
 *    within one page of N, so every visible chart can be interactive.
 *    Moving to the next/previous set of N is Prev/Next or Up/Down arrow
 *    keys, a separate input channel from the wheel. */
export function ChartGrid({ items }: { items: { symbol: string; label?: string }[] }) {
  const [cols, setCols] = useState<1 | 2 | 4>(2);
  const [pageStart, setPageStart] = useState(0);
  const [settings, setSettings] = useState<ChartSettings>(DEFAULT_CHART_SETTINGS);
  const [instances, setInstances] = useState<IndicatorInstance[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const settingsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const s = loadChartSettings();
    setSettings(s);
    setCols(s.defaultCols);
    setInstances(loadIndicatorInstances());
  }, []);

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
    const onDoc = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) setSettingsOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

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

  function toggle(key: BoolSettingKey) {
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    saveChartSettings(next);
  }

  function toggleIndicator(id: string) {
    const next = {
      ...settings,
      indicators: settings.indicators.map((ind) => (ind.id === id ? { ...ind, visible: !ind.visible } : ind)),
    };
    setSettings(next);
    saveChartSettings(next);
  }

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

  const toolbar = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 py-1.5">
      <div className="flex items-center gap-2">
        <span className="hidden text-[11px] text-muted sm:inline">
          {fullscreen ? "Click a symbol name to open its full dossier · ↑/↓ to page" : "Click a symbol name to open its full dossier · scroll for more"}
        </span>
        {fullscreen && items.length > 0 && (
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
                onClick={() => setCols(l.count)}
                className="flex items-center justify-center px-2.5 py-1.5"
                style={{
                  background: cols === l.count ? "var(--accent)" : "transparent",
                  color: cols === l.count ? "var(--accent-ink)" : "var(--text-secondary)",
                }}
              >
                <Icon />
              </button>
            );
          })}
        </div>

        <div className="relative" ref={settingsRef}>
          <button
            type="button"
            title="Chart settings"
            onClick={() => setSettingsOpen((v) => !v)}
            className="flex items-center justify-center rounded-md border border-border px-2 py-1.5 text-secondary hover:text-primary"
          >
            <IconSettings />
          </button>
          {settingsOpen && (
            <div className="absolute right-0 top-[calc(100%+4px)] z-20 w-60 rounded-lg border border-border bg-surface p-2 shadow-lg">
              {settings.indicators.length > 0 && (
                <>
                  <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Indicators</p>
                  {settings.indicators.map((ind) => (
                    <label key={ind.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[12px] hover:bg-hover">
                      <input type="checkbox" checked={ind.visible} onChange={() => toggleIndicator(ind.id)} />
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: ind.color }} />
                      {ind.type}
                      {ind.length}
                    </label>
                  ))}
                </>
              )}
              <p className="mb-1.5 mt-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Show on chart</p>
              {TOGGLES.map((t) => (
                <label key={t.key} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[12px] hover:bg-hover">
                  <input type="checkbox" checked={settings[t.key]} onChange={() => toggle(t.key)} />
                  {t.label}
                </label>
              ))}
              <Link
                href="/settings/charts"
                className="mt-1.5 block border-t border-border px-1 pt-1.5 text-[11px] font-semibold text-accent hover:underline"
              >
                Add indicators, colors, spacing →
              </Link>
            </div>
          )}
        </div>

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

  const grid = fullscreen ? (
    <div className={`grid min-h-0 flex-1 gap-2 p-2 ${pane.colsClass} ${cols === 4 ? "grid-rows-2" : "grid-rows-1"}`}>
      {pagedVisible.map((it) => (
        <ChartTile
          key={it.symbol}
          symbol={it.symbol}
          label={it.label}
          size="lg"
          settings={settings}
          instances={instances}
          onInstancesChange={updateInstances}
          stretch
          interactive
        />
      ))}
      {pagedVisible.length === 0 && (
        <p className="col-span-full self-center py-8 text-center text-[12px] text-muted">No matches to chart.</p>
      )}
    </div>
  ) : (
    <div className={`grid min-h-0 flex-1 auto-rows-min gap-2 overflow-y-auto p-2 ${pane.colsClass}`}>
      {items.map((it) => (
        <ChartTile
          key={it.symbol}
          symbol={it.symbol}
          label={it.label}
          size="lg"
          settings={settings}
          instances={instances}
          onInstancesChange={updateInstances}
          interactive={false}
          onExpand={() => expandTo(it.symbol)}
        />
      ))}
      {items.length === 0 && <p className="col-span-full py-8 text-center text-[12px] text-muted">No matches to chart.</p>}
    </div>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-999 flex flex-col" style={{ background: "var(--bg-page)" }}>
        {toolbar}
        {grid}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {toolbar}
      {grid}
    </div>
  );
}
