"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TickNum } from "@/components/market/DeskViz";
import type { ScanSlice } from "@/lib/api";

const PANEL_W = 420;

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
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(PANEL_W, window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      setPos({ top: r.bottom + 6, left, width });
    };
    place();
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  const enter = () => {
    if (leave.current) clearTimeout(leave.current);
    setOpen(true);
  };
  const exit = () => {
    leave.current = setTimeout(() => setOpen(false), 140);
  };

  const share = universe > 0 ? hits / universe : 0;

  return (
    <div className="relative" onMouseEnter={enter} onMouseLeave={exit}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
          open ? "border-primary text-primary" : "border-border text-secondary hover:border-primary hover:text-primary"
        }`}
        title="Hit mix — the full result set, not just this page"
      >
        <IconMix />
        Overview
      </button>

      {open &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            role="group"
            aria-label="Screen hit mix"
            onMouseEnter={enter}
            onMouseLeave={exit}
            style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width }}
            className="z-[80] max-h-[min(70vh,32rem)] overflow-y-auto rounded-xl border border-border bg-surface p-3 shadow-xl"
          >
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Hits</p>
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
              <p className="mt-3 text-[12px] text-muted">Set a filter to see how the hits split across sectors.</p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-4">
                <BarCol title="Sectors" rows={sectors} />
                <BarCol title="Industries" rows={industries} sub />
              </div>
            )}
          </div>,
          document.body,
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
    <svg width="48" height="48" viewBox="0 0 48 48" role="img" aria-label={`${Math.round(t * 100)}% of the universe`}>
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
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</p>
      <ul className="space-y-1">
        {top.map((r) => {
          const full = sub && r.sector ? `${r.sector} · ${r.name}` : r.name;
          return (
            <li key={`${r.sector ?? ""}:${r.name}`} className="grid grid-cols-[minmax(0,1fr)_84px] items-center gap-2" title={full}>
              <span className="truncate text-[11px] text-primary">{r.name}</span>
              <span className="relative h-2 rounded-full bg-track">
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-primary opacity-70"
                  style={{ width: `${Math.max(6, (r.count / max) * 100)}%` }}
                />
              </span>
            </li>
          );
        })}
      </ul>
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
