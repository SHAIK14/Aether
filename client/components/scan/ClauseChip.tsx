"use client";

import { useEffect, useState } from "react";
import {
  clauseCaption,
  encodeBand,
  encodeGrowth,
  encodeMa,
  encodeRet,
  encodeStreak,
  LEGACY_LABEL,
  MA_OPS,
  MA_PERIODS,
  parsePipe,
  WIDGETS,
  type ScanClause,
} from "@/lib/scanAtoms";
import { useScanTaxonomy } from "@/lib/scanTaxonomy";

const sel = "bg-white/10 font-data text-[13px] outline-none";
const inp = "w-14 bg-transparent font-data text-[14px] font-semibold outline-none";

export function ClauseChip({
  clause,
  onVal,
  onPeel,
}: {
  clause: ScanClause;
  onVal: (v: string | number) => void;
  onPeel: () => void;
}) {
  const p = parsePipe(clause.value);
  const tax = useScanTaxonomy();
  const isPick = clause.id === "sector_eq" || clause.id === "industry_eq";
  return (
    <div
      className="flex items-center gap-1.5 rounded-md px-2 py-1.5"
      style={{ background: "rgba(255,255,255,0.12)", color: "#f5f5f2" }}
    >
      {clause.id === "ret" && (
        <>
          <select value={p[0] ?? "1w"} onChange={(e) => onVal(encodeRet(e.target.value, p[1] ?? "ge", p[2] ?? "5", p[3] ?? "20"))} className={sel}>
            {["1d", "1w", "1m", "3m", "6m", "1y"].map((t) => (
              <option key={t} value={t}>
                {t.toUpperCase()}
              </option>
            ))}
          </select>
          <select value={p[1] ?? "ge"} onChange={(e) => onVal(encodeRet(p[0] ?? "1w", e.target.value, p[2] ?? "5", p[3] ?? "20"))} className={sel}>
            <option value="ge">≥</option>
            <option value="le">≤</option>
            <option value="between">↔</option>
          </select>
          <input value={p[2] ?? ""} onChange={(e) => onVal(encodeRet(p[0] ?? "1w", p[1] ?? "ge", e.target.value, p[3] ?? ""))} className={inp} />
          {(p[1] ?? "ge") === "between" && (
            <input value={p[3] ?? ""} onChange={(e) => onVal(encodeRet(p[0] ?? "1w", "between", p[2] ?? "0", e.target.value))} className={inp} />
          )}
          <span className="text-[10px] opacity-60">%</span>
        </>
      )}
      {clause.id === "ma" && (
        <>
          <select
            value={p[0] ?? "sma"}
            onChange={(e) => {
              const k = e.target.value;
              const next = MA_PERIODS[k] ?? ["50"];
              const per = next.includes(p[1]) ? p[1] : next[0];
              onVal(encodeMa(k, per, p[2] ?? "below", p[3] ?? "0", p[4] ?? "10"));
            }}
            className={sel}
          >
            <option value="sma">SMA</option>
            <option value="ema">EMA</option>
          </select>
          <select
            value={p[1] ?? "50"}
            onChange={(e) => onVal(encodeMa(p[0] ?? "sma", e.target.value, p[2] ?? "below", p[3] ?? "0", p[4] ?? "10"))}
            className={sel}
          >
            {(MA_PERIODS[p[0] ?? "sma"] ?? ["50"]).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <select
            value={p[2] ?? "below"}
            onChange={(e) => onVal(encodeMa(p[0] ?? "sma", p[1] ?? "50", e.target.value, p[3] ?? "0", p[4] ?? "10"))}
            className={sel}
          >
            {MA_OPS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </>
      )}
      {clause.id === "band" && (
        <>
          <span className="text-[11px] font-semibold">
            {p[0] === "from_high"
              ? "% from 52W high"
              : p[0] === "from_low"
                ? "% from 52W low"
                : p[0] === "float_pct"
                  ? "Float"
                  : (p[0] ?? "band").toUpperCase()}
          </span>
          <input value={p[1] ?? ""} onChange={(e) => onVal(encodeBand(p[0] ?? "rs", e.target.value, p[2] ?? ""))} className={inp} />
          <span className="opacity-40">–</span>
          <input value={p[2] ?? ""} onChange={(e) => onVal(encodeBand(p[0] ?? "rs", p[1] ?? "0", e.target.value))} className={inp} />
        </>
      )}
      {clause.id === "growth" && (
        <>
          <select value={p[0] ?? "sales"} onChange={(e) => onVal(encodeGrowth(e.target.value, p[1] ?? "yoy", p[2] ?? "ge", p[3] ?? "15", p[4] ?? ""))} className={sel}>
            <option value="sales">Sales</option>
            <option value="pat">PAT</option>
            <option value="eps">EPS</option>
            <option value="opm">OPM</option>
          </select>
          <select value={p[1] ?? "yoy"} onChange={(e) => onVal(encodeGrowth(p[0] ?? "sales", e.target.value, p[2] ?? "ge", p[3] ?? "15", p[4] ?? ""))} className={sel}>
            <option value="yoy">YoY</option>
            <option value="qoq">QoQ</option>
          </select>
          <select value={p[2] ?? "ge"} onChange={(e) => onVal(encodeGrowth(p[0] ?? "sales", p[1] ?? "yoy", e.target.value, p[3] ?? "15", p[4] ?? ""))} className={sel}>
            <option value="ge">≥</option>
            <option value="le">≤</option>
            <option value="between">↔</option>
          </select>
          <input value={p[3] ?? ""} onChange={(e) => onVal(encodeGrowth(p[0] ?? "sales", p[1] ?? "yoy", p[2] ?? "ge", e.target.value, p[4] ?? ""))} className={inp} />
          <span className="text-[10px] opacity-60">%</span>
        </>
      )}
      {clause.id === "streak" && (
        <>
          <select value={p[0] ?? "sales"} onChange={(e) => onVal(encodeStreak(e.target.value, p[1] ?? "3"))} className={sel}>
            <option value="sales">Sales ↑</option>
            <option value="pat">PAT ↑</option>
            <option value="eps">EPS ↑</option>
            <option value="opm">OPM ↑</option>
            <option value="pat_pos">PAT +ve</option>
          </select>
          <input value={p[1] ?? "3"} onChange={(e) => onVal(encodeStreak(p[0] ?? "sales", e.target.value))} className={`${inp} w-7`} />
          <span className="text-[10px] opacity-60">Q</span>
        </>
      )}
      {isPick && (
        <>
          <span className="text-[13px] font-semibold">{clause.id === "sector_eq" ? "Sector" : "Industry"}</span>
          <select
            value={typeof clause.value === "string" ? clause.value : ""}
            onChange={(e) => onVal(e.target.value)}
            className="max-w-[200px] bg-black/15 font-data text-[13px] outline-none"
          >
            <option value="">Select…</option>
            {clause.id === "sector_eq" &&
              tax.sectors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            {clause.id === "industry_eq" &&
              tax.industries.map((i) => (
                <option key={`${i.sector}:${i.industry}`} value={i.industry}>
                  {i.industry}
                </option>
              ))}
          </select>
        </>
      )}
      {clause.id !== "ret" && clause.id !== "band" && clause.id !== "ma" && clause.id !== "growth" && clause.id !== "streak" && !isPick && (
        <>
          <span className="text-[11px] font-semibold">
            {LEGACY_LABEL[clause.id] ??
              WIDGETS.find((x) => x.kind === "min" && x.clause === clause.id)?.label ??
              WIDGETS.find((x) => x.kind === "flag" && x.clause === clause.id)?.label ??
              WIDGETS.find((x) => x.kind === "text" && x.clause === clause.id)?.label ??
              clause.id}
          </span>
          {typeof clause.value === "number" && <TinyNum value={clause.value} onCommit={onVal} />}
          {typeof clause.value === "string" && (
            <input value={clause.value} onChange={(e) => onVal(e.target.value)} className="w-20 bg-transparent text-[12px] font-semibold outline-none" />
          )}
        </>
      )}
      <button type="button" onClick={onPeel} className="pl-0.5 text-[13px] leading-none opacity-50 hover:opacity-100" aria-label="Remove">
        ×
      </button>
    </div>
  );
}

function TinyNum({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [raw, setRaw] = useState(String(value));
  useEffect(() => setRaw(String(value)), [value]);
  return (
    <input
      value={raw}
      onChange={(e) => {
        setRaw(e.target.value);
        const n = parseFloat(e.target.value);
        if (Number.isFinite(n)) onCommit(n);
      }}
      className={inp}
    />
  );
}
