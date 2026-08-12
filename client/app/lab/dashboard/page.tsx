"use client";

/**
 * THEME LAB — mock dashboard, no API.
 * Shows PROPOSED light-mode rules only (no lime-on-white demos).
 * Delete with client/app/lab/ when done.
 */

import { useState, type CSSProperties, type ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { QUADRANT_LABEL } from "@/lib/rotation";
import { changeClass } from "@/lib/format";
import { useTheme } from "@/lib/theme";

const MOCK_INDICES = [
  { name: "Nifty 50", pct: 0.42, px: "24,842" },
  { name: "Nifty 500", pct: 0.18, px: "22,105" },
  { name: "Bank", pct: -0.31, px: "52,180" },
  { name: "IT", pct: 1.12, px: "38,420" },
  { name: "Midcap", pct: 0.05, px: "12,890" },
  { name: "Smallcap", pct: -0.22, px: "9,440" },
];

const MOCK_NOTABLES = [
  { symbol: "INDSWFTLAB", pct: 19.99, lead: true },
  { symbol: "CHENNPETRO", pct: 14.99 },
  { symbol: "ROLEXRINGS", pct: 14.18 },
  { symbol: "LUMAXTECH", pct: 19.45 },
  { symbol: "HFCL", pct: 8.2 },
  { symbol: "ATHERENERG", pct: -6.1 },
];

const MOCK_INDUSTRIES = [
  { name: "Defence", hot: 72, med: 2.4 },
  { name: "Railways", hot: 58, med: 1.8 },
  { name: "IT Services", hot: 41, med: 0.9 },
  { name: "Pharma", hot: 28, med: -0.2 },
];

const MOCK_SECTORS = [
  { name: "Healthcare", score: 23 },
  { name: "Auto", score: 21 },
  { name: "Financials", score: 18 },
  { name: "Energy", score: 15 },
];

const MOCK_TABLE = [
  { sym: "TCS", rs: 88, yoy: 12.4, tag: "excellent" },
  { sym: "INFY", rs: 81, yoy: 8.1, tag: "good" },
  { sym: "HDFCBANK", rs: 76, yoy: -2.1, tag: "weak" },
  { sym: "RELIANCE", rs: 72, yoy: 5.5, tag: "ok" },
];

const MOCK_ROTATION = [
  { sector: "Financials", quad: "leading", ratio: 102.4, mom: 1.2 },
  { sector: "IT", quad: "improving", ratio: 98.1, mom: 0.8 },
  { sector: "Metals", quad: "weakening", ratio: 101.2, mom: -0.4 },
  { sector: "Realty", quad: "lagging", ratio: 96.5, mom: -1.1 },
];

function LabBanner() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-surface px-4 py-3">
      <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        Theme lab · proposed rules only
      </div>
      <p className="mt-1 text-[13px] text-primary">
        <strong>Light on white:</strong> ink borders, ink bars, charcoal CTAs.{" "}
        <strong>Lime only on charcoal</strong> (rails, logo, metric chips). Toggle theme in header.
      </p>
      <p className="mt-1 font-data text-[11px] text-muted">
        Route: <span className="text-primary">/lab/dashboard</span>
      </p>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-3 py-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</h2>
        {hint && <p className="text-[10px] text-secondary">{hint}</p>}
      </div>
      <div className="p-3">{children}</div>
    </section>
  );
}

/** Surface pills: light gets ink ring, dark keeps lime slab */
function surfacePill(on: boolean, dark: boolean): CSSProperties {
  if (!on) return { background: "transparent", color: "var(--text-secondary)" };
  return dark ? { background: "var(--accent)", color: "var(--accent-ink)" } : {};
}

/** Pills on charcoal chrome — lime when on */
function chromePill(on: boolean): CSSProperties {
  return {
    background: on ? "var(--accent)" : "transparent",
    color: on ? "var(--accent-ink)" : "rgba(255,255,255,0.72)",
  };
}

