"use client";

import { useMemo, useState, type PointerEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { FiiDay, SectorRotation } from "@/lib/api";
import { fmtDateShort } from "@/lib/format";
import { QUADRANT_LABEL } from "@/lib/rotation";

function q(path: string, params: Record<string, string | undefined>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) s.set(k, v);
  }
  const qs = s.toString();
  return qs ? `${path}?${qs}` : path;
}

export function TickNum({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) return <span className={className}>{value}</span>;
  return (
    <motion.span
      key={value}
      initial={{ opacity: 0.35, y: 4, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.25 }}
      className={className}
    >
      {value}
    </motion.span>
  );
}

/** Compact RRG — same axes as /rotation, dashboard scale. */
export function RotationScatter({ rows }: { rows: SectorRotation[] }) {
  const pts = rows.filter((r) => r.rs_ratio != null && r.rs_momentum != null);
  const [hi, setHi] = useState<string | null>(null);
  const W = 360;
  const H = 280;
  const PAD = 28;

  const { xAt, yAt, x100, y0 } = useMemo(() => {
    const ratios = pts.map((p) => p.rs_ratio as number);
    const moms = pts.map((p) => p.rs_momentum as number);
    const rMin = Math.min(96, ...ratios, 100);
    const rMax = Math.max(104, ...ratios, 100);
    const mMin = Math.min(-1.2, ...moms, 0);
    const mMax = Math.max(1.2, ...moms, 0);
    return {
      xAt: (r: number) => PAD + ((r - rMin) / (rMax - rMin || 1)) * (W - PAD * 2),
      yAt: (m: number) => H - PAD - ((m - mMin) / (mMax - mMin || 1)) * (H - PAD * 2),
      x100: PAD + ((100 - rMin) / (rMax - rMin || 1)) * (W - PAD * 2),
      y0: H - PAD - ((0 - mMin) / (mMax - mMin || 1)) * (H - PAD * 2),
    };
  }, [pts]);

  const active = pts.find((p) => p.sector === hi) ?? null;
  // Label the most extreme sectors permanently (the ones worth reading), skipping
  // any label that would collide with one already placed; the rest show on hover/focus.
  const placed = useMemo(() => {
    const FONT = 12;
    const dist = (p: SectorRotation) => Math.hypot(((p.rs_ratio as number) - 100) / 2, (p.rs_momentum as number) / 0.6);
    const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
    const out = new Map<string, { x: number; anchor: "start" | "end"; text: string }>();
    for (const p of [...pts].sort((a, b) => dist(b) - dist(a))) {
      if (out.size >= 6) break;
      const cx = xAt(p.rs_ratio as number);
      const cy = yAt(p.rs_momentum as number);
      const text = p.sector.length > 20 ? `${p.sector.slice(0, 18)}…` : p.sector;
      const w = text.length * FONT * 0.56;
      for (const anchor of ["start", "end"] as const) {
        const x = anchor === "start" ? cx + 8 : cx - 8;
        const box = { x0: anchor === "start" ? x : x - w, x1: anchor === "start" ? x + w : x, y0: cy - FONT, y1: cy + 4 };
        if (box.x0 < 2 || box.x1 > W - 2) continue;
        // keep clear of other labels and of every dot
        if (boxes.some((o) => box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0)) continue;
        if (pts.some((q2) => q2 !== p && (() => { const qx = xAt(q2.rs_ratio as number); const qy = yAt(q2.rs_momentum as number); return qx > box.x0 - 4 && qx < box.x1 + 4 && qy > box.y0 - 4 && qy < box.y1 + 4; })())) continue;
        boxes.push(box);
        out.set(p.sector, { x, anchor, text });
        break;
      }
    }
    return out;
  }, [pts, xAt, yAt]);

  return (
    <div className="flex h-full min-h-[220px] flex-col">
      <p className="mb-1 min-h-[16px] text-xs text-muted" aria-live="polite">
        {active
          ? `${active.sector} · RS ${active.rs_ratio?.toFixed(1)} · momentum ${active.rs_momentum != null && active.rs_momentum >= 0 ? "+" : ""}${active.rs_momentum?.toFixed(2)} · ${active.quadrant ? QUADRANT_LABEL[active.quadrant] : ""}`
          : "Hover or focus a dot for details. Click to open Rotation."}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="min-h-0 w-full flex-1" role="group" aria-label="Sector rotation: relative strength vs momentum">
        <rect x={x100} y={PAD} width={Math.max(0, W - PAD - x100)} height={Math.max(0, y0 - PAD)} fill={QUAD_COLOR.leading} opacity={0.07} />
        <rect x={PAD} y={PAD} width={Math.max(0, x100 - PAD)} height={Math.max(0, y0 - PAD)} fill={QUAD_COLOR.improving} opacity={0.07} />
        <rect x={PAD} y={y0} width={Math.max(0, x100 - PAD)} height={Math.max(0, H - PAD - y0)} fill={QUAD_COLOR.lagging} opacity={0.07} />
        <rect x={x100} y={y0} width={Math.max(0, W - PAD - x100)} height={Math.max(0, H - PAD - y0)} fill={QUAD_COLOR.weakening} opacity={0.07} />
        <line x1={x100} y1={PAD} x2={x100} y2={H - PAD} stroke="var(--border-strong)" />
        <line x1={PAD} y1={y0} x2={W - PAD} y2={y0} stroke="var(--border-strong)" />
        <text x={W - PAD} y={PAD + 12} textAnchor="end" fill="var(--text-muted)" fontSize="12" fontWeight="600">
          Leading
        </text>
        <text x={PAD} y={PAD + 12} fill="var(--text-muted)" fontSize="12" fontWeight="600">
          Improving
        </text>
        <text x={PAD} y={H - PAD + 14} fill="var(--text-muted)" fontSize="12" fontWeight="600">
          Lagging
        </text>
        <text x={W - PAD} y={H - PAD + 14} textAnchor="end" fill="var(--text-muted)" fontSize="12" fontWeight="600">
          Weakening
        </text>
        {pts.map((p) => {
          const cx = xAt(p.rs_ratio as number);
          const cy = yAt(p.rs_momentum as number);
          const on = hi === p.sector;
          const color = p.quadrant ? QUAD_COLOR[p.quadrant] : "var(--text-muted)";
          const flip = cx > W * 0.66;
          return (
            <a
              key={p.sector}
              href={q("/rotation", { sector: p.sector })}
              aria-label={`${p.sector}, ${p.quadrant ? QUADRANT_LABEL[p.quadrant] : "unclassified"}`}
              onFocus={() => setHi(p.sector)}
              onBlur={() => setHi(null)}
            >
              <circle
                cx={cx}
                cy={cy}
                r={on ? 7 : 5}
                fill={color}
                stroke="var(--bg-surface)"
                strokeWidth={1.5}
                opacity={hi && !on ? 0.3 : 1}
                onPointerEnter={() => setHi(p.sector)}
                onPointerLeave={() => setHi(null)}
              />
              {(on || placed.has(p.sector)) && (
                <text
                  x={on && !placed.has(p.sector) ? (flip ? cx - 9 : cx + 9) : placed.get(p.sector)!.x}
                  y={cy + 4}
                  textAnchor={on && !placed.has(p.sector) ? (flip ? "end" : "start") : placed.get(p.sector)!.anchor}
                  fill={on ? "var(--text-primary)" : "var(--text-secondary)"}
                  fontSize="12"
                  fontWeight={on ? 600 : 500}
                  pointerEvents="none"
                >
                  {on ? p.sector : placed.get(p.sector)!.text}
                </text>
              )}
            </a>
          );
        })}
      </svg>
    </div>
  );
}

