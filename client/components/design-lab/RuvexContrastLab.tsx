"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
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
 * Contrast v2 (+ morph) — BayFi/Ruvex grammar.
 * Morph: double-click / Morph button → shared layoutId overlay (beUI-style transfer).
 */
export function RuvexContrastLab() {
  const [mode, setMode] = useState<RxMode>("light");
  const [view, setView] = useState<"sectoral" | "industry">("sectoral");
  const [sector, setSector] = useState(RX_SECTORS[0].name);
  const [industry, setIndustry] = useState(RX_INDUSTRIES[0].name);
  const [hoverInd, setHoverInd] = useState<string | null>(null);
  const [morphOpen, setMorphOpen] = useState(false);

  const t = mode === "light" ? rxLight : rxDark;
  const activeIndName = hoverInd ?? industry;
  const activeInd = RX_INDUSTRIES.find((i) => i.name === activeIndName)!;
  const activeSec = RX_SECTORS.find((s) => s.name === sector)!;
  const insides = useMemo(
    () => RX_INDUSTRIES.filter((i) => i.sector === sector),
    [sector],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMorphOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <LayoutGroup id="contrast-v2">
      <div
        className="relative min-h-[860px] overflow-hidden rounded-[20px]"
        style={{
          background: t.page,
          color: t.ink,
          fontFamily: "var(--font-fox), system-ui, sans-serif",
          boxShadow: t.softShadow,
        }}
      >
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
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
              style={{ background: t.page, color: t.muted }}
            >
              v2 · morph
            </span>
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
                Contrast v2 · click selects · double-click / Morph → expand · Esc closes
              </p>
              <h1 className="mt-1 text-[28px] font-semibold tracking-tight md:text-[34px]">
                {view === "sectoral" ? "Sector pressure" : "Industry packs"}
              </h1>
            </div>
            <div className="rounded-2xl px-4 py-3" style={{ background: t.charcoal, color: "#fff", minWidth: 160 }}>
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
              onMorph={() => setMorphOpen(true)}
            />
          ) : (
            <IndustryContrast
              t={t}
              industry={industry}
              setIndustry={setIndustry}
              hoverInd={hoverInd}
              setHoverInd={setHoverInd}
              activeInd={activeInd}
              onMorph={() => setMorphOpen(true)}
            />
          )}
        </div>

        <AnimatePresence>
          {morphOpen && (
            <motion.div
              className="absolute inset-0 z-40 flex items-end justify-center p-4 sm:items-center"
              style={{ background: "rgba(0,0,0,0.45)" }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMorphOpen(false)}
            >
              <motion.div
                layoutId={view === "sectoral" ? `sec-${sector}` : `ind-${industry}`}
                className="max-h-[85%] w-full max-w-lg overflow-auto rounded-[24px] p-5 shadow-2xl"
                style={{ background: t.surface, color: t.ink }}
                onClick={(e) => e.stopPropagation()}
                transition={{ type: "spring", stiffness: 380, damping: 34 }}
              >
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: t.muted }}>
                  Morph focus · Esc
                </div>
                <h2 className="text-[26px] font-semibold tracking-tight">
                  {view === "sectoral" ? activeSec.name : activeInd.name}
                </h2>
                <div className="mt-3 flex gap-6">
                  <div>
                    <div className="text-[10px] uppercase" style={{ color: t.muted }}>
                      {view === "sectoral" ? "Day" : "Hot"}
                    </div>
                    <Mono className="text-[28px] font-medium">
                      {view === "sectoral" ? fmt(activeSec.ret) : `${activeInd.hot}%`}
                    </Mono>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase" style={{ color: t.muted }}>
                      {view === "sectoral" ? "Hot" : "Median"}
                    </div>
                    <Mono className="text-[28px] font-medium" style={{ color: t.up }}>
                      {view === "sectoral" ? `${activeSec.hot}%` : fmt(activeInd.median)}
                    </Mono>
                  </div>
                </div>
                <div className="mt-4 h-[120px]">
                  <DualChart t={t} a={SERIES_A} b={SERIES_B} />
                </div>
                <ul className="mt-4 space-y-2">
                  {(view === "sectoral"
                    ? insides.flatMap((i) => i.drivers.slice(0, 1).map((d) => ({ ...d, label: i.name })))
                    : activeInd.drivers.map((d) => ({ ...d, label: "Driver" }))
                  ).map((row) => (
                    <li
                      key={row.sym}
                      className="flex items-center justify-between rounded-xl px-3 py-2"
                      style={{ background: t.page }}
                    >
                      <div>
                        <div className="text-[13px] font-semibold">{row.sym}</div>
                        <div className="text-[11px]" style={{ color: t.muted }}>
                          {row.label}
                        </div>
                      </div>
                      <Mono style={{ color: t.up }}>{fmt(row.ret)}</Mono>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="mt-4 w-full rounded-full py-2.5 text-[13px] font-semibold"
                  style={{ background: t.accent, color: t.accentInk }}
                  onClick={() => setMorphOpen(false)}
                >
                  Close
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  );
}

function SectoralContrast({
  t,
  sector,
  setSector,
  activeSec,
  insides,
  onMorph,
}: {
  t: RxTheme;
  sector: string;
  setSector: (s: string) => void;
  activeSec: (typeof RX_SECTORS)[0];
  insides: typeof RX_INDUSTRIES;
  onMorph: () => void;
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <section className="rounded-[20px] p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold">All sectors</h2>
            <span className="text-[11px]" style={{ color: t.muted }}>
              Double-click → morph
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {RX_SECTORS.map((s) => {
              const on = s.name === sector;
              return (
                <motion.button
                  key={s.name}
                  type="button"
                  layoutId={on && !false ? `sec-${s.name}` : undefined}
                  onClick={() => setSector(s.name)}
                  onDoubleClick={() => {
                    setSector(s.name);
                    onMorph();
                  }}
                  className="rounded-2xl p-3 text-left"
                  style={{
                    background: on ? t.accent : t.page,
                    color: on ? t.accentInk : t.ink,
                  }}
                  transition={{ type: "spring", stiffness: 400, damping: 36 }}
                >
                  <div className="text-[13px] font-semibold">{s.name}</div>
                  <div className="mt-2 flex items-end justify-between">
                    <Mono className="text-[22px] font-medium">{fmt(s.ret)}</Mono>
                    <span className="text-[11px]" style={{ opacity: 0.7 }}>
                      hot {s.hot}%
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>
        </section>

        <section className="rounded-[20px] p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-2">
            <h2 className="text-[15px] font-semibold">{activeSec.name} vs market</h2>
            <p className="text-[11px]" style={{ color: t.muted }}>
              Accent = sector · gray = Nifty proxy
            </p>
          </div>
          <div className="h-[200px]">
            <DualChart t={t} a={SERIES_A} b={SERIES_B} />
          </div>
        </section>
      </div>

      <aside className="space-y-3">
        <div className="overflow-hidden rounded-[20px]" style={{ boxShadow: t.softShadow }}>
          <div className="px-4 py-3" style={{ background: t.charcoal, color: "#fff" }}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] uppercase tracking-[0.14em] opacity-60">Focused sector</div>
                <div className="mt-1 text-[18px] font-semibold">{activeSec.name}</div>
                <Mono className="mt-1 text-[28px] font-medium">{fmt(activeSec.ret)}</Mono>
              </div>
              <button
                type="button"
                onClick={onMorph}
                className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                style={{ background: t.accent, color: t.accentInk }}
              >
                Morph
              </button>
            </div>
          </div>
          {(insides.length
            ? insides
            : [{ name: "—", sector: activeSec.name, hot: activeSec.hot, median: activeSec.ret, drivers: [] }]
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
  onMorph,
}: {
  t: RxTheme;
  industry: string;
  setIndustry: (s: string) => void;
  hoverInd: string | null;
  setHoverInd: (s: string | null) => void;
  activeInd: (typeof RX_INDUSTRIES)[0];
  onMorph: () => void;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
      <div className="rounded-[20px] p-3" style={{ background: t.surface, boxShadow: t.softShadow }}>
        <div className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: t.muted }}>
          Rank · hover / double-click morph
        </div>
        <ul className="space-y-1">
          {RX_INDUSTRIES.map((row, idx) => {
            const on = row.name === industry;
            const preview = row.name === hoverInd;
            const hot = on || preview;
            return (
              <li key={row.name}>
                <motion.button
                  type="button"
                  layoutId={on ? `ind-${row.name}` : undefined}
                  onMouseEnter={() => setHoverInd(row.name)}
                  onMouseLeave={() => setHoverInd(null)}
                  onClick={() => setIndustry(row.name)}
                  onDoubleClick={() => {
                    setIndustry(row.name);
                    onMorph();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 text-left"
                  style={{
                    background: hot ? t.accent : "transparent",
                    color: hot ? t.accentInk : t.ink,
                  }}
                  transition={{ type: "spring", stiffness: 400, damping: 36 }}
                >
                  <Mono className="w-5 text-[11px]" style={{ opacity: 0.6 }}>
                    {idx + 1}
                  </Mono>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{row.name}</span>
                  <Mono className="text-[12px] font-medium">{row.hot}%</Mono>
                </motion.button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="space-y-4">
        <section className="rounded-[20px] p-5" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: t.muted }}>
                {hoverInd && hoverInd !== industry ? "Preview" : "Stage"} · {activeInd.sector}
              </div>
              <h2 className="mt-1 text-[28px] font-semibold tracking-tight md:text-[32px]">{activeInd.name}</h2>
            </div>
            <div className="flex items-start gap-4">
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
              <button
                type="button"
                onClick={onMorph}
                className="rounded-full px-3 py-1.5 text-[11px] font-semibold"
                style={{ background: t.accent, color: t.accentInk }}
              >
                Morph
              </button>
            </div>
          </div>
          <div className="mt-5 h-[160px]">
            <DualChart t={t} a={SERIES_A} b={SERIES_B} />
          </div>
        </section>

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
