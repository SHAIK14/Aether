"use client";

import {
  ANALYTICS_POINTS,
  CHART_POINTS,
  STOCK_TILES,
  WATCHLIST,
  tileBg,
  type FoxTheme,
} from "./foxTheme";
import { LineChart, Mono, Spark, fmtPct } from "./FoxBits";

export function OverviewMock({ t }: { t: FoxTheme }) {
  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-xl p-3" style={{ background: t.surface, boxShadow: t.softShadow }}>
        <div className="mb-2 flex items-baseline justify-between px-1">
          <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: t.ink }}>
            Session movers
          </h2>
          <span className="text-[11px]" style={{ color: t.muted }}>
            Fake · top names
          </span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {STOCK_TILES.map((tile) => {
            const up = tile.change >= 0;
            const bg = tileBg(t, tile.bgKey);
            const lightInk = !!tile.lightInk && t.mode === "light";
            const ink = lightInk ? "#fff" : t.ink;
            const muted = lightInk ? "rgba(255,255,255,0.75)" : t.muted;
            return (
              <div key={tile.ticker} className="w-[168px] shrink-0 rounded-lg px-3 py-3" style={{ background: bg }}>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold"
                      style={{ background: lightInk ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.08)", color: ink }}
                    >
                      {tile.name.slice(0, 1)}
                    </span>
                    <span className="text-[12px] font-semibold" style={{ color: ink }}>
                      {tile.name}
                    </span>
                  </div>
                  <div className="text-right text-[11px] uppercase leading-tight">
                    <div style={{ color: ink }}>{tile.ticker}</div>
                    <Mono style={{ color: up ? t.up : t.down, fontSize: 11 }}>
                      {up ? "+" : ""}
                      {tile.change.toFixed(2)}
                    </Mono>
                  </div>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <div className="text-[11px]" style={{ color: muted }}>
                      Last
                    </div>
                    <Mono className="text-[17px] font-medium leading-tight" style={{ color: ink }}>
                      {tile.value}
                    </Mono>
                  </div>
                  <Spark up={up} t={t} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[260px_1fr_220px]">
        <div className="space-y-3">
          <div className="rounded-xl p-4 text-white" style={{ background: t.purple, boxShadow: t.softShadow }}>
            <div className="text-[11px] uppercase tracking-[0.12em] opacity-80">Session pulse</div>
            <Mono className="mt-1 block text-[28px] font-medium leading-none">+3.2%</Mono>
            <div className="mt-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: t.up }}>
              Defence lead
            </div>
          </div>
          <div className="rounded-xl p-4 text-white" style={{ background: t.charcoal }}>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] uppercase tracking-[0.12em] opacity-70">Hot breadth</div>
                <Mono className="mt-1 block text-[24px] font-medium">72%</Mono>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg text-sm" style={{ background: t.purple }}>
                →
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {["NIFTY", "BANKN", "CNXIT", "BSE"].map((label, i) => (
                <span
                  key={label}
                  className="rounded-md px-2.5 py-1 text-[11px] font-semibold"
                  style={{ background: i === 0 ? t.purple : t.page, color: i === 0 ? "#fff" : t.muted }}
                >
                  {label}
                </span>
              ))}
            </div>
            <div className="flex gap-1">
              {["1D", "5D", "1M", "6M", "1Y"].map((label, i) => (
                <span key={label} className="px-1.5 text-[10px] font-medium" style={{ color: i === 2 ? t.purple : t.muted }}>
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
              ["Prev close", "24,490"],
              ["Open", "24,556"],
              ["Day range", "24,401 – 24,812"],
              ["Trade date", "08 Aug 2026"],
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

      <div className="grid gap-4 lg:grid-cols-[1.35fr_0.85fr]">
        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold" style={{ color: t.ink }}>
              Industry heat
            </h2>
            <span className="text-[11px]" style={{ color: t.muted }}>
              Fake series
            </span>
          </div>
          <div className="relative h-[200px]">
            <LineChart points={ANALYTICS_POINTS} height={200} stroke={t.purple} />
            <div
              className="absolute left-[40%] top-8 rounded-lg px-3 py-2 text-[11px] text-white shadow-lg"
              style={{ background: t.purple }}
            >
              <div className="opacity-80">Defence · hot breadth</div>
              <Mono className="text-[13px] font-medium">72% · +3.2%</Mono>
            </div>
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: t.surface, boxShadow: t.softShadow }}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold" style={{ color: t.ink }}>
              Watchlist
            </h2>
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-md text-white text-sm"
              style={{ background: t.purple }}
              aria-label="Add"
            >
              +
            </button>
          </div>
          <ul className="space-y-3">
            {WATCHLIST.map((row) => {
              const up = row.change >= 0;
              return (
                <li key={row.ticker} className="flex items-center gap-3">
                  <span
                    className="flex h-9 w-9 items-center justify-center rounded-full text-[12px] font-semibold"
                    style={{ background: tileBg(t, row.tintKey), color: t.ink }}
                  >
                    {row.initial}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold" style={{ color: t.ink }}>
                      {row.name}
                    </div>
                    <div className="text-[11px] uppercase tracking-wide" style={{ color: t.muted }}>
                      {row.ticker}
                    </div>
                  </div>
                  <div className="text-right">
                    <Mono className="block text-[13px] font-medium" style={{ color: t.ink }}>
                      {row.price}
                    </Mono>
                    <Mono className="text-[11px]" style={{ color: up ? t.up : t.down }}>
                      {fmtPct(row.change)}
                    </Mono>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
