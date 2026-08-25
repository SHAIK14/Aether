"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type BusinessCycleResponse, type SectorRotation, type SectorRotationResponse } from "@/lib/api";
import { deskParam } from "@/lib/deskQuery";
import { QUADRANT_LABEL, headingDeg, headingLabel } from "@/lib/rotation";
import { changeClass } from "@/lib/format";

const W = 960;
const H = 520;
const PAD = 52;
const MAX_LABELED = 30;

const BENCHMARK_LABEL: Record<string, string> = {
  NIFTY50: "Nifty 50",
  NIFTY100: "Nifty 100",
  NIFTY200: "Nifty 200",
  NIFTY500: "Nifty 500",
  NIFTYNEXT50: "Nifty Next 50",
  NIFTYMIDCAP50: "Midcap 50",
  NIFTYMIDCAP100: "Midcap 100",
  NIFTYMIDCAP150: "Midcap 150",
  NIFTYSMALLCAP50: "Smallcap 50",
  NIFTYSMALLCAP100: "Smallcap 100",
  NIFTYSMALLCAP250: "Smallcap 250",
  NIFTYMICROCAP250: "Microcap 250",
  NIFTYTOTALMARKET: "Total Market",
};

const WINDOW_OPTIONS = [
  { value: 20, label: "1M (20d)" },
  { value: 60, label: "3M (60d)" },
  { value: 120, label: "6M (120d)" },
  { value: 252, label: "1Y (252d)" },
  { value: 504, label: "2Y (504d)" },
  { value: 756, label: "3Y (756d)" },
];

const INTERVAL_LABEL: Record<string, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
};

function railSelectStyle() {
  return {
    background: "rgba(255,255,255,0.06)",
    color: "#fff",
    border: "1px solid rgba(255,255,255,0.15)",
  };
}

const LEVEL_LABEL: Record<string, string> = {
  sector: "Sector",
  industry: "Industry",
  stock: "Stock",
};

const LEVEL_LABEL_PLURAL: Record<string, string> = {
  sector: "sectors",
  industry: "industries",
  stock: "stocks",
};

type Drill = { parent: string; parentLevel: string };

function fiiClass(v: string | null): string {
  if (v == null) return "text-white/60";
  const n = parseFloat(v);
  if (!Number.isFinite(n) || Math.abs(n) <= 0.05) return "text-white/60";
  return changeClass(v);
}

function fiiSign(v: string | null): string {
  if (v == null) return "—";
  const f = parseFloat(v);
  return `${f >= 0 ? "+" : ""}${f.toFixed(0)}`;
}

function pillStyle(on: boolean) {
  return {
    background: on ? "var(--accent)" : "transparent",
    color: on ? "var(--accent-ink)" : "rgba(255,255,255,0.72)",
  };
}

