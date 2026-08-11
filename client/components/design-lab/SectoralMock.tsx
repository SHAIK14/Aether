"use client";

import { useMemo, useState } from "react";
import {
  CHART_POINTS,
  INDUSTRY_GAINERS,
  SECTORS,
  tileBg,
  type FoxTheme,
} from "./foxTheme";
import { LineChart, Mono, Spark, fmtPct } from "./FoxBits";

/**
 * Sectoral = Overview grammar again:
 * pastel sector strip → purple lead / charcoal lag → chart of selected →
 * industries inside sector as pastel tiles + watchlist of leaders.
 */
export function SectoralMock({ t }: { t: FoxTheme }) {
  const [active, setActive] = useState(SECTORS[0].sector);
  const selected = SECTORS.find((s) => s.sector === active) ?? SECTORS[0];
  const lead = SECTORS.reduce((a, b) => (b.dayRet > a.dayRet ? b : a));
  const lag = SECTORS.reduce((a, b) => (b.dayRet < a.dayRet ? b : a));

  const industriesInside = useMemo(
    () => INDUSTRY_GAINERS.filter((i) => i.sector === selected.sector),
    [selected.sector],
  );

  /** Fake industries when sector has none in mock set */
  const fallbackTiles =
    industriesInside.length > 0
      ? industriesInside
      : selected.leaders.map((name, idx) => ({
          industry: name,
          sector: selected.sector,
          hotPct: Math.max(18, selected.hotPct - idx * 8),
          median: selected.dayRet - idx * 0.4,
          dayRet: selected.dayRet - idx * 0.35,
          bgKey: (["mint", "butter", "lime", "pink", "lilac"] as const)[idx % 5],
          top: [] as never[],
          segments: [] as never[],
        }));

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-xl p-3" style={{ background: t.surface, boxShadow: t.softShadow }}>
        <div className="mb-2 flex items-baseline justify-between px-1">
          <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: t.ink }}>
            Sectors today
          </h2>
          <span className="text-[11px]" style={{ color: t.muted }}>
            Tap a sector · fake 1D
          </span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {SECTORS.map((sec) => {
            const on = sec.sector === active;
            const bg = tileBg(t, sec.bgKey);
            const lightInk = !!sec.lightInk && t.mode === "light";
            const ink = lightInk ? "#fff" : t.ink;
            const muted = lightInk ? "rgba(255,255,255,0.75)" : t.muted;
            const up = sec.dayRet >= 0;
            return (
              <button
                key={sec.sector}
                type="button"
                onClick={() => setActive(sec.sector)}
                className="w-[168px] shrink-0 rounded-lg px-3 py-3 text-left transition"
                style={{
                  background: bg,
                  outline: on ? `2px solid ${t.purple}` : "2px solid transparent",
                  outlineOffset: 1,
                }}
              >
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                      style={{
                        background: lightInk ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.08)",
                        color: ink,
                      }}
                    >
                      {sec.sector.slice(0, 1)}
                    </span>
                    <span className="truncate text-[12px] font-semibold" style={{ color: ink }}>
                      {sec.sector}
                    </span>
                  </div>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <div className="text-[11px]" style={{ color: muted }}>
                      Day return
                    </div>
                    <Mono className="text-[17px] font-medium leading-tight" style={{ color: ink }}>
                      {fmtPct(sec.dayRet)}
                    </Mono>
                  </div>
                  <Spark up={up} t={t} />
                </div>
              </button>
            );
          })}
          <div
            className="flex h-[116px] w-10 shrink-0 items-center justify-center self-center rounded-lg text-white"
            style={{ background: t.purple }}
            aria-hidden
          >
            →
          </div>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[260px_1fr_220px]">
        <div className="space-y-3">
          <div className="rounded-xl p-4 text-white" style={{ background: t.purple, boxShadow: t.softShadow }}>
            <div className="text-[11px] uppercase tracking-[0.12em] opacity-80">Leading sector</div>
            <div className="mt-1 text-[14px] font-semibold leading-tight">{lead.sector}</div>
            <Mono className="mt-1 block text-[26px] font-medium leading-none">{fmtPct(lead.dayRet)}</Mono>
          </div>
          <div className="rounded-xl p-4 text-white" style={{ background: t.charcoal }}>
            <div className="text-[11px] uppercase tracking-[0.12em] opacity-70">Lagging</div>
            <div className="mt-1 text-[14px] font-semibold leading-tight">{lag.sector}</div>
            <Mono className="mt-1 block text-[22px] font-medium" style={{ color: t.down }}>
              {fmtPct(lag.dayRet)}
            </Mono>
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold" style={{ color: t.ink }}>
                {selected.sector}
              </div>
              <div className="text-[11px]" style={{ color: t.muted }}>
                {selected.industries} industries · hot {selected.hotPct}%
              </div>
            </div>
            <div className="flex gap-1">
              {["1D", "5D", "1M", "6M", "1Y"].map((label, i) => (
                <span key={label} className="px-1.5 text-[10px] font-medium" style={{ color: i === 0 ? t.purple : t.muted }}>
                  {label}
                </span>
              ))}
            </div>
          </div>
          <div className="h-[150px]">
            <LineChart points={CHART_POINTS} height={150} stroke={t.purple} />
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <p className="mb-3 text-[13px] font-semibold" style={{ color: t.ink }}>
            Snapshot
          </p>
          <dl className="space-y-2.5 text-[12px]">
            {[
              ["Day return", fmtPct(selected.dayRet)],
              ["Hot breadth", `${selected.hotPct}%`],
              ["Industries", String(selected.industries)],
              ["Leaders", selected.leaders.join(", ")],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="shrink-0" style={{ color: t.muted }}>
                  {k}
                </dt>
                <dd className="text-right">
                  <Mono className="font-medium" style={{ color: t.ink }}>
                    {v}
                  </Mono>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_0.85fr]">
        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold" style={{ color: t.ink }}>
              Inside {selected.sector}
            </h2>
            <span className="text-[11px]" style={{ color: t.muted }}>
              Industries
            </span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {fallbackTiles.map((row) => {
              const bg = tileBg(t, row.bgKey);
              return (
                <div key={row.industry} className="w-[160px] shrink-0 rounded-lg px-3 py-3" style={{ background: bg }}>
                  <div className="mb-2 text-[12px] font-semibold" style={{ color: t.ink }}>
                    {row.industry}
                  </div>
                  <div className="flex items-end justify-between">
                    <div>
                      <div className="text-[11px]" style={{ color: t.muted }}>
                        Hot
                      </div>
                      <Mono className="text-[16px] font-medium" style={{ color: t.ink }}>
                        {row.hotPct}%
                      </Mono>
                    </div>
                    <Mono className="text-[12px]" style={{ color: row.dayRet >= 0 ? t.up : t.down }}>
                      {fmtPct(row.dayRet)}
                    </Mono>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold" style={{ color: t.ink }}>
              Sector leaders
            </h2>
            <span className="flex h-7 w-7 items-center justify-center rounded-md text-white text-sm" style={{ background: t.purple }}>
              +
            </span>
          </div>
          <ul className="space-y-3">
            {SECTORS.slice()
              .sort((a, b) => b.dayRet - a.dayRet)
              .map((sec) => (
                <li key={sec.sector} className="flex items-center gap-3">
                  <span
                    className="flex h-9 w-9 items-center justify-center rounded-full text-[12px] font-semibold"
                    style={{ background: tileBg(t, sec.bgKey), color: t.ink }}
                  >
                    {sec.sector.slice(0, 1)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold" style={{ color: t.ink }}>
                      {sec.sector}
                    </div>
                    <div className="text-[11px]" style={{ color: t.muted }}>
                      Hot {sec.hotPct}% · {sec.leaders[0]}
                    </div>
                  </div>
                  <Mono className="text-[13px] font-medium" style={{ color: sec.dayRet >= 0 ? t.up : t.down }}>
                    {fmtPct(sec.dayRet)}
                  </Mono>
                </li>
              ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
