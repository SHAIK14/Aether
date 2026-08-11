"use client";

/**
 * Design v3 — Dense desk
 * Trading screens carry many factors on one page. This mock packs filters, breadth,
 * sectors, industry rank (many columns), drivers, movers, and a chart — one composition.
 * Tokens inherit Contrast v2 (lime accent). Motion: row select + soft expand.
 */

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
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

type DenseRow = {
  name: string;
  sector: string;
  hot: number;
  median: number;
  d1: number;
  d5: number;
  d21: number;
  qualifiers: number;
  members: number;
  tradedCr: number;
  rs: number;
  drivers: { sym: string; price: string; ret: number; volL: number; deliv: number }[];
};

const DENSE: DenseRow[] = RX_INDUSTRIES.map((i, idx) => ({
  name: i.name,
  sector: i.sector,
  hot: i.hot,
  median: i.median,
  d1: i.median * 0.65,
  d5: i.median * 1.1,
  d21: i.median * 0.85,
  qualifiers: Math.max(3, Math.round(i.hot / 12)),
  members: 8 + idx * 3,
  tradedCr: 120 + idx * 85,
  rs: 55 + idx * 7,
  drivers: i.drivers.map((d, j) => ({
    ...d,
    volL: 2.1 + j * 0.4,
    deliv: 42 + j * 8,
  })),
}));

const MOVERS = [
  { sym: "BDL", ret: 6.8, sector: "Defence", traded: 412 },
  { sym: "MCX", ret: 5.2, sector: "Cap Mkts", traded: 288 },
  { sym: "HAL", ret: 5.1, sector: "Defence", traded: 620 },
  { sym: "CDSL", ret: 4.5, sector: "Cap Mkts", traded: 195 },
  { sym: "BEL", ret: 4.2, sector: "Defence", traded: 510 },
  { sym: "COCHINSHIP", ret: 4.0, sector: "Ship", traded: 168 },
  { sym: "DIXON", ret: 3.4, sector: "Elec", traded: 240 },
  { sym: "BSE", ret: 3.8, sector: "Cap Mkts", traded: 220 },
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

function MiniChart({ t }: { t: RxTheme }) {
  const w = 280;
  const h = 72;
  const all = [...SERIES_A, ...SERIES_B];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const path = (pts: number[]) =>
    pts
      .map((p, i) => {
        const x = (i / (pts.length - 1)) * w;
        const y = (1 - (p - min) / span) * (h - 4) + 2;
        return `${i === 0 ? "M" : "L"}${x} ${y}`;
      })
      .join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-full w-full" preserveAspectRatio="none">
      <path d={path(SERIES_B)} fill="none" stroke={t.track} strokeWidth="1.5" />
      <path d={path(SERIES_A)} fill="none" stroke={t.accent} strokeWidth="2" />
    </svg>
  );
}

