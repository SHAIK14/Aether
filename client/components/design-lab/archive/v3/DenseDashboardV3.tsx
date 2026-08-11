"use client";

/**
 * v3 Dashboard — Fox overview *structure* + Contrast tokens + trading density.
 * Last lab piece before main app: home cockpit that still shows many factors.
 */

import { useState } from "react";
import { SERIES_A, SERIES_B, fmt, rxDark, rxLight, type RxMode, type RxTheme } from "./ruvexTheme";

const TILES = [
  { name: "BDL", ticker: "BDL", last: "₹1,428", ret: 6.8, vol: "3.1×" },
  { name: "HAL", ticker: "HAL", last: "₹4,812", ret: 5.1, vol: "2.4×" },
  { name: "CDSL", ticker: "CDSL", last: "₹1,654", ret: 4.5, vol: "1.6×" },
  { name: "BEL", ticker: "BEL", last: "₹312.4", ret: 4.2, vol: "1.8×" },
  { name: "BSE", ticker: "BSE", last: "₹2,540", ret: 3.8, vol: "2.0×" },
  { name: "MCX", ticker: "MCX", last: "₹6,210", ret: -2.1, vol: "0.9×" },
];

const WATCH = [
  { sym: "RELIANCE", name: "Reliance", last: "₹2,948", ret: 1.2, rs: 62 },
  { sym: "TCS", name: "TCS", last: "₹4,120", ret: -0.8, rs: 48 },
  { sym: "HDFCBANK", name: "HDFC Bank", last: "₹1,662", ret: -0.4, rs: 51 },
  { sym: "INFY", name: "Infosys", last: "₹1,812", ret: 0.9, rs: 55 },
  { sym: "MAZDOCK", name: "Mazagon", last: "₹2,890", ret: 3.1, rs: 78 },
  { sym: "DIXON", name: "Dixon", last: "₹12,840", ret: 3.4, rs: 81 },
];

const INDUSTRY_STRIP = [
  { name: "Defence", hot: 72, med: 4.8 },
  { name: "Cap Markets", hot: 64, med: 3.9 },
  { name: "Ship Build", hot: 58, med: 3.1 },
  { name: "Electronics", hot: 51, med: 2.2 },
];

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

