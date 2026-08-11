"use client";

import { useState, type ReactNode } from "react";
import {
  encodeBand,
  encodeGrowth,
  encodeRet,
  encodeStreak,
  JOBS,
  stampWidget,
  uid,
  widgetKey,
  widgetsForJob,
  type ScanClause,
  type Widget,
} from "@/lib/scanAtoms";
import { useScanTaxonomy } from "@/lib/scanTaxonomy";

const sel = "rounded-md border border-white/15 bg-black/40 px-2 py-1.5 font-data text-[14px] text-white";
const inp = "w-16 rounded-md border border-white/15 bg-black/40 px-2 py-1.5 font-data text-[14px] text-white";

export function FilterBank({
  live,
  onAdd,
  onOpenPalette,
  children,
}: {
  live: Set<string>;
  onAdd: (c: ScanClause) => void;
  onOpenPalette: () => void;
  children: ReactNode;
}) {
  const [job, setJob] = useState<(typeof JOBS)[number]["id"]>("tre");
  const { primary, more: extra } = widgetsForJob(job);
  const active = JOBS.find((j) => j.id === job)!;
  const rows = [...primary, ...extra];

  return (
    <section className="shrink-0 overflow-hidden rounded-lg" style={{ background: "var(--charcoal)", color: "#f5f5f2" }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/10 px-3 py-2.5">
        <div className="flex items-center gap-1">
          {JOBS.map((j) => {
            const on = j.id === job;
            return (
              <button
                key={j.id}
                type="button"
                onClick={() => setJob(j.id)}
                title={`${j.name} — ${j.hint}`}
                className="rounded-md px-3 py-1.5 text-center"
                style={
                  on
                    ? { background: "var(--accent)", color: "var(--accent-ink)" }
                    : { color: "rgba(255,255,255,0.45)" }
                }
              >
                <span className="font-data text-[13px] font-semibold">{j.letter}</span>
                <span className="ml-1.5 text-[13px] font-semibold">{j.name}</span>
              </button>
            );
          })}
        </div>
        <span className="text-[13px] text-white/40">{active.hint}</span>
        <button
          type="button"
          onClick={onOpenPalette}
          className="ml-auto rounded-md px-3 py-1.5 font-data text-[13px] font-semibold"
          style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
        >
          + Filter <span className="opacity-50">⌘K</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 px-3 py-3">
        {rows.map((w) => (
          <WidgetRow key={widgetKey(w)} w={w} live={live} onAdd={onAdd} />
        ))}
      </div>

      <div className="border-t border-white/10 px-3 py-2.5">{children}</div>
    </section>
  );
}

function WidgetRow({ w, live, onAdd }: { w: Widget; live: Set<string>; onAdd: (c: ScanClause) => void }) {
  if (w.kind === "ret") return <RetRow onAdd={onAdd} />;
  if (w.kind === "growth") return <GrowthRow onAdd={onAdd} />;
  if (w.kind === "streak") return <StreakRow onAdd={onAdd} />;
  if (w.kind === "band") return <BandRow w={w} onAdd={onAdd} />;
  if (w.kind === "min") return <MinRow w={w} onAdd={onAdd} />;
  if (w.kind === "text") return <TextRow w={w} onAdd={onAdd} />;
  if (w.kind === "pick") return <PickRow w={w} onAdd={onAdd} />;
  const on = live.has(w.clause);
  return (
    <button
      type="button"
      onClick={() => onAdd(stampWidget(w))}
      className="rounded-md px-3 py-2 text-[14px] font-medium"
      style={on ? { background: "var(--accent)", color: "var(--accent-ink)" } : { background: "rgba(255,255,255,0.06)" }}
      title={w.hint}
    >
      {w.label}
    </button>
  );
}

function Add({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 px-1 font-data text-[16px] font-semibold leading-none text-accent">
      +
    </button>
  );
}

function Cell({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-1.5 rounded-md bg-white/5 px-2.5 py-2">{children}</div>;
}

function RetRow({ onAdd }: { onAdd: (c: ScanClause) => void }) {
  const [tf, setTf] = useState("1w");
  const [op, setOp] = useState("ge");
  const [a, setA] = useState("5");
  const [b, setB] = useState("20");
  return (
    <Cell>
      <span className="text-[13px] font-medium text-white/55">Return</span>
      <select value={tf} onChange={(e) => setTf(e.target.value)} className={sel}>
        {["1d", "1w", "1m", "3m", "6m", "1y"].map((t) => (
          <option key={t} value={t}>
            {t.toUpperCase()}
          </option>
        ))}
      </select>
      <select value={op} onChange={(e) => setOp(e.target.value)} className={sel}>
        <option value="ge">≥</option>
        <option value="le">≤</option>
        <option value="between">↔</option>
      </select>
      <input value={a} onChange={(e) => setA(e.target.value)} className={inp} />
      {op === "between" && <input value={b} onChange={(e) => setB(e.target.value)} className={inp} />}
      <span className="text-[13px] text-white/40">%</span>
      <Add onClick={() => onAdd({ id: "ret", value: encodeRet(tf, op, a, b), uid: uid() })} />
    </Cell>
  );
}

function GrowthRow({ onAdd }: { onAdd: (c: ScanClause) => void }) {
  const [m, setM] = useState("sales");
  const [p, setP] = useState("yoy");
  const [op, setOp] = useState("ge");
  const [a, setA] = useState("15");
  return (
    <Cell>
      <span className="text-[13px] font-medium text-white/55">Growth</span>
      <select value={m} onChange={(e) => setM(e.target.value)} className={sel}>
        <option value="sales">Sales</option>
        <option value="pat">PAT</option>
        <option value="eps">EPS</option>
        <option value="opm">OPM</option>
      </select>
      <select value={p} onChange={(e) => setP(e.target.value)} className={sel}>
        <option value="yoy">YoY</option>
        <option value="qoq">QoQ</option>
      </select>
      <select value={op} onChange={(e) => setOp(e.target.value)} className={sel}>
        <option value="ge">≥</option>
        <option value="le">≤</option>
      </select>
      <input value={a} onChange={(e) => setA(e.target.value)} className={inp} />
      <span className="text-[13px] text-white/40">%</span>
      <Add onClick={() => onAdd({ id: "growth", value: encodeGrowth(m, p, op, a), uid: uid() })} />
    </Cell>
  );
}

function StreakRow({ onAdd }: { onAdd: (c: ScanClause) => void }) {
  const [m, setM] = useState("sales");
  const [n, setN] = useState("3");
  return (
    <Cell>
      <span className="text-[13px] font-medium text-white/55">Streak</span>
      <select value={m} onChange={(e) => setM(e.target.value)} className={sel}>
        <option value="sales">Sales ↑</option>
        <option value="pat">PAT ↑</option>
        <option value="eps">EPS ↑</option>
        <option value="opm">OPM ↑</option>
        <option value="pat_pos">PAT +ve</option>
      </select>
      <input value={n} onChange={(e) => setN(e.target.value)} className={`${inp} w-12`} />
      <span className="text-[13px] text-white/40">Q</span>
      <Add onClick={() => onAdd({ id: "streak", value: encodeStreak(m, n), uid: uid() })} />
    </Cell>
  );
}

function BandRow({ w, onAdd }: { w: Extract<Widget, { kind: "band" }>; onAdd: (c: ScanClause) => void }) {
  const [lo, setLo] = useState(String(w.lo));
  const [hi, setHi] = useState(String(w.hi));
  return (
    <Cell>
      <span className="text-[14px] font-medium text-white/75">{w.label}</span>
      <input value={lo} onChange={(e) => setLo(e.target.value)} className={inp} />
      <span className="text-[13px] text-white/30">–</span>
      <input value={hi} onChange={(e) => setHi(e.target.value)} className={inp} />
      {w.unit && <span className="text-[13px] text-white/40">{w.unit}</span>}
      <Add onClick={() => onAdd({ id: "band", value: encodeBand(w.field, lo, hi), uid: uid() })} />
    </Cell>
  );
}

function MinRow({ w, onAdd }: { w: Extract<Widget, { kind: "min" }>; onAdd: (c: ScanClause) => void }) {
  const [v, setV] = useState(String(w.suggest));
  return (
    <Cell>
      <span className="text-[14px] font-medium text-white/75">{w.label}</span>
      <input value={v} onChange={(e) => setV(e.target.value)} className={inp} />
      {w.unit && <span className="text-[13px] text-white/40">{w.unit}</span>}
      <Add
        onClick={() => {
          const n = parseFloat(v);
          if (Number.isFinite(n)) onAdd({ id: w.clause, value: n, uid: uid() });
        }}
      />
    </Cell>
  );
}

function PickRow({ w, onAdd }: { w: Extract<Widget, { kind: "pick" }>; onAdd: (c: ScanClause) => void }) {
  const tax = useScanTaxonomy();
  const [v, setV] = useState("");
  return (
    <Cell>
      <span className="text-[14px] font-medium text-white/75">{w.label}</span>
      <select value={v} onChange={(e) => setV(e.target.value)} className={`${sel} max-w-[220px]`}>
        <option value="">{tax.sectors.length ? `Select ${w.label.toLowerCase()}…` : "Loading…"}</option>
        {w.pick === "sector" &&
          tax.sectors.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        {w.pick === "industry" &&
          tax.industries.map((i) => (
            <option key={`${i.sector}:${i.industry}`} value={i.industry}>
              {i.industry}
            </option>
          ))}
      </select>
      <Add onClick={() => v && onAdd({ id: w.clause, value: v, uid: uid() })} />
    </Cell>
  );
}

function TextRow({ w, onAdd }: { w: Extract<Widget, { kind: "text" }>; onAdd: (c: ScanClause) => void }) {
  const [v, setV] = useState("");
  return (
    <Cell>
      <span className="text-[14px] font-medium text-white/75">{w.label}</span>
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={w.hint}
        className="w-36 rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-[14px] text-white"
      />
      <Add onClick={() => v.trim() && onAdd({ id: w.clause, value: v.trim(), uid: uid() })} />
    </Cell>
  );
}
