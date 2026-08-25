"use client";

import { useId, useMemo, useState } from "react";
import type { InternalsDay } from "@/lib/api";

type Hover = { i: number; x: number };

export function BreadthChart({ series }: { series: InternalsDay[] }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const n = series.length;
  if (n < 2) {
    return <p className="px-3 py-8 text-center text-[12px] text-muted">Need more sessions for the line.</p>;
  }

  const W = 920;
  const padL = 8;
  const padR = 8;
  const inner = W - padL - padR;
  const xAt = (i: number) => padL + (i / (n - 1)) * inner;
  const hi = hover && series[hover.i] ? series[hover.i] : series[n - 1];

  return (
    <div className="flex flex-col">
      <Pane
        title="A/D line"
        hint="Σ(A−D) · rebased 0 at left · ghost = index"
        height={168}
        series={series}
        hover={hover}
        setHover={setHover}
        xAt={xAt}
        width={W}
      >
        <AdLine series={series} xAt={xAt} y0={10} y1={158} />
      </Pane>
      <Pane
        title="Net"
        hint="advancers − decliners"
        height={72}
        series={series}
        hover={hover}
        setHover={setHover}
        xAt={xAt}
        width={W}
      >
        <NetBars series={series} xAt={xAt} y0={8} y1={64} />
      </Pane>
      <Pane
        title="52-week"
        hint="session new highs ↑ · new lows ↓"
        height={72}
        series={series}
        hover={hover}
        setHover={setHover}
        xAt={xAt}
        width={W}
      >
        <NhNlBars series={series} xAt={xAt} y0={8} y1={64} />
      </Pane>
      <Pane
        title="McClellan"
        hint="EMA19 − EMA39 of net · blank until 39 days"
        height={64}
        series={series}
        hover={hover}
        setHover={setHover}
        xAt={xAt}
        width={W}
        last
      >
        <OscLine series={series} xAt={xAt} y0={8} y1={56} />
      </Pane>

      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-border px-3 py-2 font-data text-[11px]">
        <span className="text-muted">{hi.date}</span>
        <span>
          A {hi.adv} <span className="text-muted">/</span> D {hi.dec}
        </span>
        <span className={hi.net >= 0 ? "text-up" : "text-down"}>
          net {hi.net > 0 ? "+" : ""}
          {hi.net}
        </span>
        <span>line {hi.ad_line}</span>
        <span className="text-up">NH {hi.nh}</span>
        <span className="text-down">NL {hi.nl}</span>
        {hi.mcclellan != null && <span>osc {hi.mcclellan}</span>}
      </div>
    </div>
  );
}

function Pane({
  title,
  hint,
  height,
  width,
  series,
  hover,
  setHover,
  xAt,
  children,
  last,
}: {
  title: string;
  hint: string;
  height: number;
  width: number;
  series: InternalsDay[];
  hover: Hover | null;
  setHover: (h: Hover | null) => void;
  xAt: (i: number) => number;
  children: React.ReactNode;
  last?: boolean;
}) {
  const n = series.length;
  const hx = hover ? xAt(hover.i) : null;

  return (
    <div className={last ? "" : "border-b border-border"}>
      <div className="flex items-baseline justify-between px-3 pt-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">{title}</span>
        <span className="text-[10px] text-muted">{hint}</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full cursor-crosshair"
        preserveAspectRatio="none"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const t = (e.clientX - box.left) / box.width;
          const i = Math.max(0, Math.min(n - 1, Math.round(t * (n - 1))));
          setHover({ i, x: e.clientX });
        }}
      >
        {children}
        {hx != null && (
          <line
            x1={hx}
            x2={hx}
            y1={0}
            y2={height}
            stroke="currentColor"
            strokeOpacity={0.18}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
    </div>
  );
}

function AdLine({
  series,
  xAt,
  y0,
  y1,
}: {
  series: InternalsDay[];
  xAt: (i: number) => number;
  y0: number;
  y1: number;
}) {
  const ys = series.map((d) => d.ad_line);
  const idx = series.map((d) => (d.index_close != null ? parseFloat(d.index_close) : null));
  const line = pathFrom(ys, xAt, y0, y1);
  const ghost = pathFromNullable(idx, xAt, y0, y1);
  return (
    <>
      {ghost && (
        <path d={ghost} fill="none" stroke="currentColor" strokeOpacity={0.22} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
      )}
      <path d={line} fill="none" stroke="var(--series-focus)" strokeWidth={1.75} vectorEffect="non-scaling-stroke" />
    </>
  );
}