export function DenseDeskV3() {
  const [mode, setMode] = useState<RxMode>("dark");
  const [row, setRow] = useState(DENSE[0].name);
  const [window_, setWindow] = useState("1D");
  const [rankBy, setRankBy] = useState("Hot %");
  const [cut, setCut] = useState("≥2%");
  const [liq, setLiq] = useState("₹10Cr+");
  const [universe, setUniverse] = useState("All EQ");

  const t = mode === "light" ? rxLight : rxDark;
  const active = DENSE.find((d) => d.name === row) ?? DENSE[0];
  const sorted = useMemo(() => {
    const copy = [...DENSE];
    if (rankBy === "Hot %") copy.sort((a, b) => b.hot - a.hot);
    if (rankBy === "Median") copy.sort((a, b) => b.median - a.median);
    if (rankBy === "Traded") copy.sort((a, b) => b.tradedCr - a.tradedCr);
    return copy;
  }, [rankBy]);

  const cell = "px-2 py-1.5 text-[11px] whitespace-nowrap";
  const th = `${cell} font-medium sticky top-0 z-[1]`;

  return (
    <div
      className="min-h-screen overflow-x-auto"
      style={{
        background: t.page,
        color: t.ink,
        fontFamily: "var(--font-fox), system-ui, sans-serif",
      }}
    >
      {/* Dense top bar — many controls visible at once */}
      <header
        className="sticky top-0 z-30 border-b px-3 py-2"
        style={{ background: t.surface, borderColor: t.border }}
      >
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 pr-2">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-md text-[11px] font-bold"
              style={{ background: t.accent, color: t.accentInk }}
            >
              Æ
            </span>
            <span className="text-[14px] font-semibold">Aether</span>
            <span className="text-[10px] font-semibold" style={{ color: t.muted }}>
              v3 desk
            </span>
          </div>

          {(
            [
              ["Universe", universe, setUniverse, ["All EQ", "Nifty 500", "Nifty 100"]],
              ["Window", window_, setWindow, ["1D", "1W", "1M"]],
              ["Rank", rankBy, setRankBy, ["Hot %", "Median", "Traded"]],
              ["Cutoff", cut, setCut, ["≥1%", "≥2%", "≥3%"]],
              ["Liquidity", liq, setLiq, ["₹5Cr+", "₹10Cr+", "₹25Cr+"]],
            ] as const
          ).map(([label, val, set, opts]) => (
            <label key={label} className="flex items-center gap-1 text-[10px]" style={{ color: t.muted }}>
              {label}
              <select
                value={val}
                onChange={(e) => set(e.target.value)}
                className="rounded-md border px-1.5 py-1 text-[11px] font-medium"
                style={{ background: t.page, color: t.ink, borderColor: t.border }}
              >
                {opts.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
          ))}

          <Mono className="text-[11px]" style={{ color: t.muted }}>
            08 Aug 2026 · EOD
          </Mono>

          <div className="ml-auto flex items-center gap-1">
            {(["light", "dark"] as RxMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className="rounded-md px-2 py-1 text-[10px] font-semibold capitalize"
                style={{
                  background: mode === m ? t.accent : t.page,
                  color: mode === m ? t.accentInk : t.muted,
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] space-y-2 p-2 md:p-3">
        {/* Breadth strip — many session factors */}
        <div
          className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg px-3 py-2 text-[11px]"
          style={{ background: t.surface, border: `1px solid ${t.border}` }}
        >
          {[
            ["Adv", "1,142"],
            ["Dec", "892"],
            ["Unch", "130"],
            ["A/D", "1.28"],
            ["Hot≥2%", "38%"],
            ["Circuits", "14"],
            ["Traded ₹Cr", "48,210"],
            ["Lead sector", "Cap Goods +2.4%"],
            ["Lead ind", "Defence 72% hot"],
          ].map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <span style={{ color: t.muted }}>{k}</span>
              <Mono className="font-semibold">{v}</Mono>
            </div>
          ))}
        </div>

        {/* Main dense grid */}
        <div className="grid gap-2 xl:grid-cols-[160px_1fr_280px]">
          {/* Compact sector map */}
          <div
            className="rounded-lg p-2"
            style={{ background: t.surface, border: `1px solid ${t.border}` }}
          >
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: t.muted }}>
              Sectors
            </div>
            <div className="space-y-1">
              {RX_SECTORS.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left text-[11px]"
                  style={{
                    background:
                      active.sector === s.name ? t.accent : "transparent",
                    color: active.sector === s.name ? t.accentInk : t.ink,
                  }}
                  onClick={() => {
                    const first = DENSE.find((d) => d.sector === s.name);
                    if (first) setRow(first.name);
                  }}
                >
                  <span className="truncate font-medium">{s.name}</span>
                  <Mono>{fmt(s.ret)}</Mono>
                </button>
              ))}
            </div>
          </div>

          {/* Industry table — many columns */}
          <div
            className="overflow-auto rounded-lg"
            style={{ background: t.surface, border: `1px solid ${t.border}`, maxHeight: 420 }}
          >
            <table className="w-full border-collapse text-left">
              <thead>
                <tr style={{ background: t.page, color: t.muted }}>
                  {[
                    "#",
                    "Industry",
                    "Sector",
                    "Hot%",
                    "Med",
                    "1D",
                    "1W",
                    "1M",
                    "Qual",
                    "Mem",
                    "₹Cr",
                    "RS",
                  ].map((h) => (
                    <th key={h} className={th} style={{ background: t.page }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r, i) => {
                  const on = r.name === row;
                  return (
                    <tr
                      key={r.name}
                      onClick={() => setRow(r.name)}
                      className="cursor-pointer border-t"
                      style={{
                        borderColor: t.border,
                        background: on ? (t.mode === "dark" ? "#2a2a18" : "#f4ffb0") : "transparent",
                      }}
                    >
                      <td className={cell}>
                        <Mono style={{ color: t.muted }}>{i + 1}</Mono>
                      </td>
                      <td className={`${cell} font-semibold`}>{r.name}</td>
                      <td className={cell} style={{ color: t.muted }}>
                        {r.sector}
                      </td>
                      <td className={cell}>
                        <Mono className="font-semibold" style={{ color: t.mode === "dark" ? t.accent : "#5a6b00" }}>
                          {r.hot}
                        </Mono>
                      </td>
                      <td className={cell}>
                        <Mono style={{ color: r.median >= 0 ? t.up : t.down }}>{fmt(r.median)}</Mono>
                      </td>
                      <td className={cell}>
                        <Mono style={{ color: r.d1 >= 0 ? t.up : t.down }}>{fmt(r.d1)}</Mono>
                      </td>
                      <td className={cell}>
                        <Mono style={{ color: r.d5 >= 0 ? t.up : t.down }}>{fmt(r.d5)}</Mono>
                      </td>
                      <td className={cell}>
                        <Mono style={{ color: r.d21 >= 0 ? t.up : t.down }}>{fmt(r.d21)}</Mono>
                      </td>
                      <td className={cell}>
                        <Mono>
                          {r.qualifiers}/{r.members}
                        </Mono>
                      </td>
                      <td className={cell}>
                        <Mono>{r.members}</Mono>
                      </td>
                      <td className={cell}>
                        <Mono>{r.tradedCr}</Mono>
                      </td>
                      <td className={cell}>
                        <Mono>{r.rs}</Mono>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Right: chart + focus metrics */}
          <div className="space-y-2">
            <div
              className="rounded-lg p-2"
              style={{ background: t.surface, border: `1px solid ${t.border}` }}
            >
              <div className="mb-1 flex justify-between text-[10px]" style={{ color: t.muted }}>
                <span>{active.name} vs Nifty</span>
                <span>{window_}</span>
              </div>
              <div className="h-[72px]">
                <MiniChart t={t} />
              </div>
            </div>
            <div
              className="grid grid-cols-2 gap-1 rounded-lg p-2 text-[11px]"
              style={{ background: t.charcoal, color: "#fff" }}
            >
              {[
                ["Hot", `${active.hot}%`],
                ["Median", fmt(active.median)],
                ["Qualifiers", `${active.qualifiers}`],
                ["Traded", `₹${active.tradedCr}Cr`],
                ["RS", String(active.rs)],
                ["Members", String(active.members)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-md px-2 py-1.5" style={{ background: "rgba(255,255,255,0.06)" }}>
                  <div className="text-[9px] uppercase opacity-60">{k}</div>
                  <Mono className="text-[13px] font-semibold">{v}</Mono>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Drivers expand + movers — still one page */}
        <div className="grid gap-2 lg:grid-cols-[1.4fr_1fr]">
          <div
            className="overflow-auto rounded-lg"
            style={{ background: t.surface, border: `1px solid ${t.border}` }}
          >
            <div
              className="flex items-center justify-between border-b px-3 py-2 text-[11px]"
              style={{ borderColor: t.border }}
            >
              <span className="font-semibold">
                Drivers · {active.name}
              </span>
              <span style={{ color: t.muted }}>vol× · delivery% · return</span>
            </div>
            <AnimatePresence mode="wait">
              <motion.table
                key={active.name}
                initial={{ opacity: 0.4, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="w-full border-collapse text-left text-[12px]"
              >
                <thead>
                  <tr style={{ color: t.muted }}>
                    {["#", "Symbol", "Last", "1D%", "Vol×", "Deliv%", "Industry"].map((h) => (
                      <th key={h} className="px-3 py-1.5 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {active.drivers.map((d, i) => (
                    <tr key={d.sym} className="border-t" style={{ borderColor: t.border }}>
                      <td className="px-3 py-2">
                        <span
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold"
                          style={{
                            background: i === 0 ? t.accent : t.page,
                            color: i === 0 ? t.accentInk : t.muted,
                          }}
                        >
                          {i + 1}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-semibold">{d.sym}</td>
                      <td className="px-3 py-2">
                        <Mono>{d.price}</Mono>
                      </td>
                      <td className="px-3 py-2">
                        <Mono style={{ color: t.up }}>{fmt(d.ret)}</Mono>
                      </td>
                      <td className="px-3 py-2">
                        <Mono>{d.volL.toFixed(1)}×</Mono>
                      </td>
                      <td className="px-3 py-2">
                        <Mono>{d.deliv}%</Mono>
                      </td>
                      <td className="px-3 py-2" style={{ color: t.muted }}>
                        {active.name}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </motion.table>
            </AnimatePresence>
          </div>

          <div
            className="overflow-auto rounded-lg"
            style={{ background: t.surface, border: `1px solid ${t.border}` }}
          >
            <div
              className="border-b px-3 py-2 text-[11px] font-semibold"
              style={{ borderColor: t.border }}
            >
              Session movers · overall tops
            </div>
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr style={{ color: t.muted }}>
                  {["Sym", "1D%", "Group", "₹Cr"].map((h) => (
                    <th key={h} className="px-3 py-1.5 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MOVERS.map((m) => (
                  <tr key={m.sym} className="border-t" style={{ borderColor: t.border }}>
                    <td className="px-3 py-1.5 font-semibold">{m.sym}</td>
                    <td className="px-3 py-1.5">
                      <Mono style={{ color: t.up }}>{fmt(m.ret)}</Mono>
                    </td>
                    <td className="px-3 py-1.5" style={{ color: t.muted }}>
                      {m.sector}
                    </td>
                    <td className="px-3 py-1.5">
                      <Mono>{m.traded}</Mono>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className="px-1 text-[10px]" style={{ color: t.muted }}>
          v3 thesis: one trading page holds many factors (filters · breadth · sectors · multi-col industry ·
          drivers · movers · chart). Contrast lime accent. Fake data.
        </p>
      </div>
    </div>
  );
}
