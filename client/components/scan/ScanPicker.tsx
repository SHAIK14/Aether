"use client";

import { useRef, useState } from "react";
import { PRESET_FOLDERS, PRESETS, type ScanPreset } from "@/lib/scanPresets";
import type { SavedScan } from "@/lib/scanStore";

const HIDE = new Set([
  "preset:vcp",
  "preset:stage2",
  "preset:base-breakout",
  "preset:vol-squeeze",
  "preset:pocket-pivot",
  "preset:minervini",
  "preset:canslim",
]);

export function ScanPicker({
  name,
  activeId,
  defaultId,
  saved,
  onPickPreset,
  onPickSaved,
}: {
  name: string;
  activeId: string | null;
  defaultId: string | null;
  saved: SavedScan[];
  onPickPreset: (p: ScanPreset) => void;
  onPickSaved: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const leave = useRef<number>(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const openNow = () => {
    window.clearTimeout(leave.current);
    setOpen(true);
  };
  const closeSoon = () => {
    leave.current = window.setTimeout(() => setOpen(false), 140);
  };
  const closeAndReturnFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const shown = PRESETS.filter((p) => !HIDE.has(p.id));

  return (
    <div
      ref={rootRef}
      className="relative"
      onMouseEnter={openNow}
      onMouseLeave={closeSoon}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          closeAndReturnFocus();
        }
      }}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-[200px] items-center gap-1.5 rounded-md border border-border bg-page px-2 py-1 text-[12px] font-semibold text-primary"
        title="Open a screen"
      >
        <IconFolder />
        <span className="truncate">{name || "Untitled"}</span>
        <span className="text-muted">▾</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+4px)] z-[70] max-h-[min(420px,70vh)] w-64 overflow-auto rounded-xl border border-border bg-surface py-1 shadow-lg"
        >
          {PRESET_FOLDERS.map((folder) => {
            const rows = shown.filter((p) => p.folder === folder);
            if (!rows.length) return null;
            return (
              <div key={folder} className="px-1 pb-1">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted">{folder}</p>
                {rows.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="menuitem"
                    title={p.note}
                    onClick={() => {
                      onPickPreset(p);
                      setOpen(false);
                    }}
                    className={`flex w-full rounded-md px-2 py-1.5 text-left text-[12px] ${
                      activeId === p.id ? "is-selected-slab" : "text-primary hover:bg-hover"
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            );
          })}
          {saved.length > 0 && (
            <div className="border-t border-border px-1 pt-1">
              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Saved</p>
              {saved.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onPickSaved(s.id);
                    setOpen(false);
                  }}
                  className={`flex w-full rounded-md px-2 py-1.5 text-left text-[12px] ${
                    activeId === s.id ? "is-selected-slab" : "text-primary hover:bg-hover"
                  }`}
                >
                  {s.name}
                  {s.id === defaultId ? (
                    <span className="ml-auto text-[10px] text-muted" title="Opens by default">
                      Default
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function IconFolder() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M3 7h6l2 2h10v10H3V7Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