export default function ThemeLabDashboardPage() {
  const { mode } = useTheme();
  const dark = mode === "dark";
  const [selIndustry, setSelIndustry] = useState("Defence");
  const [tableRow, setTableRow] = useState("HDFCBANK");
  const [window, setWindow] = useState(60);
  const [qFilter, setQFilter] = useState("all");
  const [sectorSel, setSectorSel] = useState("Auto");

  return (
    <AppShell dense>
      <div className="flex flex-col gap-3">
        <LabBanner />

        <Section
          title="List selection (proposed)"
          hint="Ink border + wash when selected · ink bars always on white"
        >
          <SelectionColumn
            items={MOCK_INDUSTRIES}
            selected={selIndustry}
            onSelect={setSelIndustry}
          />
        </Section>

        {/* Charcoal chrome zone — lime OK here */}
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2.5"
          style={{ background: "var(--charcoal)", color: "#fff" }}
        >
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">
            Command rail · charcoal only
          </span>
          <div className="flex overflow-hidden rounded-md border border-white/15">
            {["1D", "1W", "1M"].map((w) => (
              <button
                key={w}
                type="button"
                className="px-2.5 py-1.5 text-[12px] font-semibold"
                style={chromePill(w === "1D")}
              >
                {w}
              </button>
            ))}
          </div>
          <span className="font-data text-[11px] text-accent">Near% · RS · MA</span>
          <button type="button" className="is-chrome-active rounded-md px-2.5 py-1.5 text-[12px] font-semibold">
            Pull filings
          </button>
          <span className="ml-auto font-data text-[11px] text-white/45">819 filed · 719 upcoming</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            ["Adv", "1,842"],
            ["Dec", "1,203"],
            ["A/D", "1.53"],
            ["NH", "48"],
            ["NL", "12"],
            ["McC", "+4.2"],
          ].map(([k, v]) => (
            <div
              key={k}
              className="flex items-baseline gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1"
            >
              <span className="text-[10px] font-medium uppercase text-muted">{k}</span>
              <span className="font-data text-[12px] font-semibold text-primary">{v}</span>
            </div>
          ))}
          <button type="button" className="is-cta-charcoal rounded-md px-2.5 py-1 text-[11px] font-semibold">
            Open Pulse →
          </button>
        </div>

        <Section title="Indices tape">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border sm:grid-cols-3 lg:grid-cols-6">
            {MOCK_INDICES.map((r) => (
              <div key={r.name} className="bg-surface px-3 py-2">
                <div className="truncate text-[10px] font-semibold text-muted">{r.name}</div>
                <div className={`font-data text-sm font-semibold ${changeClass(r.pct)}`}>
                  {r.pct >= 0 ? "+" : ""}
                  {r.pct.toFixed(2)}%
                </div>
                <div className="font-data text-[10px] text-muted">{r.px}</div>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Session notables · lead on charcoal">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border sm:grid-cols-3 lg:grid-cols-6">
            {MOCK_NOTABLES.map((m) => (
              <div
                key={m.symbol}
                className="p-2.5"
                style={
                  m.lead
                    ? { background: "var(--charcoal)", color: "#fff" }
                    : { background: "var(--bg-surface)" }
                }
              >
                <div className="flex justify-between gap-1">
                  <StockLink symbol={m.symbol} className="font-data text-[13px] font-bold" />
                  <span
                    className={`font-data text-[12px] font-semibold ${
                      m.lead ? "text-accent" : m.pct >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {m.pct >= 0 ? "+" : ""}
                    {m.pct.toFixed(1)}%
                  </span>
                </div>
                <div className={`mt-1 font-data text-[10px] ${m.lead ? "text-white/55" : "text-muted"}`}>
                  Deliv 18% · Vol 2.1×
                </div>
              </div>
            ))}
          </div>
        </Section>

        <div className="grid gap-3 lg:grid-cols-2">
          <Section title="Industry Pulse · lead block">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase text-muted">Lead industry</p>
                <h3 className="text-lg font-semibold">Defence</h3>
                <p className="text-[11px] text-muted">Capital Goods</p>
              </div>
              <div
                className="rounded-lg px-3 py-2 text-right"
                style={{ background: "var(--charcoal)", color: "#fff" }}
              >
                <div className="font-data text-xl font-semibold text-accent">72%</div>
                <div className="text-[10px] text-white/60">hot breadth</div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {[
                ["Median", "+2.4%"],
                ["Hot", "18/24"],
                ["RS med", "71"],
                ["TV", "₹840Cr"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-md border border-border bg-page px-2 py-1.5">
                  <div className="text-[9px] uppercase text-muted">{k}</div>
                  <div className="font-data text-[12px] font-semibold">{v}</div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Sector · Near% ladder">
            <div className="space-y-1.5">
              {MOCK_SECTORS.map((s) => {
                const on = sectorSel === s.name;
                return (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => setSectorSel(s.name)}
                    className={`w-full rounded-md px-2 py-1.5 text-left ${on ? "is-selected-slab" : ""}`}
                    style={on ? undefined : { background: "var(--bg-page)" }}
                  >
                    <div className="mb-1 flex justify-between text-[12px] font-semibold">
                      <span>{s.name}</span>
                      <span className="font-data">{s.score}%</span>
                    </div>
                    <div className="flex h-2 gap-px">
                      {Array.from({ length: 20 }, (_, j) => (
                        <span
                          key={j}
                          className="min-w-0 flex-1 rounded-[1px]"
                          style={{
                            background:
                              j < Math.round((s.score / 100) * 20)
                                ? "var(--text-primary)"
                                : "var(--track)",
                          }}
                        />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </Section>
        </div>

        <Section title="Earnings · print mix + filters">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-data text-[20px] font-semibold">58%</span>
            <span className="text-[10px] text-muted">expanders</span>
            <div className="h-4 w-px bg-border" />
            <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-track">
              <div className="h-full w-[58%] rounded-full bg-primary opacity-60" />
            </div>
            <div className="flex flex-wrap gap-1">
              {["all", "excellent 12", "weak 8", "upcoming 24"].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setQFilter(f)}
                  className={`rounded-md border border-border px-2 py-0.5 font-data text-[10px] font-semibold capitalize ${
                    qFilter === f && !dark ? "is-selected-slab" : ""
                  }`}
                  style={surfacePill(qFilter === f, dark)}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {["TCS", "INFY", "WIPRO", "HCLTECH"].map((sym) => (
              <span
                key={sym}
                className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 font-mono text-[11px]"
              >
                <StockLink symbol={sym} className="font-mono text-[11px] font-semibold" />
                <span className="capitalize text-muted">excellent</span>
              </span>
            ))}
          </div>
        </Section>

        <Section title="Earnings · calendar day cells">
          <div className="grid max-w-md grid-cols-3 gap-2">
            <CalendarCellMock day={11} count={0} />
            <CalendarCellMock day={12} count={42} selected symbols={["TCS", "INFY"]} />
            <CalendarCellMock day={13} count={8} symbols={["WIPRO"]} />
          </div>
        </Section>

        <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
          <Section title="Rotation · map snippet">
            <div className="flex items-center gap-2 pb-2">
              {[30, 60, 120].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setWindow(n)}
                  className={`rounded-md border border-border px-2 py-0.5 font-data text-[10px] font-semibold ${
                    window === n && !dark ? "is-selected-slab" : ""
                  }`}
                  style={surfacePill(window === n, dark)}
                >
                  {n}d
                </button>
              ))}
            </div>
            <svg viewBox="0 0 320 200" className="w-full rounded-lg border border-border bg-page">
              <line x1="160" y1="20" x2="160" y2="180" stroke="var(--border-strong)" strokeWidth={1.5} />
              <line x1="20" y1="100" x2="300" y2="100" stroke="var(--border-strong)" strokeWidth={1.5} />
              <text x="300" y="30" textAnchor="end" fontSize={9} fill="var(--text-muted)">
                LEADING
              </text>
              <circle cx="240" cy="60" r="8" fill="var(--text-primary)" />
              <circle cx="200" cy="140" r="6" fill="var(--text-primary)" opacity={0.35} />
              <circle cx="80" cy="120" r="5" fill="var(--text-primary)" opacity={0.35} />
              <path
                d="M 200 140 L 230 90 L 240 60"
                fill="none"
                stroke="var(--series-focus)"
                strokeWidth={1.5}
                opacity={0.7}
              />
            </svg>
          </Section>

          <Section title="FII / DII · deals">
            <div
              className="rounded-lg px-3 py-2"
              style={{ background: "var(--charcoal)", color: "#fff" }}
            >
              <div className="text-[10px] uppercase text-white/45">FII net</div>
              <div className="font-data text-lg font-semibold text-down">−₹2,840 Cr</div>
            </div>
            <div className="mt-2 space-y-1 text-[12px]">
              <div className="flex justify-between">
                <span className="text-muted">DII</span>
                <span className="font-data text-up">+₹1,920 Cr</span>
              </div>
              <div className="flex justify-between border-t border-border pt-1">
                <span className="text-muted">Bulk HDFCBANK</span>
                <span className="font-data">₹420 Cr</span>
              </div>
            </div>
          </Section>
        </div>

        <Section title="Chart strokes" hint="Series tokens on light — never accent lime">
          <svg viewBox="0 0 400 80" className="w-full">
            <path
              d="M 10 50 L 80 35 L 150 42 L 220 28 L 290 38 L 380 20"
              fill="none"
              stroke="var(--series-focus)"
              strokeWidth={2}
            />
            <path
              d="M 10 55 L 80 48 L 150 52 L 220 45 L 290 50 L 380 42"
              fill="none"
              stroke="var(--series-bench)"
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
            <text x="10" y="72" fontSize={10} fill="var(--text-muted)">
              focus blue · bench gray · RS green via --series-rs
            </text>
          </svg>
        </Section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-3 py-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              Desk table · row selection (globals.css)
            </h2>
          </div>
          <div className="overflow-auto">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th className="num">RS</th>
                  <th className="num">Sales YoY</th>
                  <th>Tag</th>
                  <th>Sector</th>
                </tr>
              </thead>
              <tbody>
                {MOCK_TABLE.map((r) => {
                  const on = tableRow === r.sym;
                  return (
                    <tr
                      key={r.sym}
                      className={on ? "selected" : ""}
                      onClick={() => setTableRow(r.sym)}
                    >
                      <td>
                        <StockLink symbol={r.sym} />
                      </td>
                      <td className="num font-data font-semibold">{r.rs}</td>
                      <td className={`num font-data ${changeClass(r.yoy)}`}>
                        {r.yoy >= 0 ? "+" : ""}
                        {r.yoy}%
                      </td>
                      <td className="font-data text-[11px] capitalize text-secondary">{r.tag}</td>
                      <td className="text-muted">IT</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-3 py-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              Rotation sectors
            </h2>
          </div>
          <table className="desk-table">
            <thead>
              <tr>
                <th>Sector</th>
                <th>Quad</th>
                <th className="num">Ratio</th>
                <th className="num">Mom</th>
              </tr>
            </thead>
            <tbody>
              {MOCK_ROTATION.map((r) => (
                <tr key={r.sector} style={{ cursor: "default" }}>
                  <td className="font-medium">{r.sector}</td>
                  <td className="font-data text-[10px] uppercase text-secondary">
                    {QUADRANT_LABEL[r.quad]}
                  </td>
                  <td className="num font-data">{r.ratio.toFixed(1)}</td>
                  <td className={`num font-data ${changeClass(r.mom)}`}>
                    {r.mom >= 0 ? "+" : ""}
                    {r.mom.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <Section title="Scan · filter bank on charcoal">
          <div
            className="flex flex-wrap gap-1.5 rounded-lg p-2"
            style={{ background: "var(--charcoal)" }}
          >
            {["Near 52W", "RS ≥ 80", "Deliv ≥ 15%", "F&O", "Pledge ≤ 5%"].map((c, i) => (
              <button
                key={c}
                type="button"
                className="rounded-md px-2 py-1 font-data text-[11px] font-semibold"
                style={chromePill(i === 0)}
              >
                {c}
              </button>
            ))}
          </div>
        </Section>
      </div>
    </AppShell>
  );
}

function SelectionColumn({
  items,
  selected,
  onSelect,
}: {
  items: { name: string; hot: number; med: number }[];
  selected: string;
  onSelect: (s: string) => void;
}) {
  const { mode } = useTheme();
  const dark = mode === "dark";

  return (
    <div className="space-y-1">
      {items.map((row) => {
        const on = selected === row.name;
        return (
          <button
            key={row.name}
            type="button"
            onClick={() => onSelect(row.name)}
            className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left ${
              on && !dark ? "is-selected-slab" : ""
            }`}
            style={on && dark ? { background: "var(--accent)", color: "var(--accent-ink)" } : undefined}
          >
            <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{row.name}</span>
            <span className="font-data text-[11px]">
              {row.med >= 0 ? "+" : ""}
              {row.med}%
            </span>
            <div className="h-1.5 w-12 overflow-hidden rounded-full bg-track">
              <div
                className="h-full rounded-full"
                style={{ width: `${row.hot}%`, background: dark && on ? "var(--accent-ink)" : "var(--text-primary)" }}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function CalendarCellMock({
  day,
  count,
  selected,
  symbols = [],
}: {
  day: number;
  count: number;
  selected?: boolean;
  symbols?: string[];
}) {
  const { mode } = useTheme();
  const dark = mode === "dark";

  return (
    <button
      type="button"
      className={`flex min-h-[72px] flex-col rounded-md border p-2 text-left ${
        selected && !dark ? "is-selected-slab" : ""
      }`}
      style={
        selected
          ? dark
            ? { background: "var(--charcoal)", color: "#fff", boxShadow: "inset 0 0 0 1px var(--accent)" }
            : undefined
          : { borderColor: "var(--border)", background: "var(--bg-surface)" }
      }
    >
      <div className="flex justify-between font-data text-[11px]">
        <span>{day}</span>
        {count > 0 && <span className="font-semibold">{count}</span>}
      </div>
      {symbols.map((s) => (
        <span key={s} className="mt-0.5 truncate font-data text-[9px] text-secondary">
          {s}
        </span>
      ))}
    </button>
  );
}