function NetBars({
  series,
  xAt,
  y0,
  y1,
}: {
  series: InternalsDay[];
  xAt: (i: number) => number;
  y0: number;
  y1: number;
}) {
  const mid = (y0 + y1) / 2;
  const max = Math.max(1, ...series.map((d) => Math.abs(d.net)));
  const n = series.length;
  const w = Math.max(0.8, ((xAt(n - 1) - xAt(0)) / (n - 1)) * 0.72);
  return (
    <>
      <line
        x1={xAt(0)}
        x2={xAt(n - 1)}
        y1={mid}
        y2={mid}
        stroke="currentColor"
        strokeOpacity={0.12}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      {series.map((d, i) => {
        const h = (Math.abs(d.net) / max) * ((y1 - y0) / 2);
        const y = d.net >= 0 ? mid - h : mid;
        return (
          <rect
            key={d.date}
            x={xAt(i) - w / 2}
            y={y}
            width={w}
            height={Math.max(0.6, h)}
            fill={d.net >= 0 ? "var(--up)" : "var(--down)"}
            opacity={0.85}
          />
        );
      })}
    </>
  );
}

function NhNlBars({
  series,
  xAt,
  y0,
  y1,
}: {
  series: InternalsDay[];
  xAt: (i: number) => number;
  y0: number;
  y1: number;
}) {
  const mid = (y0 + y1) / 2;
  const max = Math.max(1, ...series.map((d) => Math.max(d.nh, d.nl)));
  const n = series.length;
  const w = Math.max(0.7, ((xAt(n - 1) - xAt(0)) / (n - 1)) * 0.62);
  return (
    <>
      <line
        x1={xAt(0)}
        x2={xAt(n - 1)}
        y1={mid}
        y2={mid}
        stroke="currentColor"
        strokeOpacity={0.12}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      {series.map((d, i) => {
        const hn = (d.nh / max) * ((y1 - y0) / 2);
        const ln = (d.nl / max) * ((y1 - y0) / 2);
        return (
          <g key={d.date}>
            <rect x={xAt(i) - w / 2} y={mid - hn} width={w} height={Math.max(0.4, hn)} fill="var(--up)" opacity={0.9} />
            <rect x={xAt(i) - w / 2} y={mid} width={w} height={Math.max(0.4, ln)} fill="var(--down)" opacity={0.9} />
          </g>
        );
      })}
    </>
  );
}

function OscLine({
  series,
  xAt,
  y0,
  y1,
}: {
  series: InternalsDay[];
  xAt: (i: number) => number;
  y0: number;
  y1: number;
}) {
  const vals = series.map((d) => (d.mcclellan != null ? parseFloat(d.mcclellan) : null));
  const known = vals.filter((v): v is number => v != null);
  if (!known.length) return null;
  const mid = (y0 + y1) / 2;
  const path = pathFromNullable(vals, xAt, y0, y1);
  return (
    <>
      <line
        x1={xAt(0)}
        x2={xAt(series.length - 1)}
        y1={mid}
        y2={mid}
        stroke="currentColor"
        strokeOpacity={0.12}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      {path && (
        <path d={path} fill="none" stroke="currentColor" strokeWidth={1.4} strokeOpacity={0.75} vectorEffect="non-scaling-stroke" />
      )}
    </>
  );
}

function pathFrom(vals: number[], xAt: (i: number) => number, y0: number, y1: number): string {
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || 1;
  return vals
    .map((v, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(2)},${(y1 - ((v - lo) / span) * (y1 - y0)).toFixed(2)}`)
    .join(" ");
}

function pathFromNullable(vals: (number | null)[], xAt: (i: number) => number, y0: number, y1: number): string | null {
  const known = vals.filter((v): v is number => v != null);
  if (known.length < 2) return null;
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  const span = hi - lo || 1;
  const y = (v: number) => y1 - ((v - lo) / span) * (y1 - y0);
  let d = "";
  let pen = false;
  vals.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${xAt(i).toFixed(2)},${y(v).toFixed(2)} `;
    pen = true;
  });
  return d.trim() || null;
}

export function SparkAd({ series, className }: { series: InternalsDay[]; className?: string }) {
  const gradientId = useId();
  const { line, area, endpoint } = useMemo(() => {
    if (series.length < 2) return { line: "", area: "", endpoint: null as { x: number; y: number } | null };
    const ys = series.map((d) => d.ad_line);
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    const span = hi - lo || 1;
    const pts = ys.map((v, i) => ({
      x: (i / (ys.length - 1)) * 120,
      y: 22 - ((v - lo) / span) * 20,
    }));
    const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const last = pts[pts.length - 1];
    const areaPath = `${linePath} L${last.x.toFixed(1)},24 L0,24 Z`;
    return { line: linePath, area: areaPath, endpoint: last };
  }, [series]);
  if (!line) return null;
  // Neutral tone on purpose: this spark shows the multi-session A/D trend, a
  // different metric from the up/down-colored headline number next to it —
  // tinting it by its own trend read as a color clash against that number.
  const tone = "var(--series-focus)";
  return (
    <svg viewBox="0 0 120 24" className={className} preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity="0.28" />
          <stop offset="100%" stopColor={tone} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke={tone} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {endpoint && (
        <circle cx={endpoint.x} cy={endpoint.y} r="1.8" fill="var(--bg-surface)" stroke={tone} strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
}
