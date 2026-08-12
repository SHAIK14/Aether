"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type SectorRotation, type SectorRotationResponse } from "@/lib/api";
import { QUADRANT_COLOR, QUADRANT_LABEL } from "@/lib/rotation";

const W = 640;
const H = 480;
const PAD = 40;

export default function RotationPage() {
  const [data, setData] = useState<SectorRotationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [windowSessions, setWindowSessions] = useState(60);

  const load = useCallback(async (ws: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.sectorRotation({ windowSessions: ws });
      setData(res);
    } catch {
      setError("Could not load sector rotation.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(windowSessions);
  }, [load, windowSessions]);

  const sectors = data?.sectors ?? [];
  const active = sectors.find((s) => s.sector === selected) ?? null;

  return (
    <AppShell dense>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-data text-xl font-semibold tracking-tight">Sector Rotation</h1>
          <p className="text-[12px] text-muted">
            {data?.asof ? `As of ${data.asof}` : "…"} · RS-Ratio vs RS-Momentum, {sectors.length} NSE sectors
          </p>
        </div>
        <div className="flex overflow-hidden rounded border border-border" role="group" aria-label="Window">
          {[30, 60, 120].map((n) => (
            <button
              key={n}
              type="button"
              className="px-2 py-1 font-data text-[11px]"
              style={{
                background: windowSessions === n ? "var(--accent)" : "transparent",
                color: windowSessions === n ? "var(--accent-ink)" : "var(--text-secondary)",
              }}
              onClick={() => setWindowSessions(n)}
            >
              {n}d
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mt-2 text-sm text-down">{error}</p>}
      {loading && (
        <div className="mt-8">
          <DeskLoader label="Loading rotation" variant="inline" className="justify-center" />
        </div>
      )}

      {!loading && sectors.length > 0 && (
        <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_320px]">
          <RotationChart sectors={sectors} selected={selected} onSelect={setSelected} />
          <div className="rounded-xl border border-border bg-surface p-3">
            {active ? (
              <SectorDetail sector={active} />
            ) : (
              <p className="text-[12px] text-muted">Click a sector dot, or a row below, to see its trail.</p>
            )}
            <div className="mt-3 max-h-[360px] overflow-y-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted">
                    <th className="py-1 pr-2">Sector</th>
                    <th className="py-1 pr-2">Ratio</th>
                    <th className="py-1 pr-2">Mom</th>
                  </tr>
                </thead>
                <tbody>
                  {sectors.map((s) => (
                    <tr
                      key={s.sector}
                      onClick={() => setSelected(s.sector === selected ? null : s.sector)}
                      className="cursor-pointer border-b border-border/70 hover:bg-page"
                      style={{ background: s.sector === selected ? "var(--bg-selected)" : undefined }}
                    >
                      <td className="py-1 pr-2 font-medium">
                        <span
                          className="mr-1.5 inline-block h-2 w-2 rounded-full"
                          style={{ background: s.quadrant ? QUADRANT_COLOR[s.quadrant] : "var(--border)" }}
                        />
                        {s.sector}
                      </td>
                      <td className="py-1 pr-2 font-data">{s.rs_ratio?.toFixed(1) ?? "—"}</td>
                      <td
                        className="py-1 pr-2 font-data"
                        style={{
                          color:
                            s.rs_momentum != null
                              ? s.rs_momentum >= 0
                                ? "var(--up)"
                                : "var(--down)"
                              : undefined,
                        }}
                      >
                        {s.rs_momentum != null ? `${s.rs_momentum >= 0 ? "+" : ""}${s.rs_momentum.toFixed(2)}` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {data?.formula && <p className="mt-3 max-w-3xl text-[11px] leading-relaxed text-muted">{data.formula}</p>}
    </AppShell>
  );
}

function SectorDetail({ sector }: { sector: SectorRotation }) {
  return (
    <div className="border-b border-border pb-2">
      <div className="flex items-center justify-between">
        <span className="font-data text-sm font-semibold">{sector.sector}</span>
        <span
          className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
          style={{
            color: sector.quadrant ? QUADRANT_COLOR[sector.quadrant] : "var(--text-muted)",
            border: `1px solid ${sector.quadrant ? QUADRANT_COLOR[sector.quadrant] : "var(--border)"}`,
          }}
        >
          {sector.quadrant ? QUADRANT_LABEL[sector.quadrant] : "—"}
        </span>
      </div>
      <div className="mt-1 flex gap-4 font-data text-[12px] text-secondary">
        <span>RS-Ratio {sector.rs_ratio?.toFixed(2) ?? "—"}</span>
        <span>RS-Momentum {sector.rs_momentum?.toFixed(2) ?? "—"}</span>
        <span>{sector.member_count} stocks</span>
      </div>
    </div>
  );
}

function RotationChart({
  sectors,
  selected,
  onSelect,
}: {
  sectors: SectorRotation[];
  selected: string | null;
  onSelect: (sector: string | null) => void;
}) {
  const allRatios = sectors.flatMap((s) => s.trail.map((p) => p.rs_ratio));
  const allMomentums = sectors.flatMap((s) => s.trail.map((p) => p.rs_momentum).filter((m): m is number => m != null));
  const rMin = Math.min(100, ...allRatios) - 1;
  const rMax = Math.max(100, ...allRatios) + 1;
  const mMin = Math.min(0, ...allMomentums) - 0.5;
  const mMax = Math.max(0, ...allMomentums) + 0.5;

  const xAt = (ratio: number) => PAD + ((ratio - rMin) / (rMax - rMin || 1)) * (W - PAD * 2);
  const yAt = (mom: number) => H - PAD - ((mom - mMin) / (mMax - mMin || 1)) * (H - PAD * 2);
  const x100 = xAt(100);
  const y0 = yAt(0);

  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: 520 }}>
        {/* quadrant backgrounds */}
        <rect x={x100} y={PAD} width={W - PAD - x100} height={y0 - PAD} fill={QUADRANT_COLOR.leading} opacity={0.06} />
        <rect x={x100} y={y0} width={W - PAD - x100} height={H - PAD - y0} fill={QUADRANT_COLOR.weakening} opacity={0.06} />
        <rect x={PAD} y={y0} width={x100 - PAD} height={H - PAD - y0} fill={QUADRANT_COLOR.lagging} opacity={0.06} />
        <rect x={PAD} y={PAD} width={x100 - PAD} height={y0 - PAD} fill={QUADRANT_COLOR.improving} opacity={0.06} />

        {/* axes */}
        <line x1={x100} y1={PAD} x2={x100} y2={H - PAD} stroke="var(--border)" strokeWidth={1} />
        <line x1={PAD} y1={y0} x2={W - PAD} y2={y0} stroke="var(--border)" strokeWidth={1} />

        {/* quadrant labels */}
        <text x={W - PAD - 4} y={PAD + 14} textAnchor="end" fontSize={11} fill={QUADRANT_COLOR.leading} fontWeight={600}>LEADING</text>
        <text x={W - PAD - 4} y={H - PAD - 6} textAnchor="end" fontSize={11} fill={QUADRANT_COLOR.weakening} fontWeight={600}>WEAKENING</text>
        <text x={PAD + 4} y={H - PAD - 6} textAnchor="start" fontSize={11} fill={QUADRANT_COLOR.lagging} fontWeight={600}>LAGGING</text>
        <text x={PAD + 4} y={PAD + 14} textAnchor="start" fontSize={11} fill={QUADRANT_COLOR.improving} fontWeight={600}>IMPROVING</text>

        {sectors.map((s) => {
          const isSel = s.sector === selected;
          const dim = selected != null && !isSel;
          const color = s.quadrant ? QUADRANT_COLOR[s.quadrant] : "var(--text-muted)";
          const pathPts = s.trail.filter((p) => p.rs_momentum != null);
          const path = pathPts
            .map((p, i) => `${i === 0 ? "M" : "L"}${xAt(p.rs_ratio).toFixed(1)},${yAt(p.rs_momentum as number).toFixed(1)}`)
            .join(" ");
          const last = pathPts[pathPts.length - 1];
          const radius = 3 + Math.sqrt(s.member_count) * 0.5;
          return (
            <g
              key={s.sector}
              opacity={dim ? 0.25 : 1}
              onClick={() => onSelect(isSel ? null : s.sector)}
              style={{ cursor: "pointer" }}
            >
              {path && <path d={path} fill="none" stroke={color} strokeWidth={isSel ? 1.5 : 1} opacity={0.5} />}
              {last && (
                <>
                  <circle
                    cx={xAt(last.rs_ratio)}
                    cy={yAt(last.rs_momentum as number)}
                    r={isSel ? radius + 2 : radius}
                    fill={color}
                    stroke={isSel ? "var(--accent)" : "var(--surface)"}
                    strokeWidth={isSel ? 2 : 1}
                  />
                  {isSel && (
                    <text
                      x={xAt(last.rs_ratio)}
                      y={yAt(last.rs_momentum as number) - radius - 6}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={600}
                      fill="var(--text-primary)"
                    >
                      {s.sector}
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
