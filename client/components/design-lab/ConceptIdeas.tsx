"use client";

import { useEffect, useState } from "react";
import {
  INDUSTRY_GAINERS,
  OVERALL_TOPS,
  SECTORS,
  tileBg,
  type FoxTheme,
  type IndustryGainer,
} from "./foxTheme";
import { Mono, Spark, fmtPct } from "./FoxBits";

type IdeaId = "pressure" | "spotlight" | "expand" | "dual";

const IDEAS: { id: IdeaId; lane: string; title: string; pitch: string }[] = [
  {
    id: "pressure",
    lane: "Sectoral",
    title: "Pressure Map + Rail",
    pitch: "All sectors as a soft map. Click one → rail docks industries + leaders. Map never leaves.",
  },
  {
    id: "spotlight",
    lane: "Sectoral",
    title: "Spotlight Stage",
    pitch: "Quiet strip of sectors. Click promotes one to center stage; strip becomes breadcrumb.",
  },
  {
    id: "expand",
    lane: "Industry",
    title: "Rank → Expand",
    pitch: "Leaderboard is the hero. Click a row → it morphs open with driver tiles. Rank order stays.",
  },
  {
    id: "dual",
    lane: "Industry",
    title: "Dual Pane",
    pitch: "List always left. Stage right swaps on hover/click — desk pattern, zero page jump.",
  },
];

export function ConceptIdeas({ t }: { t: FoxTheme }) {
  const [idea, setIdea] = useState<IdeaId>("pressure");

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: t.muted }}>
          Concept gallery · not a clone of Overview
        </p>
        <h2 className="mt-1 text-[22px] font-semibold tracking-tight" style={{ color: t.ink }}>
          Ways the product can move
        </h2>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed" style={{ color: t.muted }}>
          Sectoral = macro map. Industry gainers = ranked packs. Same Fox color language; each idea is a
          different overview → focus transition. Click through — Escape / clear collapses focus.
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {IDEAS.map((item) => {
          const on = idea === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setIdea(item.id)}
              className="rounded-xl p-3 text-left transition"
              style={{
                background: on ? t.purple : t.surface,
                color: on ? "#fff" : t.ink,
                boxShadow: t.softShadow,
                border: `1px solid ${on ? t.purple : t.border}`,
              }}
            >
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ opacity: on ? 0.8 : 1, color: on ? "#fff" : t.muted }}>
                {item.lane}
              </div>
              <div className="mt-1 text-[14px] font-semibold">{item.title}</div>
              <div className="mt-1 text-[11px] leading-snug" style={{ opacity: on ? 0.85 : 1, color: on ? "#fff" : t.muted }}>
                {item.pitch}
              </div>
            </button>
          );
        })}
      </div>

      <div
        className="overflow-hidden rounded-xl"
        style={{ background: t.surface, boxShadow: t.softShadow, border: `1px solid ${t.border}` }}
      >
        {idea === "pressure" && <PressureMap t={t} />}
        {idea === "spotlight" && <SpotlightStage t={t} />}
        {idea === "expand" && <RankExpand t={t} />}
        {idea === "dual" && <DualPane t={t} />}
      </div>
    </div>
  );
}

function useEsc(clear: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, clear]);
}

