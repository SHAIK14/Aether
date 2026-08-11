"use client";

import Link from "next/link";
import {
  ANALYTICS_POINTS,
  CHART_POINTS,
  fox,
  INDUSTRY_HOT,
  STOCK_TILES,
  WATCHLIST,
} from "./foxData.v1";

function Spark({
  up,
  width = 78,
  height = 24,
}: {
  up: boolean;
  width?: number;
  height?: number;
}) {
  const color = up ? fox.up : fox.down;
  const d = up
    ? `M1 ${height - 4} C ${width * 0.2} ${height * 0.7}, ${width * 0.35} ${height * 0.9}, ${width * 0.5} ${height * 0.45} S ${width * 0.8} ${height * 0.2}, ${width - 1} 4`
    : `M1 6 C ${width * 0.25} ${height * 0.15}, ${width * 0.4} ${height * 0.55}, ${width * 0.55} ${height * 0.4} S ${width * 0.8} ${height * 0.85}, ${width - 1} ${height - 3}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden>
      <path d={d} stroke={color} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function LineChart({
  points,
  height = 160,
  stroke = fox.purple,
  fill = true,
}: {
  points: number[];
  height?: number;
  stroke?: string;
  fill?: boolean;
}) {
  const w = 520;
  const pad = 8;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = pad + (1 - (p - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ");
  const area = `${line} L${coords[coords.length - 1][0]} ${height} L${coords[0][0]} ${height} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="h-full w-full" preserveAspectRatio="none">
      {fill && <path d={area} fill={stroke} opacity={0.12} />}
      <path d={line} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const NAV = [
  { label: "Dashboard", active: true },
  { label: "Industries" },
  { label: "Movers" },
  { label: "Explore" },
  { label: "Map" },
  { label: "Analytics" },
  { label: "Browse" },
];

export function FoxAetherDashboard() {
  return (
    <div
      className="min-h-screen px-3 py-4 md:px-6 md:py-8"
      style={{ background: fox.pageOuter, fontFamily: "var(--font-fox), system-ui, sans-serif" }}
    >
      <div className="mx-auto mb-3 flex max-w-[1440px] items-center justify-between gap-3 text-[12px]" style={{ color: fox.muted }}>
        <Link href="/industries" className="hover:underline" style={{ color: fox.purple }}>
          ← Back to live app
        </Link>
        <span>Fake preview · Foxstocks layout language · Aether NSE data</span>
      </div>

      <div
        className="mx-auto grid max-w-[1440px] overflow-hidden rounded-[12px] shadow-[0px_10px_70px_0px_rgba(100,37,254,0.08)] lg:grid-cols-[260px_1fr]"
        style={{ background: fox.page }}
      >
        {/* Sidebar */}
        <aside className="flex flex-col border-b bg-white px-5 py-6 lg:min-h-[1100px] lg:border-b-0 lg:border-r" style={{ borderColor: "#eee" }}>
          <div className="mb-8 flex items-center gap-2">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-lg text-sm font-semibold text-white"
              style={{ background: fox.purple }}
            >
              Æ
            </span>
            <span className="text-lg font-semibold tracking-tight" style={{ color: fox.ink }}>
              Aether
            </span>
          </div>

          <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em]" style={{ color: fox.muted }}>
            Market panel
          </p>
          <nav className="flex flex-col gap-1">
            {NAV.map((item) => (
              <div
                key={item.label}
                className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px]"
                style={{
                  background: item.active ? fox.purple : "transparent",
                  color: item.active ? "#fff" : fox.ink,
                  fontWeight: item.active ? 500 : 400,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: item.active ? "#fff" : fox.muted }}
                />
                {item.label}
              </div>
            ))}
          </nav>

          <div
            className="mt-auto hidden rounded-xl p-4 lg:block"
            style={{ background: fox.thoughts, marginTop: 40 }}
          >
            <div
              className="mb-2 flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-semibold"
              style={{ background: "rgba(0,0,0,0.08)", color: fox.ink }}
            >
              !
            </div>
            <p className="text-[12px] font-medium leading-relaxed" style={{ color: fox.ink }}>
              Thoughts time
            </p>
            <p className="mt-1 text-[11px] leading-relaxed" style={{ color: "#3a3a3a" }}>
              If an industry isn’t liquid enough to trade, don’t trust the heat — wait for the Screener mcap export.
            </p>
          </div>

          <div className="mt-6 hidden text-[13px] lg:block" style={{ color: fox.muted }}>
            Log out
          </div>
        </aside>

        {/* Main */}
        <div className="min-w-0">
          {/* Header */}
          <header className="flex flex-wrap items-center gap-3 bg-white px-5 py-4 md:gap-6 md:px-6">
            <h1 className="text-xl font-semibold md:text-[22px]" style={{ color: fox.ink }}>
              Hello Asif,
            </h1>
            <div
              className="flex min-w-[200px] flex-1 items-center gap-2 rounded-full px-4 py-2.5 text-[13px]"
              style={{ background: fox.page, color: fox.muted }}
            >
              <span aria-hidden>⌕</span>
              Search for stocks and more
            </div>
            <div className="flex items-center gap-3">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-full text-sm"
                style={{ background: fox.page, color: fox.ink }}
              >
                ⌂
              </span>
              <span
                className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold text-white"
                style={{ background: fox.purple }}
              >
                SA
              </span>
            </div>
          </header>

          <div className="space-y-4 p-4 md:p-5">
            {/* Stock tiles */}
            <section className="overflow-hidden rounded-lg bg-white p-3">
              <div className="flex gap-2 overflow-x-auto pb-1">
                {STOCK_TILES.map((t) => {
                  const up = t.change >= 0;
                  const lightInk = t.ink === "#fff";
                  return (
                    <div
                      key={t.ticker}
                      className="w-[168px] shrink-0 rounded-lg px-3 py-3"
                      style={{ background: t.bg }}
                    >
                      <div className="mb-3 flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold"
                            style={{
                              background: lightInk ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.08)",
                              color: lightInk ? "#fff" : fox.ink,
                            }}
                          >
                            {t.name.slice(0, 1)}
                          </span>
                          <span
                            className="text-[12px] font-medium"
                            style={{ color: lightInk ? "#fff" : fox.ink }}
                          >
                            {t.name}
                          </span>
                        </div>
                        <div className="text-right text-[11px] uppercase leading-tight">
                          <div style={{ color: lightInk ? "rgba(255,255,255,0.9)" : fox.ink }}>{t.ticker}</div>
                          <div style={{ color: up ? (lightInk ? "#e8ffb0" : fox.up) : fox.down }}>
                            {up ? "+" : ""}
                            {t.change.toFixed(2)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <div
                            className="text-[11px]"
                            style={{ color: lightInk ? "rgba(255,255,255,0.75)" : fox.muted }}
                          >
                            Current Value
                          </div>
                          <div
                            className="text-[17px] font-medium leading-tight"
                            style={{ color: lightInk ? "#fff" : fox.ink }}
                          >
                            {t.value}
                          </div>
                        </div>
                        <Spark up={up} />
                      </div>
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="flex h-[116px] w-10 shrink-0 items-center justify-center self-center rounded-lg text-white shadow-[0px_4px_8.5px_rgba(0,0,0,0.12)]"
                  style={{ background: fox.purple }}
                  aria-label="More"
                >
                  →
                </button>
              </div>
            </section>

            {/* Mid row */}
            <div className="grid gap-4 xl:grid-cols-[280px_1fr_220px]">
              {/* Balance / Invested / tops */}
              <div className="space-y-3">
                <div>
                  <p className="mb-1.5 text-center text-[13px] font-medium" style={{ color: fox.ink }}>
                    Session pulse
                  </p>
                  <div
                    className="relative overflow-hidden rounded-lg px-5 py-4 text-white"
                    style={{ background: fox.purple }}
                  >
                    <div className="text-[20px] font-medium">+3.2% hot</div>
                    <span className="mt-1 inline-block rounded bg-[#77b900] px-1.5 py-0.5 text-[10px] font-medium">
                      Defence lead
                    </span>
                  </div>
                </div>
                <div>
                  <p className="mb-1.5 text-center text-[13px] font-medium" style={{ color: fox.ink }}>
                    Breadth
                  </p>
                  <div
                    className="flex items-center justify-between rounded-lg px-5 py-4 text-white"
                    style={{ background: fox.charcoal }}
                  >
                    <span className="text-[20px] font-medium">72% hot</span>
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-md text-sm"
                      style={{ background: fox.purple }}
                    >
                      →
                    </span>
                  </div>
                </div>
                <div className="rounded-lg bg-white p-3">
                  <p className="mb-2 text-[12px]" style={{ color: fox.muted }}>
                    Top industry
                  </p>
                  {INDUSTRY_HOT.slice(0, 2).map((row) => (
                    <div key={row.name} className="mb-2 flex items-center justify-between last:mb-0">
                      <div>
                        <div className="text-[12px] font-medium" style={{ color: fox.ink }}>
                          {row.name}
                        </div>
                        <div className="text-[11px]" style={{ color: fox.muted }}>
                          Hot {row.hot}%
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[13px] font-medium" style={{ color: fox.up }}>
                          +{row.ret.toFixed(1)}%
                        </div>
                        <Spark up={row.ret >= 0} width={56} height={18} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Market index chart */}
              <div className="rounded-lg bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1">
                    {["NIFTY", "BANKN", "CNXIT", "BSE"].map((t, i) => (
                      <span
                        key={t}
                        className="rounded-md px-2.5 py-1 text-[11px] font-medium"
                        style={{
                          background: i === 0 ? fox.purple : fox.page,
                          color: i === 0 ? "#fff" : fox.muted,
                        }}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-1">
                    {["1D", "5D", "1M", "6M", "1Y"].map((t, i) => (
                      <span
                        key={t}
                        className="rounded px-1.5 py-0.5 text-[10px]"
                        style={{ color: i === 2 ? fox.purple : fox.muted, fontWeight: i === 2 ? 600 : 400 }}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="h-[150px]">
                  <LineChart points={CHART_POINTS} height={150} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t pt-3 text-[11px]" style={{ borderColor: "#eee" }}>
                  <div>
                    <div style={{ color: fox.muted }}>High</div>
                    <div className="font-medium" style={{ color: fox.ink }}>
                      24,812
                    </div>
                  </div>
                  <div>
                    <div style={{ color: fox.muted }}>Low</div>
                    <div className="font-medium" style={{ color: fox.ink }}>
                      24,401
                    </div>
                  </div>
                  <div>
                    <div style={{ color: fox.muted }}>Open</div>
                    <div className="font-medium" style={{ color: fox.ink }}>
                      24,556
                    </div>
                  </div>
                </div>
              </div>

              {/* Snapshot */}
              <div className="rounded-lg bg-white p-4">
                <p className="mb-3 text-[13px] font-medium" style={{ color: fox.ink }}>
                  Snapshot
                </p>
                <dl className="space-y-2.5 text-[12px]">
                  {[
                    ["Prev close", "24,490"],
                    ["Open", "24,556"],
                    ["Day range", "24,401 – 24,812"],
                    ["52W range", "21,280 – 26,277"],
                    ["Trade date", "08 Aug 2026"],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-2">
                      <dt style={{ color: fox.muted }}>{k}</dt>
                      <dd className="text-right font-medium" style={{ color: fox.ink }}>
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-4">
                  <div className="mb-1 flex justify-between text-[10px]" style={{ color: fox.muted }}>
                    <span>Day L</span>
                    <span>Day H</span>
                  </div>
                  <div className="relative h-1.5 rounded-full" style={{ background: "#ececec" }}>
                    <div
                      className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-white shadow"
                      style={{ left: "68%", background: fox.purple }}
                    />
                  </div>
                  <div className="mt-2 text-center text-[13px] font-medium" style={{ color: fox.ink }}>
                    24,710
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom row */}
            <div className="grid gap-4 lg:grid-cols-[1.4fr_0.8fr]">
              <div className="rounded-lg bg-white p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[14px] font-medium" style={{ color: fox.ink }}>
                    Industry heat (fake)
                  </p>
                  <div className="flex gap-1">
                    {["1D", "1W", "1M", "Max"].map((t, i) => (
                      <span
                        key={t}
                        className="rounded px-2 py-0.5 text-[10px]"
                        style={{
                          background: i === 0 ? `${fox.purple}18` : "transparent",
                          color: i === 0 ? fox.purple : fox.muted,
                          fontWeight: i === 0 ? 600 : 400,
                        }}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="relative h-[200px]">
                  <LineChart points={ANALYTICS_POINTS} height={200} />
                  <div
                    className="absolute left-[42%] top-8 rounded-lg px-3 py-2 text-[11px] text-white shadow-lg"
                    style={{ background: fox.purple }}
                  >
                    <div className="opacity-80">Defence · hot breadth</div>
                    <div className="text-[13px] font-medium">72% · +3.2%</div>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {INDUSTRY_HOT.map((row) => (
                    <span
                      key={row.name}
                      className="rounded-full px-2.5 py-1 text-[11px]"
                      style={{ background: fox.page, color: fox.ink }}
                    >
                      {row.name}{" "}
                      <span style={{ color: fox.up }}>+{row.ret}%</span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-lg bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-[14px] font-medium" style={{ color: fox.ink }}>
                    Watchlist
                  </p>
                  <button
                    type="button"
                    className="flex h-7 w-7 items-center justify-center rounded-md text-white"
                    style={{ background: fox.purple }}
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
                          style={{ background: row.tint, color: fox.ink }}
                        >
                          {row.initial}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium" style={{ color: fox.ink }}>
                            {row.name}
                          </div>
                          <div className="text-[11px] uppercase" style={{ color: fox.muted }}>
                            {row.ticker}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[13px] font-medium" style={{ color: fox.ink }}>
                            {row.price}
                          </div>
                          <div className="text-[11px]" style={{ color: up ? fox.up : fox.down }}>
                            {up ? "+" : ""}
                            {row.change.toFixed(2)}%
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
