"use client";

import { useEffect, useRef, useState } from "react";
import { IconEye, IconEyeOff, IconLayers, IconPlus, IconSettings, IconTrash } from "@/components/charts/LayoutIcons";
import {
  INDICATOR_LABELS,
  newIndicatorInstance,
  summarize,
  type IndicatorInstance,
  type IndicatorType,
} from "@/components/charts/indicatorInstances";
import { loadLayouts, newLayoutId, saveLayouts, type ChartLayout } from "@/components/charts/chartLayouts";

const ALL_TYPES: IndicatorType[] = ["pocketPivotVolume", "alphaOutperform", "epsTable", "rsi", "macd", "bollinger"];

export function IndicatorLegend({
  instances,
  onChange,
  onOpenSettings,
  maSlots = [],
  onToggleMa,
  onOpenAllSettings,
  defaultCollapsed = false,
}: {
  instances: IndicatorInstance[];
  onChange: (next: IndicatorInstance[]) => void;
  onOpenSettings: (id: string) => void;
  maSlots?: { id: string; type: string; length: number; color: string; visible: boolean }[];
  onToggleMa?: (id: string) => void;
  onOpenAllSettings?: () => void;
  defaultCollapsed?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [addOpen, setAddOpen] = useState(false);
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [layouts, setLayouts] = useState<ChartLayout[]>([]);
  const [newLayoutName, setNewLayoutName] = useState("");
  const addRef = useRef<HTMLDivElement | null>(null);
  const layoutsRef = useRef<HTMLDivElement | null>(null);
  const availableToAdd = ALL_TYPES.filter((t) => !instances.some((i) => i.type === t));

  useEffect(() => {
    setLayouts(loadLayouts());
  }, []);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (addRef.current && !addRef.current.contains(e.target as Node)) setAddOpen(false);
      if (layoutsRef.current && !layoutsRef.current.contains(e.target as Node)) setLayoutsOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function toggleVisible(id: string) {
    onChange(instances.map((i) => (i.id === id ? { ...i, visible: !i.visible } : i)));
  }
  function remove(id: string) {
    onChange(instances.filter((i) => i.id !== id));
  }
  function add(type: IndicatorType) {
    onChange([...instances, newIndicatorInstance(type)]);
    setAddOpen(false);
  }
  function applyLayout(layout: ChartLayout) {
    onChange(layout.instances);
    setLayoutsOpen(false);
  }
  function saveCurrentLayout() {
    const name = newLayoutName.trim();
    if (!name) return;
    const next = [...layouts, { id: newLayoutId(), name, instances }];
    setLayouts(next);
    saveLayouts(next);
    setNewLayoutName("");
  }
  function deleteLayout(id: string) {
    const next = layouts.filter((l) => l.id !== id);
    setLayouts(next);
    saveLayouts(next);
  }

  return (
    <div className="pointer-events-auto absolute left-1 top-1 z-20 max-w-[calc(100%-8px)]">
      <div className="flex items-start gap-0.5">
        <button
          type="button"
          title={collapsed ? "Show indicator names" : "Hide indicator names"}
          onClick={() => setCollapsed((v) => !v)}
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-border bg-surface/90 font-data text-[10px] text-muted backdrop-blur-sm hover:text-primary"
        >
          {collapsed ? "▾" : "▴"}
        </button>
        {!collapsed && (
          <div className="flex min-w-0 flex-wrap items-center gap-0.5">
            {maSlots
              .filter((m) => m.visible)
              .map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={`${m.type}${m.length}`}
                  onClick={() => onToggleMa?.(m.id)}
                  className="flex items-center gap-1 rounded bg-surface/85 px-1.5 py-0.5 font-data text-[10px] font-semibold text-primary backdrop-blur-sm"
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: m.color }} aria-hidden />
                  {m.type}
                  {m.length}
                </button>
              ))}
            {instances.map((inst) => (
              <div
                key={inst.id}
                className="group flex items-center gap-1 rounded bg-surface/85 px-1.5 py-0.5 font-data text-[10px] backdrop-blur-sm"
                style={{ opacity: inst.visible ? 1 : 0.45 }}
              >
                <span className="font-semibold text-primary">{INDICATOR_LABELS[inst.type]}</span>
                <span className="hidden text-muted md:inline">{summarize(inst)}</span>
                <span className="hidden items-center gap-0.5 group-hover:flex">
                  <button type="button" title={inst.visible ? "Hide" : "Show"} onClick={() => toggleVisible(inst.id)} className="text-muted hover:text-primary">
                    {inst.visible ? <IconEye /> : <IconEyeOff />}
                  </button>
                  <button type="button" title="Settings" onClick={() => onOpenSettings(inst.id)} className="text-muted hover:text-primary">
                    <IconSettings />
                  </button>
                  <button type="button" title="Remove" onClick={() => remove(inst.id)} className="text-muted hover:text-down">
                    <IconTrash />
                  </button>
                </span>
              </div>
            ))}
            {availableToAdd.length > 0 && (
              <div className="relative" ref={addRef}>
                <button
                  type="button"
                  title="Add indicator"
                  onClick={() => setAddOpen((v) => !v)}
                  className="flex items-center gap-1 rounded bg-surface/85 px-1.5 py-0.5 font-data text-[10px] text-muted backdrop-blur-sm hover:text-primary"
                >
                  <IconPlus />
                  Add
                </button>
                {addOpen && (
                  <div className="absolute left-0 top-[calc(100%+4px)] z-30 w-56 rounded-lg border border-border bg-surface p-1 shadow-lg">
                    {availableToAdd.map((t) => (
                      <button key={t} type="button" onClick={() => add(t)} className="block w-full rounded px-2 py-1.5 text-left text-[12px] hover:bg-hover">
                        {INDICATOR_LABELS[t]}
                      </button>
                    ))}
                    {onOpenAllSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenAllSettings();
                          setAddOpen(false);
                        }}
                        className="mt-0.5 block w-full border-t border-border px-2 py-1.5 text-left text-[12px] font-semibold hover:bg-hover"
                      >
                        All settings…
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="relative" ref={layoutsRef}>
              <button
                type="button"
                title="Chart layouts"
                onClick={() => setLayoutsOpen((v) => !v)}
                className="flex items-center gap-1 rounded bg-surface/85 px-1.5 py-0.5 font-data text-[10px] text-muted backdrop-blur-sm hover:text-primary"
              >
                <IconLayers />
              </button>
              {layoutsOpen && (
                <div className="absolute left-0 top-[calc(100%+4px)] z-30 w-60 rounded-lg border border-border bg-surface p-1.5 shadow-lg">
                  {layouts.map((l) => (
                    <div key={l.id} className="group flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-hover">
                      <button type="button" onClick={() => applyLayout(l)} className="flex-1 truncate text-left text-[12px]">
                        {l.name}
                      </button>
                      <button type="button" title="Delete layout" onClick={() => deleteLayout(l.id)} className="hidden text-muted hover:text-down group-hover:block">
                        <IconTrash />
                      </button>
                    </div>
                  ))}
                  <form
                    className="flex items-center gap-1 border-t border-border pt-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveCurrentLayout();
                    }}
                  >
                    <input
                      type="text"
                      value={newLayoutName}
                      onChange={(e) => setNewLayoutName(e.target.value)}
                      placeholder="Save current as…"
                      className="w-full min-w-0 rounded-md border border-border bg-page px-1.5 py-1 font-data text-[11px] text-primary placeholder:text-muted"
                    />
                    <button type="submit" className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] font-semibold text-secondary hover:text-primary">
                      Save
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
