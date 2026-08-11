"use client";

import { useMemo, useState } from "react";
import {
  RX_INDUSTRIES,
  RX_SECTORS,
  SERIES_A,
  SERIES_B,
  fmt,
  rxDark,
  rxLight,
  type RxMode,
  type RxTheme,
} from "./ruvexTheme";

function DualChart({ t, a, b }: { t: RxTheme; a: number[]; b: number[] }) {
  const w = 640;
  const h = 200;
  const pad = 12;
  const all = [...a, ...b];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const path = (pts: number[]) =>
    pts
      .map((p, i) => {
        const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
        const y = pad + (1 - (p - min) / span) * (h - pad * 2);
        return `${i === 0 ? "M" : "L"}${x} ${y}`;
      })
      .join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-full w-full" preserveAspectRatio="none">
      <path d={path(b)} fill="none" stroke={t.track} strokeWidth="2.5" strokeLinecap="round" />
      <path d={path(a)} fill="none" stroke={t.accent} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function Mono({
  children,
  className = "",
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span
      className={className}
      style={{
        fontFamily: "var(--font-fox-mono), ui-monospace, monospace",
        fontVariantNumeric: "tabular-nums",
        ...style,
      }}
    >
      {children}
    </span>
  );
}

/**
 * Ruvex / BayFi contrast exploration — separate from locked Fox v2.
 * One accent · high contrast · stacked modules · dual series · top nav.
 */
export function RuvexContrastLab() {
  const [mode, setMode] = useState<RxMode>("light");
  const [view, setView] = useState<"sectoral" | "industry">("sectoral");
  const [sector, setSector] = useState(RX_SECTORS[0].name);
  const [industry, setIndustry] = useState(RX_INDUSTRIES[0].name);
  const [hoverInd, setHoverInd] = useState<string | null>(null);

  const t = mode === "light" ? rxLight : rxDark;
  const activeIndName = hoverInd ?? industry;
  const activeInd = RX_INDUSTRIES.find((i) => i.name === activeIndName)!;
  const activeSec = RX_SECTORS.find((s) => s.name === sector)!;
  const insides = useMemo(
    () => RX_INDUSTRIES.filter((i) => i.sector === sector),
    [sector],
  );

  return (
    <div
      className="min-h-[860px] rounded-[20px] overflow-hidden"
      style={{
        background: t.page,
        color: t.ink,
        fontFamily: "var(--font-fox), system-ui, sans-serif",
        boxShadow: t.softShadow,
      }}
    >
      {/* Top nav — BayFi/Ruvex: search + sparse chrome, no fat sidebar */}
      <header
        className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-5"
        style={{ background: t.surface, borderBottom: `1px solid ${t.border}` }}
      >
        <div className="flex items-center gap-2">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-bold"
            style={{ background: t.accent, color: t.accentInk }}
          >
            Æ
          </span>
          <span className="text-[17px] font-semibold tracking-tight">Aether</span>
        </div>

        <div
          className="order-3 flex min-w-[200px] flex-[1_1_220px] items-center gap-2 rounded-full px-4 py-2.5 text-[13px] md:order-none"
          style={{ background: t.page, color: t.muted }}
        >
          <span aria-hidden>⌕</span>
          Search industries, sectors, symbols…
        </div>

        <div className="ml-auto flex items-center gap-2">
          <div className="flex rounded-full p-0.5" style={{ background: t.page }}>
            {(
              [
                ["sectoral", "Sectoral"],
                ["industry", "Top gainers"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className="rounded-full px-3 py-1.5 text-[12px] font-semibold"
                style={{
                  background: view === id ? t.charcoal : "transparent",
                  color: view === id ? "#fff" : t.muted,
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex rounded-full p-0.5" style={{ background: t.page }}>
            {(["light", "dark"] as RxMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className="rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize"
                style={{
                  background: mode === m ? t.accent : "transparent",
                  color: mode === m ? t.accentInk : t.muted,
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="p-4 md:p-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium" style={{ color: t.muted }}>
              Contrast exploration · BayFi / Ruvex grammar · fake NSE data
            </p>
            <h1 className="mt-1 text-[28px] font-semibold tracking-tight md:text-[34px]" style={{ color: t.ink }}>
              {view === "sectoral" ? "Sector pressure" : "Industry packs"}
            </h1>
            <p className="mt-1 max-w-xl text-[14px]" style={{ color: t.muted }}>
              One accent. High contrast. Selection = solid slab. Overview stays while detail focuses.
            </p>
          </div>
          <div
            className="rounded-2xl px-4 py-3"
            style={{ background: t.charcoal, color: "#fff", minWidth: 160 }}
          >
            <div className="text-[10px] uppercase tracking-[0.14em] opacity-70">Session breadth</div>
            <Mono className="text-[22px] font-medium">61% hot</Mono>
          </div>
        </div>

        {view === "sectoral" ? (
          <SectoralContrast
            t={t}
            sector={sector}
            setSector={setSector}
            activeSec={activeSec}
            insides={insides}
          />
        ) : (
          <IndustryContrast
            t={t}
            industry={industry}
            setIndustry={setIndustry}
            hoverInd={hoverInd}
            setHoverInd={setHoverInd}
            activeInd={activeInd}
          />
        )}
      </div>
    </div>
  );
}

function SectoralContrast({
  t,
  sector,
  setSector,
  activeSec,
  insides,
}: {
  t: RxTheme;
  sector: string;
  setSector: (s: string) => void;
  activeSec: (typeof RX_SECTORS)[0];
  insides: typeof RX_INDUSTRIES;
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        {/* Pressure map — selected = accent fill like Ruvex crypto row */}
        <section className="rounded-[20px] p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold">All sectors</h2>
            <span className="text-[11px]" style={{ color: t.muted }}>
              Click → accent slab
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {RX_SECTORS.map((s) => {
              const on = s.name === sector;
              return (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => setSector(s.name)}
                  className="rounded-2xl p-3 text-left transition-all duration-200"
                  style={{
                    background: on ? t.accent : t.page,
                    color: on ? t.accentInk : t.ink,
                    transform: on ? "scale(1.02)" : "scale(1)",
                  }}
                >
                  <div className="text-[13px] font-semibold">{s.name}</div>
                  <div className="mt-2 flex items-end justify-between">
                    <Mono className="text-[22px] font-medium">{fmt(s.ret)}</Mono>
                    <span className="text-[11px]" style={{ opacity: 0.7 }}>
                      hot {s.hot}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Dual series chart */}
        <section className="rounded-[20px] p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold">{activeSec.name} vs market</h2>
              <p className="text-[11px]" style={{ color: t.muted }}>
                Accent = sector · gray = Nifty proxy
              </p>
            </div>
            <div className="flex gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: t.accent }} /> This window
              </span>
              <span className="inline-flex items-center gap-1.5" style={{ color: t.muted }}>
                <span className="h-2 w-2 rounded-full" style={{ background: t.track }} /> Benchmark
              </span>
            </div>
          </div>
          <div className="h-[200px]">
            <DualChart t={t} a={SERIES_A} b={SERIES_B} />
          </div>
        </section>
      </div>

      {/* Stacked modules rail — Ruvex account stack */}
      <aside className="space-y-3">
        <div className="rounded-[20px] overflow-hidden" style={{ boxShadow: t.softShadow }}>
          <div className="px-4 py-3" style={{ background: t.charcoal, color: "#fff" }}>
            <div className="text-[10px] uppercase tracking-[0.14em] opacity-60">Focused sector</div>
            <div className="mt-1 text-[18px] font-semibold">{activeSec.name}</div>
            <Mono className="mt-1 text-[28px] font-medium">{fmt(activeSec.ret)}</Mono>
          </div>
          {(insides.length
            ? insides
            : [{ name: "—", sector, hot: activeSec.hot, median: activeSec.ret, drivers: [] }]
          ).map((ind, i) => (
            <div
              key={ind.name}
              className="flex items-center justify-between px-4 py-3"
              style={{
                background: i === 0 ? t.accent : t.surface,
                color: i === 0 ? t.accentInk : t.ink,
                borderTop: `1px solid ${t.border}`,
              }}
            >
              <div>
                <div className="text-[13px] font-semibold">{ind.name}</div>
                <div className="text-[11px]" style={{ opacity: 0.7 }}>
                  hot {ind.hot}%
                </div>
              </div>
              <Mono className="text-[14px] font-medium">{fmt(ind.median)}</Mono>
            </div>
          ))}
        </div>

        <div className="rounded-[20px] p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: t.muted }}>
            Depth
          </div>
          <div className="mt-2 space-y-2 text-[13px]">
            <div className="flex justify-between">
              <span style={{ color: t.muted }}>Hot breadth</span>
              <Mono className="font-semibold">{activeSec.hot}%</Mono>
            </div>
            <div className="flex justify-between">
              <span style={{ color: t.muted }}>Industries shown</span>
              <Mono className="font-semibold">{insides.length || 2}</Mono>
            </div>
            <div className="flex justify-between">
              <span style={{ color: t.muted }}>Job</span>
              <span className="font-medium">Macro map → focus</span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

function IndustryContrast({
  t,
  industry,
  setIndustry,
  hoverInd,
  setHoverInd,
  activeInd,
}: {
  t: RxTheme;
  industry: string;
  setIndustry: (s: string) => void;
  hoverInd: string | null;
  setHoverInd: (s: string | null) => void;
  activeInd: (typeof RX_INDUSTRIES)[0];
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
      {/* Rank list */}
      <div className="rounded-[20px] p-3" style={{ background: t.surface, boxShadow: t.softShadow }}>
        <div className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: t.muted }}>
          Rank · hover previews
        </div>
        <ul className="space-y-1">
          {RX_INDUSTRIES.map((row, idx) => {
            const on = row.name === industry;
            const preview = row.name === hoverInd;
            const hot = on || preview;
            return (
              <li key={row.name}>
                <button
                  type="button"
                  onMouseEnter={() => setHoverInd(row.name)}
                  onMouseLeave={() => setHoverInd(null)}
                  onClick={() => setIndustry(row.name)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 text-left transition-colors duration-150"
                  style={{
                    background: hot ? t.accent : "transparent",
                    color: hot ? t.accentInk : t.ink,
                  }}
                >
                  <Mono className="w-5 text-[11px]" style={{ opacity: 0.6 }}>
                    {idx + 1}
                  </Mono>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{row.name}</span>
                  <Mono className="text-[12px] font-medium">{row.hot}%</Mono>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Stage */}
      <div className="space-y-4">
        <section className="rounded-[20px] p-5" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: t.muted }}>
                {hoverInd && hoverInd !== industry ? "Preview" : "Stage"} · {activeInd.sector}
              </div>
              <h2 className="mt-1 text-[28px] font-semibold tracking-tight md:text-[32px]">{activeInd.name}</h2>
            </div>
            <div className="flex gap-5">
              <div>
                <div className="text-[10px] uppercase" style={{ color: t.muted }}>
                  Hot
                </div>
                <Mono className="text-[26px] font-medium">{activeInd.hot}%</Mono>
              </div>
              <div>
                <div className="text-[10px] uppercase" style={{ color: t.muted }}>
                  Median
                </div>
                <Mono className="text-[26px] font-medium" style={{ color: t.up }}>
                  {fmt(activeInd.median)}
                </Mono>
              </div>
            </div>
          </div>

          <div className="mt-5 h-[160px]">
            <DualChart t={t} a={SERIES_A} b={SERIES_B} />
          </div>
        </section>

        {/* Driver stack — accent on #1 */}
        <section className="overflow-hidden rounded-[20px]" style={{ boxShadow: t.softShadow }}>
          {activeInd.drivers.map((d, i) => (
            <div
              key={d.sym}
              className="flex items-center justify-between px-4 py-3.5"
              style={{
                background: i === 0 ? t.accent : t.surface,
                color: i === 0 ? t.accentInk : t.ink,
                borderTop: i === 0 ? undefined : `1px solid ${t.border}`,
              }}
            >
              <div className="flex items-center gap-3">
                <Mono className="text-[12px]" style={{ opacity: 0.55 }}>
                  {i + 1}
                </Mono>
                <div>
                  <div className="text-[14px] font-semibold">{d.sym}</div>
                  <div className="text-[11px]" style={{ opacity: 0.65 }}>
                    Driver
                  </div>
                </div>
              </div>
              <div className="text-right">
                <Mono className="block text-[16px] font-medium">{d.price}</Mono>
                <Mono className="text-[12px]" style={{ color: i === 0 ? t.accentInk : t.up }}>
                  {fmt(d.ret)}
                </Mono>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
