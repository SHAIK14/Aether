"use client";

/** Copy a list of stocks (three formats) or open them all in the chart. */

import { useEffect, useRef, useState } from "react";
import { openInChart } from "@/lib/chartEngine/handoff";

export type ListItem = { symbol: string; line?: string };

const FORMATS = [
  { id: "lines", label: "Symbols with reasons" },
  { id: "symbols", label: "Symbols only (comma)" },
  { id: "tv", label: "TradingView list (NSE:)" },
] as const;
type Format = (typeof FORMATS)[number]["id"];

export function listText(items: ListItem[], format: Format, title?: string): string {
  if (format === "symbols") return items.map((i) => i.symbol).join(", ");
  if (format === "tv") return items.map((i) => `NSE:${i.symbol}`).join(",");
  const body = items.map((i) => (i.line ? `${i.symbol} — ${i.line}` : i.symbol)).join("\n");
  return title ? `${title}\n${body}` : body;
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / insecure origin: a hidden textarea and execCommand.
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

const btn = "inline-flex h-6 items-center gap-1 rounded-md border border-border px-2 text-[11px] font-medium text-secondary hover:bg-hover hover:text-primary disabled:opacity-40";

export function ListActions({ name, items, chart = true }: { name: string; items: ListItem[]; chart?: boolean }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const run = async (f: Format) => {
    setOpen(false);
    const ok = await copy(listText(items, f, name));
    setDone(ok ? `Copied ${items.length}` : "Copy failed");
    window.setTimeout(() => setDone(null), 1600);
  };

  const empty = items.length === 0;
  return (
    <div ref={ref} className="relative inline-flex items-center gap-1">
      <button type="button" className={btn} disabled={empty} onClick={() => void run("lines")} title="Copy symbols with their reasons">
        {done ?? "Copy"}
      </button>
      <button type="button" className={`${btn} px-1`} disabled={empty} onClick={() => setOpen((x) => !x)} aria-label="More copy formats" aria-expanded={open}>
        ▾
      </button>
      {chart && (
        <button type="button" className={btn} disabled={empty} onClick={() => openInChart(name, items.map((i) => i.symbol))} title="Open all in the chart, as a list">
          Chart ↗
        </button>
      )}
      {open && (
        <div className="absolute right-0 top-7 z-20 min-w-48 rounded-md border border-border bg-surface py-1 shadow-[var(--shadow-popover)]">
          {FORMATS.map((f) => (
            <button key={f.id} type="button" className="block w-full px-3 py-1.5 text-left text-[12px] hover:bg-hover" onClick={() => void run(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
