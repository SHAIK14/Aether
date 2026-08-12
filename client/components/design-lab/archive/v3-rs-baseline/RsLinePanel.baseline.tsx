/**
 * BASELINE SNAPSHOT — pre chart-series tokens (2026-08-11).
 *
 * Revert RS polish:
 * 1. Replace `RsLinePanel` in `client/app/stock/[symbol]/page.tsx` with this component
 *    (keep the page’s RS_WINDOWS / sectorDefaultIndex / fetch wiring as needed).
 * 2. Remove `--series-*` vars from `client/app/globals.css` (see globals-chart-tokens.baseline.css).
 *
 * Old stroke rule: focus = var(--accent) lime, bench = var(--muted) gray.
 * That lime stroke is nearly invisible on light surfaces — the reason for the polish pass.
 */
"use client";

import { useRef, useState, type PointerEvent } from "react";
import type { RsLineResponse } from "@/lib/api";

const RS_WINDOWS = [
  { sessions: 63, label: "3M" },
  { sessions: 126, label: "6M" },
  { sessions: 252, label: "1Y" },
] as const;

export function RsLinePanelBaseline({
  series,
  indexCode,
  sessions,
  onIndexChange,
  onSessionsChange,
  sectorHint,
}: {
  series: RsLineResponse;
  indexCode: string;
  sessions: number;
  onIndexChange: (code: string) => void;
  onSessionsChange: (n: number) => void;
  sectorHint: string | null;
}) {
  const pts = series.points;
  const stock = pts.map((p) => parseFloat(p.stock_rebased));
  const index = pts.map((p) => parseFloat(p.index_rebased));
  const lo = Math.min(...stock, ...index);
  const hi = Math.max(...stock, ...index);
  const span = hi - lo || 1;
  const w = 640;
  const h = 100;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const yAt = (v: number) => h - ((v - lo) / span) * (h - 10) - 5;
  const xAt = (i: number) => (i / Math.max(pts.length - 1, 1)) * w;
  const line = (vals: number[]) =>
    vals
      .map((v, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`)
      .join(" ");

  const options =
    series.indices.length > 0
      ? series.indices
      : [{ code: series.index_code, name: series.index_name || series.index_code }];

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const el = svgRef.current;
    if (!el || pts.length < 2) return;
    const rect = el.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * w;
    const i = Math.round((x / w) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  }

  const hiPt = hover != null ? pts[hover] : null;
  const stockLast = stock[stock.length - 1];
  const indexLast = index[index.length - 1];
  const stockNow = hiPt ? parseFloat(hiPt.stock_rebased) : stockLast;
  const indexNow = hiPt ? parseFloat(hiPt.index_rebased) : indexLast;

  return (
    <section className="rounded-xl border border-border bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">
            Relative performance
          </h2>
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            vs
            <select
              className="rounded border border-border bg-page px-1.5 py-0.5 font-data text-[11px] text-primary"
              value={indexCode}
              onChange={(e) => onIndexChange(e.target.value)}
            >
              {options.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.name || o.code}
                </option>
              ))}
            </select>
          </label>
          <div className="flex overflow-hidden rounded border border-border">
            {RS_WINDOWS.map((wopt) => (
              <button
                key={wopt.sessions}
                type="button"
                className={`px-2 py-0.5 font-data text-[11px] ${
                  sessions === wopt.sessions
                    ? "bg-page text-primary"
                    : "bg-surface text-muted hover:text-primary"
                }`}
                onClick={() => onSessionsChange(wopt.sessions)}
              >
                {wopt.label}
              </button>
            ))}
          </div>
        </div>
        <span className="text-[11px] text-muted">
          {series.rising == null ? "—" : series.rising ? "RS rising (21d)" : "RS flat/down (21d)"}
          {sectorHint ? ` · default ${series.index_code}` : ""} · rebased 100
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 font-data text-[11px]">
        <span className="text-muted">{hiPt ? hiPt.date : (pts[pts.length - 1]?.date ?? "—")}</span>
        <span>
          <span className="text-muted">{series.symbol} </span>
          <span className="text-primary">{stockNow.toFixed(1)}</span>
        </span>
        <span>
          <span className="text-muted">{series.index_code} </span>
          <span className="text-secondary">{indexNow.toFixed(1)}</span>
        </span>
        {hiPt && (
          <span className="text-muted">
            RS {((parseFloat(hiPt.ratio) / parseFloat(pts[0].ratio)) * 100).toFixed(1)}
          </span>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${w} ${h}`}
        className="mt-1.5 h-24 w-full cursor-crosshair"
        preserveAspectRatio="none"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <path d={line(index)} fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="4 3" />
        <path d={line(stock)} fill="none" stroke="var(--accent)" strokeWidth="2" />
        {hover != null && (
          <>
            <line x1={xAt(hover)} x2={xAt(hover)} y1={0} y2={h} stroke="var(--border)" strokeWidth="1" />
            <circle cx={xAt(hover)} cy={yAt(stock[hover])} r="3" fill="var(--accent)" />
            <circle cx={xAt(hover)} cy={yAt(index[hover])} r="2.5" fill="var(--muted)" />
          </>
        )}
      </svg>
      <div className="mt-1 flex flex-wrap gap-3 text-[10px] text-muted">
        <span>
          <span className="mr-1 inline-block h-0.5 w-3 bg-accent align-middle" />
          {series.symbol} (adj)
        </span>
        <span>
          <span className="mr-1 inline-block h-px w-3 border-t border-dashed border-muted align-middle" />
          {series.index_name || series.index_code}
        </span>
        <span className="text-muted">{pts.length} sessions</span>
      </div>
    </section>
  );
}
