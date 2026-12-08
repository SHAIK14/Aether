"use client";

/** Small line charts that read together (dataviz skill: 2px lines, 10% area wash for a
 * single series, hairline recessive grid, one axis, crosshair + one tooltip listing
 * every series). Charts inside one <HoverSync> share the hovered day, so pointing at a
 * date in one chart shows that date in all of them. ←/→ move the day when focused. */

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Sync = { idx: number | null; set(i: number | null): void };
const SyncCtx = createContext<Sync | null>(null);

export function HoverSync({ children }: { children: ReactNode }) {
  const [idx, set] = useState<number | null>(null);
  const v = useMemo(() => ({ idx, set }), [idx]);
  return <SyncCtx.Provider value={v}>{children}</SyncCtx.Provider>;
}

export type LineSeries = { key: string; label: string; values: (number | null)[]; color: string };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const fmtTick = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { month: "short" });

function niceTicks(lo: number, hi: number, n = 3): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) ?? mag * 10;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

export function LineChart({
  dates,
  series,
  height = 160,
  baseline,
  area,
  format = (v) => v.toLocaleString("en-IN", { maximumFractionDigits: 1 }),
  extra,
  label,
}: {
  dates: string[];
  series: LineSeries[];
  height?: number;
  /** A reference value drawn as a slightly stronger hairline (0, 1, 50%…). */
  baseline?: number;
  /** Wash under a single series. */
  area?: boolean;
  format?: (v: number) => string;
  /** Extra tooltip rows for the hovered day (e.g. the index close). */
  extra?: (i: number) => { label: string; value: string }[];
  /** Accessible summary of what the chart shows. */
  label: string;
}) {
  const sync = useContext(SyncCtx);
  const [localIdx, setLocalIdx] = useState<number | null>(null);
  const idx = sync ? sync.idx : localIdx;
  const setIdx = sync ? sync.set : setLocalIdx;
  const [ref, width] = useWidth<HTMLDivElement>();

  const padL = 40;
  const padR = 8;
  const padT = 8;
  const padB = 20;
  const W = Math.max(0, width);
  const H = height;
  const n = dates.length;

  const { lo, hi } = useMemo(() => {
    const all = series.flatMap((s) => s.values.filter((v): v is number => v != null && Number.isFinite(v)));
    if (baseline != null) all.push(baseline);
    if (!all.length) return { lo: 0, hi: 1 };
    let a = Math.min(...all);
    let b = Math.max(...all);
    const pad = (b - a || Math.abs(b) || 1) * 0.08;
    a -= pad;
    b += pad;
    return { lo: a, hi: b };
  }, [series, baseline]);

  const x = (i: number) => padL + (n <= 1 ? 0 : (i / (n - 1)) * (W - padL - padR));
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo || 1)) * (H - padT - padB);
  const ticks = niceTicks(lo, hi, 3);

  const paths = series.map((s) => {
    let d = "";
    let pen = false;
    s.values.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) return void (pen = false);
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  });

  // Month ticks: first session of each month, thinned to fit.
  const months = useMemo(() => {
    const out: number[] = [];
    for (let i = 1; i < n; i++) if (dates[i].slice(5, 7) !== dates[i - 1].slice(5, 7)) out.push(i);
    const room = Math.max(1, Math.floor((W - padL) / 56));
    const every = Math.ceil(out.length / room);
    return out.filter((_, k) => k % every === 0);
  }, [dates, n, W]);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = Math.round(((px - padL) / (W - padL - padR)) * (n - 1));
    setIdx(Math.max(0, Math.min(n - 1, i)));
  };

  const hovered = idx != null && idx < n ? idx : null;
  const tipLeft = hovered != null ? x(hovered) : 0;
  const latest = n - 1;

  return (
    <div ref={ref} className="relative w-full" style={{ height: H }}>
      {W > 0 && (
        <svg
          width={W}
          height={H}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerMove={onMove}
          onPointerLeave={() => setIdx(null)}
          onFocus={() => setIdx(latest)}
          onBlur={() => setIdx(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const cur = idx ?? latest;
            setIdx(Math.max(0, Math.min(latest, cur + (e.key === "ArrowRight" ? 1 : -1))));
          }}
          className="block touch-none outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-[var(--active-mark)]"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={1} />
              <text x={padL - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--text-muted)] text-[11px] tabular-nums">
                {format(t)}
              </text>
            </g>
          ))}
          {baseline != null && <line x1={padL} x2={W - padR} y1={y(baseline)} y2={y(baseline)} stroke="var(--border-strong)" strokeWidth={1} />}
          {months.map((i) => (
            <text key={i} x={x(i)} y={H - 4} textAnchor="middle" className="fill-[var(--text-muted)] text-[11px]">
              {fmtTick(dates[i])}
            </text>
          ))}
          {area && series[0] && paths[0] && (
            <path d={`${paths[0]}L${x(latest).toFixed(1)},${y(baseline ?? lo).toFixed(1)}L${x(series[0].values.findIndex((v) => v != null)).toFixed(1)},${y(baseline ?? lo).toFixed(1)}Z`} fill={series[0].color} opacity={0.1} />
          )}
          {series.map((s, k) => (
            <path key={s.key} d={paths[k]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {/* end dots with a surface ring */}
          {series.map((s) => {
            const v = s.values[latest];
            return v == null ? null : <circle key={s.key} cx={x(latest)} cy={y(v)} r={4} fill={s.color} stroke="var(--bg-surface)" strokeWidth={2} />;
          })}
          {hovered != null && (
            <g pointerEvents="none">
              <line x1={x(hovered)} x2={x(hovered)} y1={padT} y2={H - padB} stroke="var(--text-muted)" strokeWidth={1} />
              {series.map((s) => {
                const v = s.values[hovered];
                return v == null ? null : <circle key={s.key} cx={x(hovered)} cy={y(v)} r={4} fill={s.color} stroke="var(--bg-surface)" strokeWidth={2} />;
              })}
            </g>
          )}
        </svg>
      )}
      {hovered != null && W > 0 && (
        <div
          role="status"
          className="kit-card pointer-events-none absolute top-1 z-20 min-w-40 px-3 py-2 text-[12px] shadow-[var(--shadow-popover)]"
          style={tipLeft > W / 2 ? { right: W - tipLeft + 10 } : { left: tipLeft + 10 }}
        >
          <div className="mb-1 text-muted">{fmtDate(dates[hovered])}</div>
          {series.map((s) => {
            const v = s.values[hovered];
            return (
              <div key={s.key} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 text-secondary">
                  {series.length > 1 && <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: s.color }} aria-hidden />}
                  {s.label}
                </span>
                <span className="num font-semibold text-primary">{v == null ? "—" : format(v)}</span>
              </div>
            );
          })}
          {extra?.(hovered).map((r) => (
            <div key={r.label} className="flex justify-between gap-4 text-muted">
              <span>{r.label}</span>
              <span className="num">{r.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
