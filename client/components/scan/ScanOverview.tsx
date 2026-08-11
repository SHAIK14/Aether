"use client";

import { useEffect, useRef, useState } from "react";
import type { ScanSlice } from "@/lib/api";

export function ScanOverview({
  hits,
  universe,
  sectors,
  industries,
}: {
  hits: number;
  universe: number;
  sectors: ScanSlice[];
  industries: ScanSlice[];
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const leave = useRef<number>(0);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const enter = () => {
    window.clearTimeout(leave.current);
    setOpen(true);
  };
  const exit = () => {
    leave.current = window.setTimeout(() => setOpen(false), 180);
  };

  const maxSec = sectors[0]?.count ?? 1;
  const maxInd = industries[0]?.count ?? 1;

  return (
    <div ref={wrap} className="relative" onMouseEnter={enter} onMouseLeave={exit}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded-md border border-border bg-page px-2 py-1 text-[11px] font-semibold text-secondary hover:border-primary hover:text-primary"
        title="Sector and industry mix of every name that passed"
      >
        <IconPie />
        Overview
      </button>
      {open && (
        <div
          role="dialog"
          className="absolute right-0 top-[calc(100%+6px)] z-[70] w-[340px] rounded-lg border border-border bg-surface p-3 shadow-lg"
        >
          <p className="text-[11px] font-semibold text-primary">
            {hits.toLocaleString("en-IN")} names
            <span className="ml-1 font-normal text-muted">
              of {universe ? universe.toLocaleString("en-IN") : "—"} · full hit set, not just the table
            </span>
          </p>
          {!sectors.length ? (
            <p className="mt-2 text-[11px] text-muted">Run a screen to see the mix.</p>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-3">
              <SliceCol title="Sectors" rows={sectors} max={maxSec} />
              <SliceCol title="Industries" rows={industries} max={maxInd} sub />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SliceCol({
  title,
  rows,
  max,
  sub,
}: {
  title: string;
  rows: ScanSlice[];
  max: number;
  sub?: boolean;
}) {
  return (
    <div>
      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">{title}</p>
      <ul className="space-y-1">
        {rows.slice(0, 10).map((r) => (
          <li key={`${r.sector ?? ""}:${r.name}`} title={sub && r.sector ? `${r.sector} · ${r.name}` : r.name}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[11px] text-primary">{r.name}</span>
              <span className="font-data shrink-0 text-[10px] text-secondary">{r.count}</span>
            </div>
            <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-hover">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.max(6, (r.count / max) * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function IconPie() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 3a9 9 0 1 0 9 9h-9V3Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M12 3a9 9 0 0 1 9 9h-9V3Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
