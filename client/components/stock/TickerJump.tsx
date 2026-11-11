"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export function TickerJump({ initial = "" }: { initial?: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<{ symbol: string; name: string }[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (q.trim().length < 1) {
      setHits([]);
      return;
    }
    const t = window.setTimeout(() => {
      void api.stockSearch(q.trim()).then((r) => setHits(r.hits)).catch(() => setHits([]));
    }, 160);
    return () => window.clearTimeout(t);
  }, [q]);

  const go = (sym: string) => {
    setOpen(false);
    router.push(`/stock/${encodeURIComponent(sym)}`);
  };

  return (
    <div className="relative w-full max-w-xs">
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value.toUpperCase());
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) go(hits[0].symbol);
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="TCS, RELIANCE…"
        className="w-full rounded-lg border border-border bg-page px-2.5 py-1.5 font-data text-xs text-primary"
        aria-label="Jump to stock"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && hits.length > 0}
        aria-controls="ticker-jump-results"
      />
      {open && hits.length > 0 && (
        <ul id="ticker-jump-results" role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-surface shadow-lg">
          {hits.map((h) => (
            <li key={h.symbol}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="flex min-h-11 w-full flex-col justify-center px-2.5 py-1.5 text-left hover:bg-hover"
                onClick={() => go(h.symbol)}
              >
                <span className="font-data text-[12px] font-semibold">{h.symbol}</span>
                <span className="truncate text-xs text-muted">{h.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
