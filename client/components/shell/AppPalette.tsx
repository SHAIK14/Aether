"use client";

/** ⌘K anywhere in the app: jump to a stock (page or chart), any page, any scan preset,
 * or a data point's meaning. Pages that own ⌘K (chart, scan) handle it first. */

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { DATA } from "@/lib/dataDictionary";
import { PRESETS } from "@/lib/scanPresets";

type Item = {
  id: string;
  label: string;
  group: string;
  hint?: string;
  href: string;
  newTab?: boolean;
};

const PAGES: [string, string, string][] = [
  ["/", "Dashboard", "Shortlist, movers, market"],
  ["/chart", "Chart", "Full chart workspace"],
  ["/scan", "Scan", "Filter every stock"],
  ["/movers", "Movers", "Biggest moves and why"],
  ["/news", "News", "Stories and catalysts"],
  ["/earnings", "Earnings", "Results calendar and reactions"],
  ["/results", "Results season", "Grades, reactions, best industries"],
  ["/ipos", "IPO catalogue", "New listings, first bases, lock-ins"],
  ["/indices", "Indices", "Index members and moves"],
  ["/industries", "Industry Pulse", "Hot industries"],
  ["/groups", "Rotation Groups", "Industry ranks"],
  ["/analytics", "Sector", "Near highs, RS, above averages"],
  ["/sectors", "Sector Indices", "Conviction score, breadth"],
  ["/market", "Market", "The read, stage analysis, internals"],
  ["/breadth", "Breadth", "A/D line, McClellan, new highs"],
  ["/rotation", "Rotation", "Leading / lagging quadrants"],
  ["/deals", "Deals", "Bulk and block deals"],
  ["/flows", "FII / DII", "Institutional cash flows"],
  ["/studies", "Track record", "What each signal did after"],
  ["/explore", "Explore", "Sector → industry → stock"],
  ["/glossary", "Glossary", "What every number means"],
  ["/settings", "Settings", "Shariah filter, theme"],
];

const STATIC: Item[] = [
  ...PAGES.map(([href, label, hint]) => ({
    id: `p:${href}`,
    label,
    hint,
    group: "Page",
    href,
  })),
  ...PRESETS.map((p) => ({
    id: p.id,
    label: p.name,
    hint: p.folder,
    group: "Scan",
    href: `/scan?preset=${encodeURIComponent(p.id)}`,
  })),
  ...DATA.map((d) => ({
    id: `d:${d.key}`,
    label: `What is ${d.label}?`,
    hint: d.group,
    group: "Meaning",
    href: `/glossary?q=${encodeURIComponent(d.label)}`,
  })),
];

function score(label: string, q: string): number {
  const l = label.toLowerCase();
  if (l.startsWith(q)) return 3;
  if (l.includes(q)) return 2;
  return q.split(/\s+/).every((w) => l.includes(w)) ? 1 : 0;
}

export function AppPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const [stocks, setStocks] = useState<{ symbol: string; name: string }[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Bubbles to window last: a page that handled ⌘K itself has already called preventDefault.
      if (
        e.defaultPrevented ||
        !(e.metaKey || e.ctrlKey) ||
        e.key.toLowerCase() !== "k"
      )
        return;
      // Pages with their own ⌘K (chart workspace, scan) mark themselves; never open both.
      if (document.querySelector("[data-own-cmdk]")) return;
      e.preventDefault();
      setOpen((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQ("");
      setStocks([]);
      window.setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    const t = q.trim();
    if (!t) return setStocks([]);
    const id = window.setTimeout(() => {
      void api
        .stockSearch(t)
        .then((r) => setStocks(r.hits.slice(0, 5)))
        .catch(() => setStocks([]));
    }, 120);
    return () => window.clearTimeout(id);
  }, [q]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const stockItems: Item[] = stocks.flatMap((s) => [
      {
        id: `s:${s.symbol}`,
        label: `${s.symbol} · ${s.name}`,
        group: "Stock",
        hint: "page",
        href: `/stock/${encodeURIComponent(s.symbol)}`,
      },
      {
        id: `c:${s.symbol}`,
        label: `${s.symbol} in chart`,
        group: "Stock",
        hint: "new tab",
        href: `/chart?symbol=${encodeURIComponent(s.symbol)}`,
        newTab: true,
      },
    ]);
    const rest = t
      ? STATIC.map((x) => ({ x, sc: score(x.label, t) }))
          .filter((y) => y.sc > 0)
          .sort((a, b) => b.sc - a.sc)
          .map((y) => y.x)
      : STATIC.filter((x) => x.group === "Page");
    return [...stockItems, ...rest].slice(0, 40);
  }, [q, stocks]);

  useEffect(() => setI(0), [q, stocks]);

  if (!open) return null;
  const go = (it: Item | undefined) => {
    if (!it) return;
    setOpen(false);
    if (it.newTab) window.open(it.href, "_blank");
    else {
      router.push(it.href);
      // Same page, new query (e.g. glossary → glossary): tell the page, it stays mounted.
      window.dispatchEvent(new Event("aether:query"));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/35 pt-[12vh]"
      onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
    >
      <div className="w-[min(560px,92vw)] overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow-popover)]">
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Stock, page, scan or a term (e.g. RS rating)…"
          className="w-full border-b border-border bg-transparent px-4 py-3 text-[14px] outline-none"
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setI((x) => Math.min(x + 1, list.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setI((x) => Math.max(x - 1, 0));
            } else if (e.key === "Enter") go(list[i]);
          }}
        />
        <div className="max-h-[50vh] overflow-auto p-1">
          {list.length === 0 && (
            <div className="px-3 py-4 text-[12px] text-muted">
              Nothing matches.
            </div>
          )}
          {list.map((it, n) => (
            <div
              key={it.id}
              role="option"
              aria-selected={n === i}
              onMouseEnter={() => setI(n)}
              onMouseDown={(e) => {
                e.preventDefault();
                go(it);
              }}
              className={`flex cursor-pointer items-baseline gap-2 rounded-md px-3 py-1.5 text-[13px] ${n === i ? "bg-hover" : ""}`}
            >
              <span className="min-w-0 flex-1 truncate text-primary">
                {it.label}
              </span>
              {it.hint && (
                <span className="shrink-0 text-xs text-muted">{it.hint}</span>
              )}
              <span className="w-14 shrink-0 text-right text-[11px] text-muted">
                {it.group}
              </span>
            </div>
          ))}
        </div>
        <div className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
          ↑ ↓ move · Enter open · Esc close · ⌘K from any page
        </div>
      </div>
    </div>
  );
}