function Spark({ up, t }: { up: boolean; t: RxTheme }) {
  const color = up ? t.up : t.down;
  return (
    <svg width={56} height={20} viewBox="0 0 56 20" fill="none" aria-hidden>
      <path
        d={
          up
            ? "M1 16 C12 14, 18 18, 28 8 S44 4, 55 3"
            : "M1 4 C14 5, 20 12, 30 10 S44 16, 55 17"
        }
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function DualChart({ t, h = 160 }: { t: RxTheme; h?: number }) {
  const w = 520;
  const pad = 6;
  const all = [...SERIES_A, ...SERIES_B];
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
      <path d={path(SERIES_B)} fill="none" stroke={t.track} strokeWidth="2" />
      <path d={path(SERIES_A)} fill="none" stroke={t.accent} strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function DenseDashboardV3({
  onOpenDesk,
}: {
  onOpenDesk?: () => void;
}) {
  const [mode, setMode] = useState<RxMode>("dark");
  const [index, setIndex] = useState("NIFTY");
  const t = mode === "light" ? rxLight : rxDark;

  return (
    <div
      className="min-h-screen"
      style={{
        background: t.page,
        color: t.ink,
        fontFamily: "var(--font-fox), system-ui, sans-serif",
      }}
    >
      <header
        className="sticky top-0 z-30 border-b px-3 py-2.5 md:px-4"
        style={{ background: t.surface, borderColor: t.border }}
      >
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-bold"
              style={{ background: t.accent, color: t.accentInk }}
            >
              Æ
            </span>
            <div>
              <div className="text-[15px] font-semibold leading-tight">Aether</div>
              <div className="text-[10px]" style={{ color: t.muted }}>
                v3 dashboard
              </div>
            </div>
          </div>

          <div
            className="flex min-w-[180px] flex-1 items-center gap-2 rounded-full px-3 py-2 text-[12px]"
            style={{ background: t.page, color: t.muted }}
          >
            ⌕ Search symbols, industries…
          </div>

          <nav className="flex gap-1">
            <span
              className="rounded-full px-3 py-1.5 text-[12px] font-semibold"
              style={{ background: t.accent, color: t.accentInk }}
            >
              Dashboard
            </span>
            <button
              type="button"
              onClick={onOpenDesk}
              className="rounded-full px-3 py-1.5 text-[12px] font-semibold"
              style={{ background: t.page, color: t.muted }}
            >
              Desk
            </button>
          </nav>

          <div className="flex rounded-full p-0.5" style={{ background: t.page }}>
            {(["light", "dark"] as RxMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className="rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize"
                style={{
                  background: mode === m ? t.charcoal : "transparent",
                  color: mode === m ? "#fff" : t.muted,
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1400px] space-y-3 p-3 md:p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight md:text-[30px]">Market overview</h1>
            <p className="text-[12px]" style={{ color: t.muted }}>
              08 Aug 2026 EOD · dense cockpit · same grammar as Desk
            </p>
          </div>
          <div
            className="flex flex-wrap gap-x-3 gap-y-1 rounded-xl px-3 py-2 text-[11px]"
            style={{ background: t.surface, border: `1px solid ${t.border}` }}
          >
            {[
              ["Adv", "1142"],
              ["Dec", "892"],
              ["A/D", "1.28"],
              ["Hot≥2%", "38%"],
              ["₹Cr", "48.2k"],
            ].map(([k, v]) => (
              <span key={k}>
                <span style={{ color: t.muted }}>{k} </span>
                <Mono className="font-semibold">{v}</Mono>
              </span>
            ))}
          </div>
        </div>

        {/* Mover tiles — accent slab on leaders, not pastel rainbow */}
        <section
          className="rounded-2xl p-3"
          style={{ background: t.surface, border: `1px solid ${t.border}`, boxShadow: t.softShadow }}
        >
          <div className="mb-2 flex items-baseline justify-between px-1">
            <h2 className="text-[13px] font-semibold">Session notables</h2>
            <span className="text-[10px]" style={{ color: t.muted }}>
              last · % · vol×
            </span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {TILES.map((tile, i) => {
              const up = tile.ret >= 0;
              const lead = i === 0;
              return (
                <div
                  key={tile.ticker}
                  className="w-[148px] shrink-0 rounded-xl px-3 py-2.5"
                  style={{
                    background: lead ? t.accent : t.page,
                    color: lead ? t.accentInk : t.ink,
                    border: `1px solid ${lead ? t.accent : t.border}`,
                  }}
                >
                  <div className="flex justify-between gap-1">
                    <span className="text-[12px] font-semibold">{tile.name}</span>
                    <Mono
                      className="text-[11px] font-semibold"
                      style={{ color: lead ? t.accentInk : up ? t.up : t.down }}
                    >
                      {fmt(tile.ret)}
                    </Mono>
                  </div>
                  <div className="mt-2 flex items-end justify-between">
                    <div>
                      <div className="text-[10px]" style={{ opacity: 0.65 }}>
                        Last
                      </div>
                      <Mono className="text-[15px] font-medium">{tile.last}</Mono>
                    </div>
                    <div className="text-right">
                      <Spark up={up} t={t} />
                      <div className="text-[10px]" style={{ opacity: 0.65 }}>
                        {tile.vol}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Mid: pulse stack + chart + snapshot — Fox layout, denser numbers */}
        <div className="grid gap-3 xl:grid-cols-[240px_1fr_240px]">
          <div className="space-y-2">
            <div className="rounded-2xl p-4" style={{ background: t.accent, color: t.accentInk }}>
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] opacity-70">Lead industry</div>
              <div className="mt-1 text-[15px] font-semibold">Defence</div>
              <Mono className="mt-1 block text-[28px] font-medium leading-none">72% hot</Mono>
              <div className="mt-2 text-[11px] opacity-80">Median {fmt(4.8)} · 11/18 qual</div>
            </div>
            <div className="rounded-2xl p-4 text-white" style={{ background: t.charcoal }}>
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] opacity-60">Nifty 1D</div>
              <Mono className="mt-1 block text-[24px] font-medium">{fmt(0.6)}</Mono>
              <div className="mt-2 flex justify-between text-[11px] opacity-70">
                <span>24,710</span>
                <span>A/D 1.28</span>
              </div>
            </div>
            <div
              className="rounded-2xl p-3"
              style={{ background: t.surface, border: `1px solid ${t.border}` }}
            >
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider" style={{ color: t.muted }}>
                Hot industries
              </div>
              {INDUSTRY_STRIP.map((row, i) => (
                <div
                  key={row.name}
                  className="flex items-center justify-between rounded-lg px-2 py-1.5 text-[12px]"
                  style={{ background: i === 0 ? t.page : "transparent" }}
                >
                  <span className="font-medium">{row.name}</span>
                  <Mono style={{ color: t.up }}>{row.hot}%</Mono>
                </div>
              ))}
            </div>
          </div>

          <div
            className="rounded-2xl p-4"
            style={{ background: t.surface, border: `1px solid ${t.border}`, boxShadow: t.softShadow }}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {["NIFTY", "BANKN", "CNXIT", "BSE"].map((label) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setIndex(label)}
                    className="rounded-md px-2.5 py-1 text-[11px] font-semibold"
                    style={{
                      background: index === label ? t.accent : t.page,
                      color: index === label ? t.accentInk : t.muted,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex gap-1 text-[10px]" style={{ color: t.muted }}>
                {["1D", "5D", "1M", "6M", "1Y"].map((x, i) => (
                  <span key={x} style={{ color: i === 0 ? t.ink : undefined, fontWeight: i === 0 ? 600 : 400 }}>
                    {x}
                  </span>
                ))}
              </div>
            </div>
            <div className="h-[180px]">
              <DualChart t={t} h={180} />
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2 border-t pt-3 text-[11px]" style={{ borderColor: t.border }}>
              {[
                ["Open", "24,556"],
                ["High", "24,812"],
                ["Low", "24,401"],
                ["Prev", "24,490"],
              ].map(([k, v]) => (
                <div key={k}>
                  <div style={{ color: t.muted }}>{k}</div>
                  <Mono className="font-semibold">{v}</Mono>
                </div>
              ))}
            </div>
          </div>

          <div
            className="rounded-2xl p-4"
            style={{ background: t.surface, border: `1px solid ${t.border}` }}
          >
            <p className="mb-3 text-[13px] font-semibold">Snapshot</p>
            <dl className="space-y-2.5 text-[12px]">
              {[
                ["Trade date", "08 Aug 2026"],
                ["Universe", "All EQ ~2.3k"],
                ["Lead sector", "Cap Goods"],
                ["Lag sector", "IT"],
                ["Circuits", "14"],
                ["Filters", "Hot · ₹10Cr+"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2">
                  <dt style={{ color: t.muted }}>{k}</dt>
                  <dd>
                    <Mono className="font-medium">{v}</Mono>
                  </dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              onClick={onOpenDesk}
              className="mt-4 w-full rounded-full py-2.5 text-[12px] font-semibold"
              style={{ background: t.accent, color: t.accentInk }}
            >
              Open dense desk →
            </button>
          </div>
        </div>

        {/* Bottom: industry heat strip factors + watchlist with RS */}
        <div className="grid gap-3 lg:grid-cols-[1.25fr_1fr]">
          <div
            className="rounded-2xl p-4"
            style={{ background: t.surface, border: `1px solid ${t.border}` }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[13px] font-semibold">Industry heat (fake)</h2>
              <span className="text-[10px]" style={{ color: t.muted }}>
                hot% · median
              </span>
            </div>
            <div className="h-[140px]">
              <DualChart t={t} h={140} />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {INDUSTRY_STRIP.map((row) => (
                <span
                  key={row.name}
                  className="rounded-full px-2.5 py-1 text-[11px] font-medium"
                  style={{ background: t.page, color: t.ink }}
                >
                  {row.name}{" "}
                  <Mono style={{ color: t.up }}>{row.hot}%</Mono>
                  <span style={{ color: t.muted }}> · {fmt(row.med)}</span>
                </span>
              ))}
            </div>
          </div>

          <div
            className="rounded-2xl p-4"
            style={{ background: t.surface, border: `1px solid ${t.border}` }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[13px] font-semibold">Watchlist</h2>
              <span
                className="flex h-7 w-7 items-center justify-center rounded-md text-sm font-bold"
                style={{ background: t.accent, color: t.accentInk }}
              >
                +
              </span>
            </div>
            <ul className="space-y-1">
              {WATCH.map((row, i) => (
                <li
                  key={row.sym}
                  className="flex items-center gap-2 rounded-lg px-2 py-2"
                  style={{ background: i === 0 ? t.page : "transparent" }}
                >
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-semibold"
                    style={{
                      background: i === 0 ? t.accent : t.page,
                      color: i === 0 ? t.accentInk : t.ink,
                    }}
                  >
                    {row.sym.slice(0, 1)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold">{row.sym}</div>
                    <div className="text-[10px]" style={{ color: t.muted }}>
                      RS {row.rs}
                    </div>
                  </div>
                  <div className="text-right">
                    <Mono className="block text-[12px] font-medium">{row.last}</Mono>
                    <Mono className="text-[11px]" style={{ color: row.ret >= 0 ? t.up : t.down }}>
                      {fmt(row.ret)}
                    </Mono>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
