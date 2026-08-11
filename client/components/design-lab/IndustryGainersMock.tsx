"use client";

import { useState } from "react";
import {
  ANALYTICS_POINTS,
  INDUSTRY_GAINERS,
  OVERALL_TOPS,
  tileBg,
  type FoxTheme,
} from "./foxTheme";
import { LineChart, Mono, Spark, fmtPct } from "./FoxBits";

/**
 * Same grammar as Overview: pastel strip → purple/charcoal → chart + snapshot →
 * stock tiles for the selected industry + watchlist of overall tops.
 * No ranked "article" stacks, no SaaS tables.
 */
export function IndustryGainersMock({ t }: { t: FoxTheme }) {
  const [active, setActive] = useState(INDUSTRY_GAINERS[0].industry);
  const selected = INDUSTRY_GAINERS.find((i) => i.industry === active) ?? INDUSTRY_GAINERS[0];

  return (
    <div className="space-y-4">
      {/* Industry strip = Overview "Session movers" */}
      <section className="overflow-hidden rounded-xl p-3" style={{ background: t.surface, boxShadow: t.softShadow }}>
        <div className="mb-2 flex items-baseline justify-between px-1">
          <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: t.ink }}>
            Hot industries
          </h2>
          <span className="text-[11px]" style={{ color: t.muted }}>
            Tap a tile · fake 1D
          </span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {INDUSTRY_GAINERS.map((row) => {
            const on = row.industry === active;
            const bg = tileBg(t, row.bgKey);
            const lightInk = !!row.lightInk && t.mode === "light";
            const ink = lightInk ? "#fff" : t.ink;
            const muted = lightInk ? "rgba(255,255,255,0.75)" : t.muted;
            return (
              <button
                key={row.industry}
                type="button"
                onClick={() => setActive(row.industry)}
                className="w-[176px] shrink-0 rounded-lg px-3 py-3 text-left transition"
                style={{
                  background: bg,
                  outline: on ? `2px solid ${t.purple}` : "2px solid transparent",
                  outlineOffset: 1,
                }}
              >
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                      style={{
                        background: lightInk ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.08)",
                        color: ink,
                      }}
                    >
                      {row.industry.slice(0, 1)}
                    </span>
                    <span className="truncate text-[12px] font-semibold" style={{ color: ink }}>
                      {row.industry}
                    </span>
                  </div>
                  <Mono className="text-[11px] shrink-0" style={{ color: t.up }}>
                    {fmtPct(row.dayRet)}
                  </Mono>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <div className="text-[11px]" style={{ color: muted }}>
                      Hot breadth
                    </div>
                    <Mono className="text-[17px] font-medium leading-tight" style={{ color: ink }}>
                      {row.hotPct}%
                    </Mono>
                  </div>
                  <Spark up={row.dayRet >= 0} t={t} />
                </div>
              </button>
            );
          })}
          <div
            className="flex h-[116px] w-10 shrink-0 items-center justify-center self-center rounded-lg text-white"
            style={{ background: t.purple, boxShadow: "0px 4px 8.5px rgba(0,0,0,0.12)" }}
            aria-hidden
          >
            →
          </div>
        </div>
      </section>

      {/* Mid row = Overview pulse / chart / snapshot */}
      <div className="grid gap-4 xl:grid-cols-[260px_1fr_220px]">
        <div className="space-y-3">
          <div className="rounded-xl p-4 text-white" style={{ background: t.purple, boxShadow: t.softShadow }}>
            <div className="text-[11px] uppercase tracking-[0.12em] opacity-80">{selected.industry}</div>
            <Mono className="mt-1 block text-[28px] font-medium leading-none">{selected.hotPct}%</Mono>
            <div className="mt-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: t.up }}>
              hot breadth
            </div>
          </div>
          <div className="rounded-xl p-4 text-white" style={{ background: t.charcoal }}>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] uppercase tracking-[0.12em] opacity-70">Median 1D</div>
                <Mono className="mt-1 block text-[24px] font-medium">{fmtPct(selected.median)}</Mono>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg text-sm" style={{ background: t.purple }}>
                →
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold" style={{ color: t.ink }}>
                {selected.industry} pulse
              </div>
              <div className="text-[11px]" style={{ color: t.muted }}>
                {selected.sector}
              </div>
            </div>
            <div className="flex gap-1">
              {["1D", "1W", "1M"].map((label, i) => (
                <span key={label} className="px-1.5 text-[10px] font-medium" style={{ color: i === 0 ? t.purple : t.muted }}>
                  {label}
                </span>
              ))}
            </div>
          </div>
          <div className="relative h-[150px]">
            <LineChart points={ANALYTICS_POINTS} height={150} stroke={t.purple} />
            <div
              className="absolute left-[38%] top-6 rounded-lg px-3 py-2 text-[11px] text-white shadow-lg"
              style={{ background: t.purple }}
            >
              <div className="opacity-80">Lead · {selected.top[0].symbol}</div>
              <Mono className="text-[13px] font-medium">{fmtPct(selected.top[0].ret)}</Mono>
            </div>
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <p className="mb-3 text-[13px] font-semibold" style={{ color: t.ink }}>
            Screen
          </p>
          <dl className="space-y-2.5 text-[12px]">
            {[
              ["Window", "1D"],
              ["Cutoff", "≥ 2%"],
              ["Qualifiers", "≥ 3"],
              ["Liquidity", "₹10 Cr+"],
              ["Rank", "Hot breadth"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt style={{ color: t.muted }}>{k}</dt>
                <dd>
                  <Mono className="font-medium" style={{ color: t.ink }}>
                    {v}
                  </Mono>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Bottom: driver tiles + overall tops watchlist */}
      <div className="grid gap-4 lg:grid-cols-[1.35fr_0.85fr]">
        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold" style={{ color: t.ink }}>
              Drivers · {selected.industry}
            </h2>
            <span className="text-[11px]" style={{ color: t.muted }}>
              Top 3 in industry
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {selected.top.map((stock, i) => {
              const bg = tileBg(t, stock.tintKey);
              const up = stock.ret >= 0;
              return (
                <div key={stock.symbol} className="rounded-lg px-3 py-3" style={{ background: bg }}>
                  <div className="mb-3 flex items-start justify-between">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold"
                        style={{ background: "rgba(0,0,0,0.08)", color: t.ink }}
                      >
                        {i + 1}
                      </span>
                      <span className="text-[12px] font-semibold" style={{ color: t.ink }}>
                        {stock.symbol}
                      </span>
                    </div>
                    <Mono className="text-[11px]" style={{ color: up ? t.up : t.down }}>
                      {fmtPct(stock.ret)}
                    </Mono>
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="text-[11px]" style={{ color: t.muted }}>
                        Last
                      </div>
                      <Mono className="text-[16px] font-medium" style={{ color: t.ink }}>
                        {stock.price}
                      </Mono>
                    </div>
                    <Spark up={up} t={t} width={56} height={20} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Soft composition chips — Fox pastel language, not heat bars */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {selected.segments.map((s) => (
              <span
                key={s.symbol}
                className="rounded-md px-2.5 py-1 text-[11px] font-medium"
                style={{ background: t.page, color: t.ink }}
              >
                {s.symbol}{" "}
                <Mono style={{ color: s.ret >= 0 ? t.up : t.down }}>{fmtPct(s.ret)}</Mono>
                <span style={{ color: t.muted }}> · {s.w}%</span>
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold" style={{ color: t.ink }}>
              Overall tops
            </h2>
            <span
              className="flex h-7 w-7 items-center justify-center rounded-md text-white text-sm"
              style={{ background: t.purple }}
            >
              +
            </span>
          </div>
          <ul className="space-y-3">
            {OVERALL_TOPS.map((row) => (
              <li key={row.symbol} className="flex items-center gap-3">
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[12px] font-semibold"
                  style={{ background: tileBg(t, row.tintKey), color: t.ink }}
                >
                  {row.symbol.slice(0, 1)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold" style={{ color: t.ink }}>
                    {row.symbol}
                  </div>
                  <div className="text-[11px]" style={{ color: t.muted }}>
                    {row.industry}
                  </div>
                </div>
                <Mono className="text-[13px] font-medium" style={{ color: t.up }}>
                  {fmtPct(row.ret)}
                </Mono>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
