"use client";

/** Relative rotation graph inside the chart workspace (host side tab). Sectors (or
 * industries) plotted by RS-Ratio (strength vs Nifty) and RS-Momentum (is it improving),
 * with short tails. Click a sector to see its stocks the same way; click a stock to open it. */

import { useEffect, useMemo, useState } from "react";
import type { WorkspaceTabContext } from "@/chart-engine";
import { api, type SectorRotation } from "@/lib/api";
import { QUADRANT_LABEL } from "@/lib/rotation";

const W = 320;
const H = 320;
const PAD = 18;
const QUAD_COLOR: Record<string, string> = { leading: "#16a34a", weakening: "#d97706", lagging: "#dc2626", improving: "#2563eb" };

export function RotationPanel({ ctx }: { ctx: WorkspaceTabContext }) {
  const [level, setLevel] = useState<"sector" | "industry">("sector");
  const [items, setItems] = useState<SectorRotation[]>([]);
  const [parent, setParent] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "idle" | "error">("loading");
  const [asof, setAsof] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setState("loading");
    const req = parent
      ? api.sectorRotationStocks({ parent, parentLevel: level, trailPoints: 6 })
      : api.sectorRotation({ level, trailPoints: 6 });
    req
      .then((r) => {
        if (!live) return;
        setItems(r.sectors);
        setAsof(r.asof);
        setState("idle");
      })
      .catch(() => live && setState("error"));
    return () => {
      live = false;
    };
  }, [level, parent]);

  const scale = useMemo(() => {
    const ratios = items.flatMap((s) => s.trail.map((p) => p.rs_ratio));
    const moms = items.flatMap((s) => s.trail.map((p) => p.rs_momentum)).filter((m): m is number => m != null);
    const rMin = Math.min(100, ...ratios) - 0.5;
    const rMax = Math.max(100, ...ratios) + 0.5;
    const mMin = Math.min(0, ...moms) - 0.3;
    const mMax = Math.max(0, ...moms) + 0.3;
    return {
      x: (r: number) => PAD + ((r - rMin) / (rMax - rMin || 1)) * (W - 2 * PAD),
      y: (m: number) => H - PAD - ((m - mMin) / (mMax - mMin || 1)) * (H - 2 * PAD),
    };
  }, [items]);

  const counts = items.reduce<Record<string, number>>((a, s) => ((a[s.quadrant ?? "?"] = (a[s.quadrant ?? "?"] ?? 0) + 1), a), {});
  const sorted = [...items].sort((a, b) => (b.rs_ratio ?? 0) - (a.rs_ratio ?? 0));

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, overflow: "auto" }}>
      <div style={{ display: "flex", gap: 4, alignItems: "center", padding: "8px 10px", flexWrap: "wrap" }}>
        {parent ? (
          <button type="button" onClick={() => setParent(null)} style={btn(false)}>
            ← All {level === "sector" ? "sectors" : "industries"}
          </button>
        ) : (
          (["sector", "industry"] as const).map((l) => (
            <button key={l} type="button" onClick={() => setLevel(l)} style={btn(level === l)}>
              {l === "sector" ? "Sectors" : "Industries"}
            </button>
          ))
        )}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: "var(--ce-muted)" }}>{state === "loading" ? "Loading…" : state === "error" ? "Failed" : asof}</span>
      </div>
      {parent && <div style={{ padding: "0 10px 4px", fontWeight: 650 }}>{parent}: its stocks</div>}
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Rotation graph">
        {(["leading", "weakening", "lagging", "improving"] as const).map((q) => {
          const x100 = scale.x(100);
          const y0 = scale.y(0);
          const r = {
            leading: [x100, PAD, W - PAD - x100, y0 - PAD],
            weakening: [x100, y0, W - PAD - x100, H - PAD - y0],
            lagging: [PAD, y0, x100 - PAD, H - PAD - y0],
            improving: [PAD, PAD, x100 - PAD, y0 - PAD],
          }[q];
          return <rect key={q} x={r[0]} y={r[1]} width={Math.max(0, r[2])} height={Math.max(0, r[3])} fill={QUAD_COLOR[q]} opacity={0.07} />;
        })}
        <line x1={scale.x(100)} y1={PAD} x2={scale.x(100)} y2={H - PAD} stroke="var(--ce-border)" />
        <line x1={PAD} y1={scale.y(0)} x2={W - PAD} y2={scale.y(0)} stroke="var(--ce-border)" />
        <text x={W - PAD - 2} y={PAD + 10} fontSize={9} textAnchor="end" fill="var(--ce-muted)">Leading</text>
        <text x={W - PAD - 2} y={H - PAD - 4} fontSize={9} textAnchor="end" fill="var(--ce-muted)">Weakening</text>
        <text x={PAD + 2} y={H - PAD - 4} fontSize={9} fill="var(--ce-muted)">Lagging</text>
        <text x={PAD + 2} y={PAD + 10} fontSize={9} fill="var(--ce-muted)">Improving</text>
        {items.map((s) => {
          const pts = s.trail.filter((p) => p.rs_momentum != null);
          if (!pts.length) return null;
          const color = QUAD_COLOR[s.quadrant ?? ""] ?? "var(--ce-muted)";
          const last = pts[pts.length - 1];
          const on = parent ? s.sector === ctx.activeSymbol : false;
          return (
            <g key={s.sector} style={{ cursor: "pointer" }} onClick={() => (parent ? ctx.openSymbol(s.sector) : setParent(s.sector))}>
              <polyline points={pts.map((p) => `${scale.x(p.rs_ratio)},${scale.y(p.rs_momentum as number)}`).join(" ")} fill="none" stroke={color} strokeOpacity={0.5} strokeWidth={1.2} />
              <circle cx={scale.x(last.rs_ratio)} cy={scale.y(last.rs_momentum as number)} r={on ? 5 : 3.5} fill={color} stroke={on ? "var(--ce-text-strong)" : "none"} />
              {items.length <= 25 && (
                <text x={scale.x(last.rs_ratio) + 5} y={scale.y(last.rs_momentum as number) + 3} fontSize={8.5} fill="var(--ce-text)">
                  {s.sector.length > 16 ? `${s.sector.slice(0, 15)}…` : s.sector}
                </text>
              )}
              <title>{`${s.sector}: ${QUADRANT_LABEL[s.quadrant ?? ""] ?? "—"} · RS-Ratio ${last.rs_ratio.toFixed(1)} · momentum ${(last.rs_momentum as number).toFixed(2)}`}</title>
            </g>
          );
        })}
      </svg>
      <div style={{ display: "flex", gap: 8, padding: "4px 10px", fontSize: 11, color: "var(--ce-muted)", flexWrap: "wrap" }}>
        {(["leading", "improving", "weakening", "lagging"] as const).map((q) => (
          <span key={q}>
            <span style={{ color: QUAD_COLOR[q] }}>●</span> {QUADRANT_LABEL[q]} {counts[q] ?? 0}
          </span>
        ))}
      </div>
      <div style={{ padding: "4px 0 12px" }}>
        {sorted.map((s) => (
          <div
            key={s.sector}
            onClick={() => (parent ? ctx.openSymbol(s.sector) : setParent(s.sector))}
            style={{ display: "grid", gridTemplateColumns: "1fr 70px 46px", gap: 4, padding: "4px 10px", cursor: "pointer", fontSize: 12, fontVariantNumeric: "tabular-nums", background: parent && s.sector === ctx.activeSymbol ? "var(--ce-selected)" : undefined }}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}>{s.sector}</span>
            <span style={{ color: QUAD_COLOR[s.quadrant ?? ""] ?? "var(--ce-muted)" }}>{QUADRANT_LABEL[s.quadrant ?? ""] ?? "—"}</span>
            <span style={{ textAlign: "right", color: "var(--ce-text)" }}>{s.rs_ratio?.toFixed(1) ?? "—"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function btn(on: boolean) {
  return { height: 26, padding: "0 10px", border: `1px solid ${on ? "var(--ce-accent)" : "var(--ce-border)"}`, borderRadius: 13, background: on ? "var(--ce-selected)" : "transparent", color: on ? "var(--ce-accent)" : "var(--ce-text)", font: "inherit", fontSize: 12, cursor: "pointer" } as const;
}
