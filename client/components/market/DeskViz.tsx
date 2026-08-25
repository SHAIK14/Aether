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

  return (
    <div className="flex h-full min-h-[220px] flex-col">
      <p className="mb-1 min-h-[14px] font-data text-[11px] text-muted">
        {active
          ? `${active.sector} · RS ${active.rs_ratio?.toFixed(1)} · mom ${active.rs_momentum != null && active.rs_momentum >= 0 ? "+" : ""}${active.rs_momentum?.toFixed(2)} · ${active.quadrant ? QUADRANT_LABEL[active.quadrant] : ""}`
          : "Hover a sector · click opens rotation"}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="min-h-0 w-full flex-1" aria-label="RS rotation">
        <rect x={x100} y={PAD} width={Math.max(0, W - PAD - x100)} height={Math.max(0, y0 - PAD)} fill="var(--up)" opacity={0.06} />
        <rect x={PAD} y={PAD} width={Math.max(0, x100 - PAD)} height={Math.max(0, y0 - PAD)} fill="var(--series-focus)" opacity={0.05} />
        <rect x={PAD} y={y0} width={Math.max(0, x100 - PAD)} height={Math.max(0, H - PAD - y0)} fill="var(--down)" opacity={0.06} />
        <line x1={x100} y1={PAD} x2={x100} y2={H - PAD} stroke="var(--border-strong)" />
        <line x1={PAD} y1={y0} x2={W - PAD} y2={y0} stroke="var(--border-strong)" />
        <text x={W - PAD} y={PAD + 10} textAnchor="end" fill="var(--text-muted)" fontSize="9">
          Leading
        </text>
        <text x={PAD} y={PAD + 10} fill="var(--text-muted)" fontSize="9">
          Improving
        </text>
        <text x={PAD} y={H - PAD + 12} fill="var(--text-muted)" fontSize="9">
          Lagging
        </text>
        <text x={W - PAD} y={H - PAD + 12} textAnchor="end" fill="var(--text-muted)" fontSize="9">
          Weakening
        </text>
        {pts.map((p) => {
          const cx = xAt(p.rs_ratio as number);
          const cy = yAt(p.rs_momentum as number);
          const on = hi === p.sector;
          const lead = p.quadrant === "leading";
          return (
            <a key={p.sector} href={q("/rotation", { sector: p.sector })}>
              <circle
                cx={cx}
                cy={cy}
                r={on ? 7 : 5}
                fill={lead ? "var(--up)" : "var(--series-focus)"}
                opacity={hi && !on ? 0.28 : 0.92}
                onPointerEnter={() => setHi(p.sector)}
                onPointerLeave={() => setHi(null)}
              />
              {(on || pts.length <= 12) && (
                <text
                  x={cx + 8}
                  y={cy + 3}
                  fill="var(--text-primary)"
                  fontSize="9"
                  pointerEvents="none"
                >
                  {p.sector}
                </text>
              )}
            </a>
          );
        })}
      </svg>
    </div>
  );
}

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
      <div className="flex items-baseline justify-between font-data text-[10px] text-muted">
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
