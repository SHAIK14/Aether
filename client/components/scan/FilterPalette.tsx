"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { widgetKey, DESK_WIDGETS, type Widget } from "@/lib/scanAtoms";

export function FilterPalette({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (w: Widget) => void;
}) {
  const [q, setQ] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => {
    const n = q.trim().toLowerCase();
    return DESK_WIDGETS.filter(
      (w) => !n || w.label.toLowerCase().includes(n) || w.hint.toLowerCase().includes(n) || widgetKey(w).includes(n)
    ).slice(0, 12);
  }, [q]);

  useEffect(() => {
    if (open) {
      setQ("");
      requestAnimationFrame(() => ref.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) onClose();
        else document.dispatchEvent(new CustomEvent("aether-scan-palette"));
      }
      if (e.key === "Escape" && open) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[12vh]" onClick={onClose}>
      <div
        className="w-[min(440px,92vw)] overflow-hidden rounded-lg border border-border-strong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={ref}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Add filter — 1w, rs, sales, roe…"
          className="w-full border-b border-border bg-transparent px-3 py-2.5 text-[14px] outline-none"
        />
        <ul className="max-h-72 overflow-y-auto py-1">
          {hits.map((w) => (
            <li key={widgetKey(w)}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between px-3 py-1.5 text-left hover:bg-hover"
                onClick={() => {
                  onPick(w);
                  onClose();
                }}
              >
                <span className="text-[13px] font-medium">{w.label}</span>
                <span className="font-data text-[10px] text-muted">{w.hint}</span>
              </button>
            </li>
          ))}
          {!hits.length && <li className="px-3 py-4 text-[12px] text-muted">No match</li>}
        </ul>
        <div className="border-t border-border px-3 py-1.5 font-data text-[10px] text-muted">esc close · ⌘K toggle</div>
      </div>
    </div>
  );
}