export default function RotationPage() {
  const [data, setData] = useState<SectorRotationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [windowSessions, setWindowSessions] = useState(60);
  const [benchmark, setBenchmark] = useState("NIFTY500");
  const [interval, setIntervalMode] = useState("daily");
  const [level, setLevel] = useState("sector");
  const [drill, setDrill] = useState<Drill | null>(null);
  const [showFormula, setShowFormula] = useState(false);
  const [quadrantFilter, setQuadrantFilter] = useState<Set<string>>(new Set());
  const [trailPoints, setTrailPoints] = useState(15);
  const [smoothed, setSmoothed] = useState(true);
  const [sortMode, setSortMode] = useState<"ratio" | "rotation">("ratio");
  const [guideHover, setGuideHover] = useState(false);
  const [cycleRead, setCycleRead] = useState<BusinessCycleResponse | null>(null);
  const [cycleHover, setCycleHover] = useState(false);

  const toggleQuadrant = useCallback((q: string) => {
    setQuadrantFilter((prev) => {
      const next = new Set(prev);
      if (next.has(q)) next.delete(q);
      else next.add(q);
      return next;
    });
  }, []);

  const load = useCallback(
    async (
      ws: number,
      bm: string,
      lvl: string,
      d: Drill | null,
      tp: number,
      smooth: boolean,
      iv: string
    ) => {
      setLoading(true);
      setError(null);
      try {
        const emaPeriods = smooth ? 14 : 1;
        const res = d
          ? await api.sectorRotationStocks({
              parent: d.parent,
              parentLevel: d.parentLevel,
              windowSessions: ws,
              trailPoints: tp,
              emaPeriods,
              interval: iv,
              benchmark: bm,
            })
          : await api.sectorRotation({
              windowSessions: ws,
              benchmark: bm,
              level: lvl,
              trailPoints: tp,
              emaPeriods,
              interval: iv,
            });
        setData(res);
        const want = deskParam("sector");
        if (want && res.sectors.some((s) => s.sector === want)) setSelected(want);
      } catch {
        setError("Could not load sector rotation.");
        setData(null);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    setSelected(null);
    void load(windowSessions, benchmark, level, drill, trailPoints, smoothed, interval);
  }, [load, windowSessions, benchmark, level, drill, trailPoints, smoothed, interval]);

  useEffect(() => {
    let on = true;
    void api
      .businessCycle({ benchmark })
      .then((r) => on && setCycleRead(r))
      .catch(() => on && setCycleRead(null));
    return () => {
      on = false;
    };
  }, [benchmark]);

  const cyclePhaseBySector: Record<string, string[]> = {};
  for (const t of cycleRead?.sectors ?? []) cyclePhaseBySector[t.sector] = t.phases;

  const drillInto = useCallback(
    (parent: string) => {
      if (level === "stock") return;
      setDrill({ parent, parentLevel: level });
    },
    [level]
  );

  const allSectors = data?.sectors ?? [];
  const quadrantCounts: Record<string, number> = {};
  for (const s of allSectors) {
    if (s.quadrant) quadrantCounts[s.quadrant] = (quadrantCounts[s.quadrant] ?? 0) + 1;
  }
  const crossedCount = allSectors.filter((s) => s.crossed).length;
  const filtered =
    quadrantFilter.size === 0
      ? allSectors
      : allSectors.filter((s) => s.quadrant != null && quadrantFilter.has(s.quadrant));
  const sectors =
    sortMode === "rotation"
      ? [...filtered].sort((a, b) => {
          if (a.crossed !== b.crossed) return a.crossed ? -1 : 1;
          return Math.abs(b.rs_momentum ?? 0) - Math.abs(a.rs_momentum ?? 0);
        })
      : filtered;
  const active = sectors.find((s) => s.sector === selected) ?? null;

  return (
    <AppShell dense>
      {/* Command rail */}
      <div
        className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2.5"
        style={{ background: "var(--charcoal)", color: "#fff" }}
      >
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">
            Sector rotation
          </div>
          <div className="font-data text-[12px] text-accent">
            RS-Ratio × RS-Momentum
          </div>
        </div>

        <div
          className="relative"
          onMouseEnter={() => setGuideHover(true)}
          onMouseLeave={() => setGuideHover(false)}
        >
          <Link
            href="/rotation/guide"
            className="block rounded-md border border-white/15 px-2.5 py-1.5 font-data text-[11px] font-semibold text-white/72 hover:text-accent"
          >
            ? Guide
          </Link>
          {guideHover && (
            <div
              className="absolute left-0 top-[calc(100%+6px)] z-10 w-64 rounded-lg border border-white/15 p-3 text-[11px] leading-relaxed shadow-lg"
              style={{ background: "var(--charcoal)", color: "rgba(255,255,255,0.85)" }}
            >
              <p className="font-semibold text-white">How to read the Rotation Map</p>
              <p className="mt-1 text-white/70">
                What RS-Ratio &amp; RS-Momentum mean, the four quadrants, and every control on
                this page — window, interval, benchmark, smoothing, drill-down.
              </p>
              <p className="mt-1.5 font-semibold text-accent">Click to open →</p>
            </div>
          )}
        </div>

        <select
          className="rounded-md px-2 py-1.5 font-data text-[11px] font-semibold"
          style={railSelectStyle()}
          value={windowSessions}
          onChange={(e) => setWindowSessions(Number(e.target.value))}
        >
          {WINDOW_OPTIONS.map((o) => (
            <option key={o.value} value={o.value} style={{ color: "#000" }}>
              {o.label}
            </option>
          ))}
        </select>

        <select
          className="rounded-md px-2 py-1.5 font-data text-[11px] font-semibold"
          style={railSelectStyle()}
          value={interval}
          onChange={(e) => setIntervalMode(e.target.value)}
        >
          {(data?.available_intervals ?? ["daily", "weekly", "monthly"]).map((iv) => (
            <option key={iv} value={iv} style={{ color: "#000" }}>
              {INTERVAL_LABEL[iv] ?? iv}
            </option>
          ))}
        </select>

        {drill ? (
          <div className="flex items-center gap-1.5 rounded-md border border-white/15 px-2.5 py-1.5">
            <button
              type="button"
              className="font-data text-[11px] font-semibold text-accent hover:underline"
              onClick={() => setDrill(null)}
            >
              ← {LEVEL_LABEL[drill.parentLevel] ?? drill.parentLevel}
            </button>
            <span className="text-white/30">/</span>
            <span className="max-w-40 truncate font-data text-[11px] text-white/80">{drill.parent}</span>
          </div>
        ) : (
          <div className="flex overflow-hidden rounded-md border border-white/15">
            {(data?.available_levels ?? ["sector", "industry"]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                className="px-2.5 py-1.5 font-data text-[11px] font-semibold"
                style={pillStyle(level === lvl)}
                onClick={() => setLevel(lvl)}
              >
                {LEVEL_LABEL[lvl] ?? lvl}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wide text-white/40">vs</span>
          <select
            className="rounded-md px-2 py-1.5 font-data text-[11px] font-semibold"
            style={railSelectStyle()}
            value={benchmark}
            onChange={(e) => setBenchmark(e.target.value)}
          >
            {(data?.available_benchmarks ?? ["NIFTY50", "NIFTY500", "NIFTYMIDCAP150", "NIFTYSMALLCAP250"]).map(
              (code) => (
                <option key={code} value={code} style={{ color: "#000" }}>
                  {BENCHMARK_LABEL[code] ?? code}
                </option>
              )
            )}
          </select>
        </div>

        <span className="font-data text-[11px] text-white/45">
          {data?.asof ? `As of ${data.asof}` : "—"} ·{" "}
          {quadrantFilter.size > 0 ? `${sectors.length}/${allSectors.length}` : sectors.length}{" "}
          {LEVEL_LABEL_PLURAL[data?.level ?? level] ?? `${level}s`}
        </span>

        {cycleRead && (
          <div
            className="relative ml-auto"
            onMouseEnter={() => setCycleHover(true)}
            onMouseLeave={() => setCycleHover(false)}
          >
            <span className="rounded-md border border-white/15 px-2.5 py-1.5 font-data text-[11px] font-semibold text-white/80">
              Cycle read:{" "}
              <span className="text-accent">
                {cycleRead.dominant_phase ? `${cycleRead.dominant_phase}-cycle tilt` : "mixed"}
              </span>
            </span>
            {cycleHover && (
              <div
                className="absolute right-0 top-[calc(100%+6px)] z-10 w-72 rounded-lg border border-white/15 p-3 text-[11px] leading-relaxed shadow-lg"
                style={{ background: "var(--charcoal)", color: "rgba(255,255,255,0.85)" }}
              >
                <p className="font-semibold text-white">
                  {cycleRead.leading_count} sectors currently Leading/Improving
                </p>
                <p className="mt-1 font-data text-[10px] text-white/70">
                  {Object.entries(cycleRead.phase_tally)
                    .map(([p, n]) => `${p} ${n}`)
                    .join(" · ")}
                </p>
                {cycleRead.flow_days > 0 && (
                  <p className="mt-1.5 font-data text-[10px]">
                    <span className="text-white/50">NSE cash tape, last {cycleRead.flow_days}d: </span>
                    <span className={fiiClass(cycleRead.fii_net_cr)}>
                      FII {fiiSign(cycleRead.fii_net_cr)}
                    </span>
                    <span className="text-white/40"> · </span>
                    <span className={fiiClass(cycleRead.dii_net_cr)}>
                      DII {fiiSign(cycleRead.dii_net_cr)}
                    </span>
                    <span className="text-white/40"> ₹Cr — context, not folded into the tilt above</span>
                  </p>
                )}
                <p className="mt-2 text-white/60">{cycleRead.methodology}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {allSectors.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wide text-muted">Quadrant</span>
          {(["leading", "weakening", "lagging", "improving"] as const).map((q) => (
            <button
              key={q}
              type="button"
              className="rounded-md border border-border px-2.5 py-1 font-data text-[11px] font-semibold"
              style={
                quadrantFilter.has(q)
                  ? { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }
                  : { color: "var(--text-secondary)" }
              }
              onClick={() => toggleQuadrant(q)}
            >
              {QUADRANT_LABEL[q]} <span className="opacity-60">{quadrantCounts[q] ?? 0}</span>
            </button>
          ))}
          {quadrantFilter.size > 0 && (
            <button
              type="button"
              className="font-data text-[11px] text-muted hover:text-primary"
              onClick={() => setQuadrantFilter(new Set())}
            >
              Clear
            </button>
          )}

          <span className="ml-2 text-[10px] uppercase tracking-wide text-muted">Tail</span>
          <input
            type="range"
            min={3}
            max={40}
            step={1}
            value={trailPoints}
            onChange={(e) => setTrailPoints(Number(e.target.value))}
            className="w-24 accent-accent"
          />
          <span className="font-data text-[11px] text-secondary">{trailPoints}d</span>

          <button
            type="button"
            className="ml-2 rounded-md border border-border px-2.5 py-1 font-data text-[11px] font-semibold"
            style={
              smoothed
                ? { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }
                : { color: "var(--text-secondary)" }
            }
            title="EMA(14)-smoothed RS-Ratio, JdK convention — toggle for the raw unsmoothed ratio"
            onClick={() => setSmoothed((v) => !v)}
          >
            {smoothed ? "Smoothed" : "Raw"}
          </button>

          <button
            type="button"
            className="rounded-md border border-border px-2.5 py-1 font-data text-[11px] font-semibold"
            style={
              sortMode === "rotation"
                ? { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }
                : { color: "var(--text-secondary)" }
            }
            title="Sort by rotation activity — sectors that just crossed a quadrant boundary first, strongest move first"
            onClick={() => setSortMode((v) => (v === "rotation" ? "ratio" : "rotation"))}
          >
            Sort: {sortMode === "rotation" ? `Rotation (${crossedCount})` : "Ratio"}
          </button>
        </div>
      )}

      {error && <p className="mt-2 text-sm text-down">{error}</p>}

      {loading && <DeskLoader label="Loading rotation map" />}

      {!loading && sectors.length > 0 && (
        <div className="mt-3 grid gap-3 lg:h-[calc(100vh-230px)] lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]">
          <RotationChart sectors={sectors} selected={selected} onSelect={setSelected} />

          <div className="flex h-[70vh] min-h-0 flex-col gap-3 lg:h-full">
            {/* Focus stage */}
            <div
              className="shrink-0 rounded-xl px-4 py-3"
              style={{ background: "var(--charcoal)", color: "#fff" }}
            >
              {active ? (
                <>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">
                    {active.quadrant ? QUADRANT_LABEL[active.quadrant] : "Sector"}
                  </div>
                  <div className="truncate text-[18px] font-semibold tracking-tight">{active.sector}</div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-data text-[12px]">
                    <span>
                      Ratio{" "}
                      <span className="font-semibold text-accent">
                        {active.rs_ratio?.toFixed(2) ?? "—"}
                      </span>
                    </span>
                    <span>
                      Mom{" "}
                      <span
                        className={`font-semibold ${
                          active.rs_momentum != null
                            ? active.rs_momentum >= 0
                              ? "text-up"
                              : "text-down"
                            : ""
                        }`}
                      >
                        {active.rs_momentum != null
                          ? `${active.rs_momentum >= 0 ? "+" : ""}${active.rs_momentum.toFixed(2)}`
                          : "—"}
                      </span>
                    </span>
                    <span className="text-white/45">{active.member_count} names</span>
                    {(() => {
                      const deg = headingDeg(active.trail);
                      return deg != null ? (
                        <span className="text-white/45">
                          Heading{" "}
                          <span className="font-semibold text-white/80">
                            {Math.round(deg)}°
                          </span>{" "}
                          {headingLabel(deg)}
                        </span>
                      ) : null;
                    })()}
                  </div>
                  {level !== "stock" && (
                    <button
                      type="button"
                      className="mt-2 text-[11px] font-semibold text-accent hover:underline"
                      onClick={() => drillInto(active.sector)}
                    >
                      Drill into stocks →
                    </button>
                  )}
                </>
              ) : (
                <p className="text-[12px] text-white/50">
                  Click a dot or row to focus a {level} trail.
                </p>
              )}
            </div>

            {/* Sector desk table */}
            <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-surface">
              <div className="shrink-0 border-b border-border px-3 py-2">
                <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                  {(LEVEL_LABEL_PLURAL[data?.level ?? level] ?? `${level}s`)
                    .replace(/^./, (c) => c.toUpperCase())}{" "}
                  · {windowSessions}d window
                </h2>
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="desk-table">
                  <thead>
                    <tr>
                      <th>Sector</th>
                      <th>Quad</th>
                      {level === "sector" && <th>Cycle</th>}
                      <th className="num">Ratio</th>
                      <th className="num">Mom</th>
                      <th className="num">n</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectors.map((s) => {
                      const on = s.sector === selected;
                      return (
                        <tr
                          key={s.sector}
                          className={on ? "selected" : ""}
                          onClick={() => setSelected(on ? null : s.sector)}
                        >
                          <td className="max-w-[140px] truncate font-medium">{s.sector}</td>
                          <td className="font-data text-[10px] uppercase text-secondary">
                            {s.quadrant ? QUADRANT_LABEL[s.quadrant] : "—"}
                          </td>
                          {level === "sector" && (
                            <td className="font-data text-[10px] text-muted">
                              {(cyclePhaseBySector[s.sector] ?? []).join("/") || "—"}
                            </td>
                          )}
                          <td className="num font-data font-semibold">
                            {s.rs_ratio?.toFixed(1) ?? "—"}
                          </td>
                          <td
                            className={`num font-data font-semibold ${
                              s.rs_momentum != null ? changeClass(s.rs_momentum) : "text-muted"
                            }`}
                          >
                            {s.rs_momentum != null
                              ? `${s.rs_momentum >= 0 ? "+" : ""}${s.rs_momentum.toFixed(2)}`
                              : "—"}
                          </td>
                          <td className="num font-data text-muted">{s.member_count}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      {data?.formula && (
        <div className="mt-3 text-[11px] text-muted">
          <button
            type="button"
            className="font-semibold uppercase tracking-wide hover:text-primary"
            onClick={() => setShowFormula((v) => !v)}
          >
            {showFormula ? "Hide" : "Show"} formula
          </button>
          {showFormula && <p className="mt-1 max-w-3xl leading-relaxed">{data.formula}</p>}
        </div>
      )}
    </AppShell>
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
  const allMomentums = sectors
    .flatMap((s) => s.trail.map((p) => p.rs_momentum))
    .filter((m): m is number => m != null);
  const rMin = Math.min(100, ...allRatios) - 1;
  const rMax = Math.max(100, ...allRatios) + 1;
  const mMin = Math.min(0, ...allMomentums) - 0.5;
  const mMax = Math.max(0, ...allMomentums) + 0.5;

  const xAt = (ratio: number) => PAD + ((ratio - rMin) / (rMax - rMin || 1)) * (W - PAD * 2);
  const yAt = (mom: number) => H - PAD - ((mom - mMin) / (mMax - mMin || 1)) * (H - PAD * 2);
  const x100 = xAt(100);
  const y0 = yAt(0);

  const labels: { key: string; x: number; y: number; anchor: "start" | "end" }[] = [
    { key: "leading", x: W - PAD - 6, y: PAD + 16, anchor: "end" },
    { key: "weakening", x: W - PAD - 6, y: H - PAD - 8, anchor: "end" },
    { key: "lagging", x: PAD + 6, y: H - PAD - 8, anchor: "start" },
    { key: "improving", x: PAD + 6, y: PAD + 16, anchor: "start" },
  ];

  const labeled = sectors.length <= MAX_LABELED;

  return (
    <div className="flex h-[70vh] flex-col overflow-hidden rounded-xl border border-border bg-surface lg:h-full">
      <div className="shrink-0 border-b border-border px-3 py-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Rotation map
        </h2>
        <p className="text-[10px] text-muted">
          Ratio 100 · Mom 0 · ink trails · lime = selected
          {!labeled && ` · labels shown up to ${MAX_LABELED} names — use the table to find others`}
        </p>
      </div>
      <div className="min-h-0 flex-1 p-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-full w-full"
        >
          {/* Subtle quadrant wash — ink only, no rainbow */}
          <rect x={x100} y={PAD} width={W - PAD - x100} height={y0 - PAD} fill="var(--text-primary)" opacity={0.03} />
          <rect x={x100} y={y0} width={W - PAD - x100} height={H - PAD - y0} fill="var(--text-primary)" opacity={0.02} />
          <rect x={PAD} y={y0} width={x100 - PAD} height={H - PAD - y0} fill="var(--text-primary)" opacity={0.02} />
          <rect x={PAD} y={PAD} width={x100 - PAD} height={y0 - PAD} fill="var(--text-primary)" opacity={0.03} />

          {/* Grid */}
          <line x1={x100} y1={PAD} x2={x100} y2={H - PAD} stroke="var(--border-strong)" strokeWidth={1.5} />
          <line x1={PAD} y1={y0} x2={W - PAD} y2={y0} stroke="var(--border-strong)" strokeWidth={1.5} />
          <line
            x1={PAD}
            y1={PAD}
            x2={PAD}
            y2={H - PAD}
            stroke="var(--border)"
            strokeWidth={1}
          />
          <line
            x1={W - PAD}
            y1={PAD}
            x2={W - PAD}
            y2={H - PAD}
            stroke="var(--border)"
            strokeWidth={1}
          />
          <line
            x1={PAD}
            y1={PAD}
            x2={W - PAD}
            y2={PAD}
            stroke="var(--border)"
            strokeWidth={1}
          />
          <line
            x1={PAD}
            y1={H - PAD}
            x2={W - PAD}
            y2={H - PAD}
            stroke="var(--border)"
            strokeWidth={1}
          />

          {labels.map(({ key, x, y, anchor }) => (
            <text
              key={key}
              x={x}
              y={y}
              textAnchor={anchor}
              fontSize={10}
              fontWeight={600}
              fill="var(--text-muted)"
              style={{ letterSpacing: "0.08em" }}
            >
              {QUADRANT_LABEL[key]?.toUpperCase()}
            </text>
          ))}

          <text
            x={x100}
            y={H - PAD + 28}
            textAnchor="middle"
            fontSize={10}
            fill="var(--text-muted)"
          >
            RS-Ratio →
          </text>
          <text
            x={14}
            y={(PAD + y0) / 2}
            textAnchor="middle"
            fontSize={10}
            fill="var(--text-muted)"
            transform={`rotate(-90, 14, ${(PAD + y0) / 2})`}
          >
            RS-Momentum →
          </text>

          {sectors.map((s) => {
            const isSel = s.sector === selected;
            const dim = selected != null && !isSel;
            const pathPts = s.trail.filter((p) => p.rs_momentum != null);
            const path = pathPts
              .map(
                (p, i) =>
                  `${i === 0 ? "M" : "L"}${xAt(p.rs_ratio).toFixed(1)},${yAt(p.rs_momentum as number).toFixed(1)}`
              )
              .join(" ");
            const last = pathPts[pathPts.length - 1];
            const prev = pathPts.length >= 2 ? pathPts[pathPts.length - 2] : null;
            const radius = 3 + Math.sqrt(s.member_count) * 0.45;
            const headingPixelDeg =
              isSel && prev
                ? (Math.atan2(
                    yAt(last.rs_momentum as number) - yAt(prev.rs_momentum as number),
                    xAt(last.rs_ratio) - xAt(prev.rs_ratio)
                  ) *
                    180) /
                  Math.PI
                : null;

            return (
              <g
                key={s.sector}
                opacity={dim ? 0.22 : 1}
                onClick={() => onSelect(isSel ? null : s.sector)}
                style={{ cursor: "pointer" }}
              >
                {path && (
                  <path
                    d={path}
                    fill="none"
                    stroke={isSel ? "var(--series-focus)" : "var(--series-bench)"}
                    strokeWidth={isSel ? 1.75 : 1}
                    opacity={isSel ? 0.85 : 0.45}
                  />
                )}
                {last && (
                  <>
                    <circle
                      cx={xAt(last.rs_ratio)}
                      cy={yAt(last.rs_momentum as number)}
                      r={isSel ? radius + 3 : radius}
                      fill={isSel ? "var(--accent)" : "var(--text-primary)"}
                      stroke={isSel ? "var(--accent-ink)" : "var(--surface)"}
                      strokeWidth={isSel ? 2 : 1}
                    />
                    {isSel && (
                      <text
                        x={xAt(last.rs_ratio)}
                        y={yAt(last.rs_momentum as number) - radius - 8}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={600}
                        fill="var(--text-primary)"
                      >
                        {s.sector}
                      </text>
                    )}
                    {!isSel && labeled && (
                      <text
                        x={xAt(last.rs_ratio) + radius + 3}
                        y={yAt(last.rs_momentum as number) + 3}
                        fontSize={9}
                        fill="var(--text-muted)"
                        opacity={dim ? 0.35 : 0.85}
                      >
                        {s.sector}
                      </text>
                    )}
                    {isSel && headingPixelDeg != null && (
                      <polygon
                        points="0,-5 11,0 0,5"
                        fill="var(--accent)"
                        stroke="var(--accent-ink)"
                        strokeWidth={1}
                        transform={`translate(${xAt(last.rs_ratio)}, ${yAt(
                          last.rs_momentum as number
                        )}) rotate(${headingPixelDeg})`}
                      />
                    )}
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
