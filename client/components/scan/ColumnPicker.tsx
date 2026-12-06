"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  COL_BY_KEY,
  COL_GROUPS,
  DEFAULT_KEYS,
  defaultColPrefs,
  type ColPrefs,
  columnHint,
} from "@/lib/scanColumns";

export function ColumnPicker({
  prefs,
  onChange,
}: {
  prefs: ColPrefs;
  onChange: (p: ColPrefs) => void;
}) {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (r) setRect({ top: r.bottom + 6, right: window.innerWidth - r.right });
    };
    place();
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  const visible = new Set(prefs.visible);
  const shownCount = prefs.visible.length;

  const toggle = (key: string) => {
    if (COL_BY_KEY[key]?.locked) return;
    const next = new Set(visible);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange({ ...prefs, visible: prefs.order.filter((k) => next.has(k)) });
  };

  const move = (key: string, dir: -1 | 1) => {
    const order = [...prefs.order];
    const i = order.indexOf(key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    onChange({ order, visible: order.filter((k) => visible.has(k)) });
  };

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-semibold transition-colors ${
          open ? "border-primary text-primary" : "border-border text-secondary hover:border-primary hover:text-primary"
        }`}
        title="Choose columns"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
          <path d="M6.5 2.5v11M10 2.5v11" />
        </svg>
        Columns
        <span className="rounded-full bg-hover px-1.5 py-0.5 font-data text-xs text-secondary">{shownCount}</span>
      </button>

      {open &&
        rect &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popRef}
            style={{ position: "fixed", top: rect.top, right: rect.right }}
            className="z-[80] flex max-h-[70vh] w-[300px] flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <span className="font-data text-xs font-semibold text-secondary">Columns</span>
              <button
                type="button"
                onClick={() => onChange(defaultColPrefs())}
                className="font-data text-xs text-secondary underline decoration-border underline-offset-2 hover:text-primary"
              >
                Reset
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {COL_GROUPS.map((group) => {
                const keys = prefs.order.filter((k) => COL_BY_KEY[k]?.group === group);
                if (!keys.length) return null;
                return (
                  <div key={group} className="px-1 py-1">
                    <p className="px-2 py-1 font-data text-xs font-semibold text-muted">{group}</p>
                    {keys.map((key) => {
                      const col = COL_BY_KEY[key];
                      const on = visible.has(key);
                      return (
                        <div key={key} className="group flex items-center gap-2 rounded-md px-2 py-1 hover:bg-hover">
                          <label className={`flex items-center gap-2 ${col.locked ? "opacity-60" : "cursor-pointer"}`}>
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded-[4px] border ${
                                on ? "border-primary bg-primary text-page" : "border-border-strong text-transparent"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={col.locked}
                                onChange={() => toggle(key)}
                                className="sr-only"
                              />
                              <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
                                <path d="m2.5 6 2.5 2.5 4.5-5" />
                              </svg>
                            </span>
                            <span className={`text-[12px] ${on ? "font-medium text-primary" : "text-secondary"}`} title={columnHint(key)}>{col.label}</span>
                            {col.locked && <span className="font-data text-xs text-muted">fixed</span>}
                          </label>
                          <span className="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                            <button type="button" aria-label="Move up" onClick={() => move(key, -1)} className="rounded p-0.5 text-muted hover:text-primary">
                              <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M3 7.5 6 4.5 9 7.5" /></svg>
                            </button>
                            <button type="button" aria-label="Move down" onClick={() => move(key, 1)} className="rounded p-0.5 text-muted hover:text-primary">
                              <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M3 4.5 6 7.5 9 4.5" /></svg>
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <div className="border-t border-border px-3 py-1.5 font-data text-xs text-muted">
              {shownCount} shown · {DEFAULT_KEYS.length} default
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