/** 1 — Sectoral: grid map + docking rail */
function PressureMap({ t }: { t: FoxTheme }) {
  const [sel, setSel] = useState<string | null>(null);
  const sector = SECTORS.find((s) => s.sector === sel) ?? null;
  const insides = INDUSTRY_GAINERS.filter((i) => i.sector === sel);
  useEsc(() => setSel(null), !!sel);

  return (
    <div className="grid lg:grid-cols-[1fr_300px]">
      <div className="p-4 md:p-5" style={{ borderRight: `1px solid ${t.border}` }}>
        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="text-[15px] font-semibold" style={{ color: t.ink }}>
            Sector pressure
          </h3>
          <span className="text-[11px]" style={{ color: t.muted }}>
            {sel ? "Focused · Esc to clear" : "Click a cell"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SECTORS.map((s) => {
            const on = s.sector === sel;
            const dim = sel && !on;
            return (
              <button
                key={s.sector}
                type="button"
                onClick={() => setSel(on ? null : s.sector)}
                className="rounded-xl p-3 text-left transition-all duration-200"
                style={{
                  background: tileBg(t, s.bgKey),
                  opacity: dim ? 0.35 : 1,
                  transform: on ? "scale(1.02)" : "scale(1)",
                  boxShadow: on ? `0 0 0 2px ${t.purple}` : "none",
                }}
              >
                <div className="text-[12px] font-semibold" style={{ color: t.ink }}>
                  {s.sector}
                </div>
                <div className="mt-2 flex items-end justify-between">
                  <Mono className="text-[20px] font-medium" style={{ color: t.ink }}>
                    {fmtPct(s.dayRet)}
                  </Mono>
                  <span className="text-[10px]" style={{ color: t.muted }}>
                    hot {s.hotPct}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <aside
        className="p-4 transition-all duration-200 md:p-5"
        style={{
          background: sel ? t.page : t.surface,
          minHeight: 320,
        }}
      >
        {!sector ? (
          <div className="flex h-full min-h-[280px] flex-col justify-center">
            <p className="text-[13px] font-semibold" style={{ color: t.ink }}>
              Detail rail
            </p>
            <p className="mt-1 text-[12px] leading-relaxed" style={{ color: t.muted }}>
              Overview stays. Selection docks here — industries inside the sector, then leader names.
              Orientation never resets.
            </p>
          </div>
        ) : (
          <div className="animate-[fadeIn_0.2s_ease]">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: t.muted }}>
              Inside
            </div>
            <h4 className="text-[18px] font-semibold" style={{ color: t.ink }}>
              {sector.sector}
            </h4>
            <div className="mt-2 flex gap-3">
              <Mono style={{ color: sector.dayRet >= 0 ? t.up : t.down }}>{fmtPct(sector.dayRet)}</Mono>
              <span className="text-[12px]" style={{ color: t.muted }}>
                hot {sector.hotPct}%
              </span>
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: t.muted }}>
                Industries
              </p>
              {(insides.length ? insides : sector.leaders.map(leaderAsFake)).map((row) => (
                <div
                  key={row.industry}
                  className="flex items-center justify-between rounded-lg px-3 py-2"
                  style={{ background: t.surface }}
                >
                  <span className="text-[13px] font-semibold" style={{ color: t.ink }}>
                    {row.industry}
                  </span>
                  <Mono className="text-[12px]" style={{ color: t.purple }}>
                    {"hotPct" in row ? `${row.hotPct}%` : "—"}
                  </Mono>
                </div>
              ))}
            </div>

            <div className="mt-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: t.muted }}>
                Leaders
              </p>
              <div className="flex flex-wrap gap-1.5">
                {sector.leaders.map((name) => (
                  <span
                    key={name}
                    className="rounded-full px-2.5 py-1 text-[11px] font-medium"
                    style={{ background: t.purple, color: "#fff" }}
                  >
                    {name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

function leaderAsFake(name: string): IndustryGainer {
  return {
    industry: name,
    sector: "",
    hotPct: 40,
    median: 1,
    dayRet: 1,
    bgKey: "mint",
    top: [],
    segments: [],
  };
}

/** 2 — Sectoral: strip → promoted stage */
function SpotlightStage({ t }: { t: FoxTheme }) {
  const [sel, setSel] = useState<string>(SECTORS[0].sector);
  const sector = SECTORS.find((s) => s.sector === sel)!;
  const insides = INDUSTRY_GAINERS.filter((i) => i.sector === sel);
  useEsc(() => setSel(SECTORS[0].sector), false);

  return (
    <div className="p-4 md:p-5">
      {/* Breadcrumb strip */}
      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {SECTORS.map((s) => {
          const on = s.sector === sel;
          return (
            <button
              key={s.sector}
              type="button"
              onClick={() => setSel(s.sector)}
              className="shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-all duration-200"
              style={{
                background: on ? t.purple : t.page,
                color: on ? "#fff" : t.muted,
                transform: on ? "translateY(-1px)" : undefined,
              }}
            >
              {s.sector}
            </button>
          );
        })}
      </div>

      {/* Stage */}
      <div
        className="rounded-2xl p-5 transition-colors duration-200 md:p-6"
        style={{ background: tileBg(t, sector.bgKey) }}
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: t.muted }}>
              Spotlight
            </div>
            <h3 className="mt-1 text-[28px] font-semibold tracking-tight" style={{ color: t.ink }}>
              {sector.sector}
            </h3>
            <p className="mt-1 text-[13px]" style={{ color: t.muted }}>
              {sector.industries} industries · leaders {sector.leaders.join(" · ")}
            </p>
          </div>
          <div className="text-right">
            <div className="text-[11px]" style={{ color: t.muted }}>
              Day return
            </div>
            <Mono className="text-[36px] font-medium leading-none" style={{ color: t.ink }}>
              {fmtPct(sector.dayRet)}
            </Mono>
            <div className="mt-1 text-[12px]" style={{ color: t.muted }}>
              hot breadth {sector.hotPct}%
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(insides.length
            ? insides
            : sector.leaders.map((name, i) => ({
                ...leaderAsFake(name),
                hotPct: sector.hotPct - i * 6,
                dayRet: sector.dayRet - i * 0.3,
                bgKey: SECTORS[i % SECTORS.length].bgKey,
              }))
          ).map((ind) => (
            <div
              key={ind.industry}
              className="rounded-xl bg-white/70 p-3 backdrop-blur-sm dark:bg-black/20"
              style={{ background: t.mode === "dark" ? "rgba(0,0,0,0.25)" : "rgba(255,255,255,0.72)" }}
            >
              <div className="text-[13px] font-semibold" style={{ color: t.ink }}>
                {ind.industry}
              </div>
              <div className="mt-2 flex justify-between">
                <Mono style={{ color: t.purple }}>{ind.hotPct}% hot</Mono>
                <Mono style={{ color: ind.dayRet >= 0 ? t.up : t.down }}>{fmtPct(ind.dayRet)}</Mono>
              </div>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-3 text-[11px]" style={{ color: t.muted }}>
        Transition idea: selection never navigates away — the stage re-paints; the strip is always the map.
      </p>
    </div>
  );
}

/** 3 — Industry: accordion expand in the rank list */
function RankExpand({ t }: { t: FoxTheme }) {
  const [open, setOpen] = useState<string | null>(INDUSTRY_GAINERS[0].industry);
  useEsc(() => setOpen(null), !!open);

  return (
    <div className="p-4 md:p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="text-[15px] font-semibold" style={{ color: t.ink }}>
          Industry leaderboard
        </h3>
        <span className="text-[11px]" style={{ color: t.muted }}>
          Rank stays · row expands
        </span>
      </div>
      <div className="space-y-2">
        {INDUSTRY_GAINERS.map((row, idx) => {
          const isOpen = open === row.industry;
          return (
            <div
              key={row.industry}
              className="overflow-hidden rounded-xl transition-all duration-200"
              style={{
                background: isOpen ? t.page : t.surface,
                border: `1px solid ${isOpen ? t.purple : t.border}`,
                boxShadow: isOpen ? t.softShadow : "none",
              }}
            >
              <button
                type="button"
                className="flex w-full items-center gap-3 px-3 py-3 text-left md:px-4"
                onClick={() => setOpen(isOpen ? null : row.industry)}
              >
                <Mono className="w-6 text-[12px]" style={{ color: t.muted }}>
                  {String(idx + 1).padStart(2, "0")}
                </Mono>
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-semibold"
                  style={{ background: tileBg(t, row.bgKey), color: t.ink }}
                >
                  {row.industry.slice(0, 1)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-semibold" style={{ color: t.ink }}>
                    {row.industry}
                  </div>
                  <div className="text-[11px]" style={{ color: t.muted }}>
                    {row.sector}
                  </div>
                </div>
                <div className="hidden text-right sm:block">
                  <div className="text-[10px] uppercase" style={{ color: t.muted }}>
                    Hot
                  </div>
                  <Mono className="text-[15px] font-medium" style={{ color: t.purple }}>
                    {row.hotPct}%
                  </Mono>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase" style={{ color: t.muted }}>
                    Median
                  </div>
                  <Mono className="text-[15px] font-medium" style={{ color: row.median >= 0 ? t.up : t.down }}>
                    {fmtPct(row.median)}
                  </Mono>
                </div>
                <span className="text-[12px]" style={{ color: t.muted }}>
                  {isOpen ? "▾" : "▸"}
                </span>
              </button>

              <div
                className="grid transition-all duration-200 ease-out"
                style={{
                  gridTemplateRows: isOpen ? "1fr" : "0fr",
                  opacity: isOpen ? 1 : 0,
                }}
              >
                <div className="overflow-hidden">
                  <div className="border-t px-3 pb-4 pt-2 md:px-4" style={{ borderColor: t.border }}>
                    <div className="mb-2 text-[11px]" style={{ color: t.muted }}>
                      Drivers in {row.industry}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {row.top.map((stock) => (
                        <div
                          key={stock.symbol}
                          className="rounded-lg px-3 py-2.5"
                          style={{ background: tileBg(t, stock.tintKey) }}
                        >
                          <div className="flex justify-between gap-2">
                            <span className="text-[12px] font-semibold" style={{ color: t.ink }}>
                              {stock.symbol}
                            </span>
                            <Mono className="text-[12px]" style={{ color: t.up }}>
                              {fmtPct(stock.ret)}
                            </Mono>
                          </div>
                          <Mono className="mt-1 text-[14px] font-medium" style={{ color: t.ink }}>
                            {stock.price}
                          </Mono>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {row.segments.map((s) => (
                        <span
                          key={s.symbol}
                          className="rounded-md px-2 py-0.5 text-[10px] font-medium"
                          style={{ background: t.surface, color: t.muted }}
                        >
                          {s.symbol} {s.w}%
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 4 — Industry: dual pane list + stage */
function DualPane({ t }: { t: FoxTheme }) {
  const [sel, setSel] = useState(INDUSTRY_GAINERS[0].industry);
  const [hover, setHover] = useState<string | null>(null);
  const activeName = hover ?? sel;
  const active = INDUSTRY_GAINERS.find((i) => i.industry === activeName) ?? INDUSTRY_GAINERS[0];

  return (
    <div className="grid lg:grid-cols-[340px_1fr]">
      <div className="border-b p-3 lg:border-b-0 lg:border-r" style={{ borderColor: t.border }}>
        <div className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: t.muted }}>
          Rank · hover previews
        </div>
        <ul className="space-y-1">
          {INDUSTRY_GAINERS.map((row, idx) => {
            const on = row.industry === sel;
            const preview = row.industry === hover;
            return (
              <li key={row.industry}>
                <button
                  type="button"
                  onMouseEnter={() => setHover(row.industry)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => setSel(row.industry)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left transition-colors duration-150"
                  style={{
                    background: on || preview ? t.page : "transparent",
                    boxShadow: on ? `inset 3px 0 0 ${t.purple}` : undefined,
                  }}
                >
                  <Mono className="w-5 text-[11px]" style={{ color: t.muted }}>
                    {idx + 1}
                  </Mono>
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: tileBg(t, row.bgKey) }}
                  />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" style={{ color: t.ink }}>
                    {row.industry}
                  </span>
                  <Mono className="text-[12px]" style={{ color: t.purple }}>
                    {row.hotPct}%
                  </Mono>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: t.muted }}>
              Stage {hover && hover !== sel ? "· preview" : "· locked"}
            </div>
            <h3 className="mt-1 text-[24px] font-semibold tracking-tight" style={{ color: t.ink }}>
              {active.industry}
            </h3>
            <p className="text-[12px]" style={{ color: t.muted }}>
              {active.sector}
            </p>
          </div>
          <div className="flex gap-4">
            <div className="text-right">
              <div className="text-[10px] uppercase" style={{ color: t.muted }}>
                Hot
              </div>
              <Mono className="text-[22px] font-medium" style={{ color: t.purple }}>
                {active.hotPct}%
              </Mono>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase" style={{ color: t.muted }}>
                Median
              </div>
              <Mono className="text-[22px] font-medium" style={{ color: t.up }}>
                {fmtPct(active.median)}
              </Mono>
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {active.top.map((stock) => (
            <div key={stock.symbol} className="rounded-xl p-3" style={{ background: tileBg(t, stock.tintKey) }}>
              <div className="flex items-start justify-between">
                <span className="text-[13px] font-semibold" style={{ color: t.ink }}>
                  {stock.symbol}
                </span>
                <Spark up={stock.ret >= 0} t={t} width={48} height={18} />
              </div>
              <Mono className="mt-2 block text-[18px] font-medium" style={{ color: t.ink }}>
                {stock.price}
              </Mono>
              <Mono className="text-[12px]" style={{ color: t.up }}>
                {fmtPct(stock.ret)}
              </Mono>
            </div>
          ))}
        </div>

        <div className="mt-4 rounded-xl p-3" style={{ background: t.page }}>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: t.muted }}>
            Also hot overall
          </div>
          <div className="flex flex-wrap gap-2">
            {OVERALL_TOPS.slice(0, 4).map((row) => (
              <span
                key={row.symbol}
                className="inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-[11px] font-medium"
                style={{ background: t.surface, color: t.ink }}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: tileBg(t, row.tintKey) }} />
                {row.symbol}
                <Mono style={{ color: t.up }}>{fmtPct(row.ret)}</Mono>
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