/** One meaning per colour: gain/loss hues for leading/lagging, accent for
 * improving (turning up), warning amber for weakening (rolling over). */
const QUAD_COLOR: Record<string, string> = {
  leading: "var(--up)",
  improving: "var(--accent)",
  weakening: "var(--warning)",
  lagging: "var(--down)",
};

export function FlowArea({ series, field }: { series: FiiDay[]; field: "fii_net_cr" | "dii_net_cr" }) {
  const vals = series.map((d) => (d[field] != null ? parseFloat(d[field] as string) : 0));
  const [hi, setHi] = useState<number | null>(null);
  const W = 280;
  const H = 72;
  const padL = 0;
  const min = Math.min(...vals, 0);
  const max = Math.max(...vals, 1);
  const span = max - min || 1;
  const n = vals.length;
  const xy = (v: number, i: number) => {
    const x = padL + (i / Math.max(1, n - 1)) * W;
    const y = 6 + (H - 12) - ((v - min) / span) * (H - 12);
    return { x, y };
  };
  const pts = vals.map((v, i) => xy(v, i));
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  const area = `${line} L${pts[pts.length - 1]?.x ?? 0},${H} L0,${H} Z`;
  const zeroY = 6 + (H - 12) - ((0 - min) / span) * (H - 12);
  const i = hi ?? n - 1;
  const last = vals[i] ?? 0;
  const up = last >= 0;

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    setHi(Math.min(n - 1, Math.max(0, Math.round((x / W) * (n - 1)))));
  }

  return (
    <div>
      <div className="flex items-baseline justify-between font-data text-xs text-muted">
        <span>{series[i] ? fmtDateShort(series[i].trade_date) : ""}</span>
        <span className={up ? "text-up" : "text-down"}>
          {last >= 0 ? "+" : ""}
          {last.toFixed(0)}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full" preserveAspectRatio="none" onPointerMove={onMove} onPointerLeave={() => setHi(null)}>
        <line x1={0} x2={W} y1={zeroY} y2={zeroY} stroke="var(--text-primary)" strokeOpacity={0.2} strokeDasharray="3 3" />
        <path d={area} fill={up ? "color-mix(in srgb, var(--up) 22%, transparent)" : "color-mix(in srgb, var(--down) 22%, transparent)"} />
        <path d={line} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="1.6" />
        {pts[i] && (
          <>
            <line x1={pts[i].x} x2={pts[i].x} y1={4} y2={H - 2} stroke="var(--text-primary)" strokeOpacity={0.25} />
            <circle cx={pts[i].x} cy={pts[i].y} r="2.6" fill="var(--bg-surface)" stroke={up ? "var(--up)" : "var(--down)"} />
          </>
        )}
      </svg>
    </div>
  );
}

export function MoveBar({ pct }: { pct: number }) {
  const w = Math.min(100, Math.abs(pct) * 8);
  return (
    <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-page">
      <span
        className="block h-full rounded-full"
        style={{
          width: `${w}%`,
          background: pct >= 0 ? "var(--up)" : "var(--down)",
        }}
      />
    </span>
  );
}
