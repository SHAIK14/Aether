"use client";

import { useEffect, useRef, useState } from "react";
import { TickNum } from "@/components/market/DeskViz";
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
    leave.current = window.setTimeout(() => setOpen(false), 140);
  };

  const share = universe > 0 ? hits / universe : 0;

  return (
    <div ref={wrap} className="relative" onMouseEnter={enter} onMouseLeave={exit}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-page px-2 py-1 text-[11px] font-semibold text-secondary hover:border-primary hover:text-primary"
        title="Hit mix — full set, not just this page"
      >
        <IconMix />
        Overview
      </button>
      {open && (
        <div
          role="dialog"
          className="absolute right-0 top-[calc(100%+6px)] z-[70] w-[min(420px,92vw)] rounded-xl border border-border bg-surface p-3 shadow-lg"
        >
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Hits</p>
              <p className="font-data text-[18px] font-semibold text-primary">
                <TickNum value={hits.toLocaleString("en-IN")} />
                <span className="ml-1 text-[11px] font-normal text-muted">
                  / {universe ? universe.toLocaleString("en-IN") : "—"}
                </span>
              </p>
            </div>
            <ShareRing share={share} />
          </div>
          {!sectors.length ? (
            <p className="mt-3 text-[12px] text-muted">Run a screen to see the mix.</p>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-4">
              <BarCol title="Sectors" rows={sectors} />
              <BarCol title="Industries" rows={industries} sub />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ShareRing({ share }: { share: number }) {
  const t = Math.min(1, Math.max(0, share));
  const r = 16;
  const c = 2 * Math.PI * r;
  const dash = c * t;
  return (
    <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden>
      <circle cx="24" cy="24" r={r} fill="none" stroke="var(--track)" strokeWidth="5" />
      <circle
        cx="24"
        cy="24"
        r={r}
        fill="none"
        stroke="var(--text-primary)"
        strokeWidth="5"
        strokeDasharray={`${dash} ${c}`}
        strokeLinecap="round"
        transform="rotate(-90 24 24)"
      />
      <text x="24" y="27" textAnchor="middle" fill="var(--text-primary)" fontSize="9" fontFamily="var(--font-ibm-plex-mono)">
        {`${Math.round(t * 100)}%`}
      </text>
    </svg>
  );
}

function BarCol({ title, rows, sub }: { title: string; rows: ScanSlice[]; sub?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  const top = rows.slice(0, 8);
  const W = 170;
  const rowH = 17;
  const H = top.length * rowH + 4;
  return (
    <div>
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">{title}</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-label={title}>
        {top.map((r, i) => {
          const y = i * rowH + 2;
          const w = Math.max(4, (r.count / max) * 88);
          const full = sub && r.sector ? `${r.sector} · ${r.name}` : r.name;
          const truncated = r.name.length > 12;
          return (
            <g key={`${r.sector ?? ""}:${r.name}`}>
              {truncated && <title>{full}</title>}
              <text x="0" y={y + 10} fill="var(--text-primary)" fontSize="10">
                {truncated ? `${r.name.slice(0, 11)}…` : r.name}
              </text>
              <rect x="70" y={y + 3} width="88" height="8" rx="2" fill="var(--track)" />
              <rect x="70" y={y + 3} width={w} height="8" rx="2" fill="var(--text-primary)" opacity={0.72} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function IconMix() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M4 18V8m5 10V4m5 14v-6m5 6V10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
