"use client";

/** Under the chart: the last 8 quarters (or 4 years) of sales, EPS, profit and margin
 * with growth vs a year earlier. A blue bar marks growth that sped up three quarters
 * in a row. Also the next results date and how the price took the last ones. */

import { useEffect, useState } from "react";

type Row = {
  period_end: string;
  sales: number | null;
  pat: number | null;
  eps: number | null;
  margin: number | null;
  sales_yoy: number | null;
  pat_yoy: number | null;
  eps_yoy: number | null;
  margin_chg: number | null;
  sales_yoy_accel: boolean;
  eps_yoy_accel: boolean;
};
type Stats = {
  quarters: Row[];
  years: Row[];
  next_results: { date: string; purpose: string } | null;
  last_results: { date: string; r1: number | null; ar1: number | null; ar20: number | null; grade: string | null } | null;
};

const cr = (v: number | null) => (v == null ? "—" : Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-IN") : v.toFixed(1));
const pc = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(0)}%`);
const tone = (v: number | null) => (v == null ? "var(--ce-muted)" : v > 0 ? "var(--ce-up)" : v < 0 ? "var(--ce-down)" : "var(--ce-muted)");
const label = (d: string, years: boolean) => {
  const t = new Date(d);
  if (years) return `FY${String(t.getFullYear()).slice(2)}`;
  const fy = t.getMonth() >= 3 ? t.getFullYear() + 1 : t.getFullYear();
  const q = [4, 4, 4, 1, 1, 1, 2, 2, 2, 3, 3, 3][t.getMonth()];
  return `Q${q} FY${String(fy).slice(2)}`;
};

export function StatsTable({ symbol }: { symbol: string }) {
  const [d, setD] = useState<Stats | null>(null);
  const [years, setYears] = useState(false);
  useEffect(() => {
    let live = true;
    setD(null);
    void fetch(`/api/v1/stocks/${encodeURIComponent(symbol)}/stats-table`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((x) => live && setD(x))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [symbol]);
  if (!d) return <div style={{ padding: "6px 10px", fontSize: 11.5, color: "var(--ce-muted)" }}>Loading…</div>;
  const rows = years ? d.years : d.quarters;
  if (!rows.length) return <div style={{ padding: "6px 10px", fontSize: 11.5, color: "var(--ce-muted)" }}>No results on file for this stock yet.</div>;
  const cell: React.CSSProperties = { padding: "2px 8px", textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
  const head: React.CSSProperties = { ...cell, color: "var(--ce-muted)", fontWeight: 500 };
  const metric = (name: string, hint: string) => (
    <td style={{ ...cell, textAlign: "left", color: "var(--ce-muted)" }} title={hint}>
      {name}
    </td>
  );
  return (
    <div style={{ padding: "0 6px 6px", fontSize: 11.5, color: "var(--ce-text)" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "0 4px 4px", flexWrap: "wrap" }}>
        {(["Quarterly", "Annual"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setYears(k === "Annual")}
            style={{ border: "1px solid var(--ce-border)", borderRadius: 5, padding: "1px 8px", fontSize: 11, cursor: "pointer", background: (k === "Annual") === years ? "var(--ce-hover)" : "transparent", color: "inherit" }}
          >
            {k}
          </button>
        ))}
        {d.next_results && <span style={{ color: "var(--ce-text)" }}>Next results <b>{new Date(d.next_results.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</b></span>}
        {d.last_results && (
          <span style={{ color: "var(--ce-muted)" }} title="Day after the last results, and 20 sessions later, against the market">
            Last results {new Date(d.last_results.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
            {d.last_results.grade ? ` (${d.last_results.grade})` : ""}: day 1 <b style={{ color: tone(d.last_results.ar1) }}>{pc(d.last_results.ar1)}</b>, 20 days <b style={{ color: tone(d.last_results.ar20) }}>{pc(d.last_results.ar20)}</b> vs market
          </span>
        )}
        <span style={{ flex: 1 }} />
        <span style={{ color: "var(--ce-muted)" }}>
          <span style={{ display: "inline-block", width: 10, height: 3, background: "#2563eb", verticalAlign: "middle", marginRight: 4 }} />
          growth sped up 3 periods in a row
        </span>
      </div>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr>
            <th style={{ ...head, textAlign: "left" }}>₹ Cr</th>
            {rows.map((r) => (
              <th key={r.period_end} style={head}>
                {label(r.period_end, years)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {metric("Sales", "Revenue from operations")}
            {rows.map((r) => (
              <td key={r.period_end} style={cell}>{cr(r.sales)}</td>
            ))}
          </tr>
          <tr>
            {metric("Sales growth", "vs the same period a year earlier")}
            {rows.map((r) => (
              <td key={r.period_end} style={{ ...cell, color: tone(r.sales_yoy), boxShadow: r.sales_yoy_accel ? "inset 0 -3px 0 #2563eb" : undefined }}>{pc(r.sales_yoy)}</td>
            ))}
          </tr>
          <tr>
            {metric("EPS", "Earnings per share, ₹ (basic)")}
            {rows.map((r) => (
              <td key={r.period_end} style={cell}>{r.eps == null ? "—" : r.eps.toFixed(2)}</td>
            ))}
          </tr>
          <tr>
            {metric("EPS growth", "vs the same period a year earlier")}
            {rows.map((r) => (
              <td key={r.period_end} style={{ ...cell, color: tone(r.eps_yoy), boxShadow: r.eps_yoy_accel ? "inset 0 -3px 0 #2563eb" : undefined }}>{pc(r.eps_yoy)}</td>
            ))}
          </tr>
          <tr>
            {metric("Profit growth", "Net profit vs the same period a year earlier")}
            {rows.map((r) => (
              <td key={r.period_end} style={{ ...cell, color: tone(r.pat_yoy) }}>{pc(r.pat_yoy)}</td>
            ))}
          </tr>
          <tr>
            {metric("Margin", "Operating profit ÷ sales; change vs a year earlier in brackets")}
            {rows.map((r) => (
              <td key={r.period_end} style={cell}>
                {r.margin == null ? "—" : `${r.margin.toFixed(1)}%`}
                {r.margin_chg != null && <span style={{ color: tone(r.margin_chg), marginLeft: 3 }}>({r.margin_chg > 0 ? "+" : ""}{r.margin_chg.toFixed(1)})</span>}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
