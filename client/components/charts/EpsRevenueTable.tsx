"use client";

import { useEffect, useState } from "react";
import { api, type QuarterlySnapshotResponse } from "@/lib/api";
import type { Corner, EpsTableConfig, TableSize } from "@/components/charts/indicatorInstances";

function fmtPct(v: string | null): string {
  if (v == null) return "—";
  return parseFloat(v).toFixed(1);
}

function pctColor(v: string | null): string {
  if (v == null) return "var(--text-muted)";
  return parseFloat(v) >= 0 ? "#4ade80" : "#f87171";
}

function fmtCr(v: string | null): string {
  if (v == null) return "—";
  return Math.round(parseFloat(v)).toLocaleString("en-IN");
}

function fqLabel(periodEnd: string, fiscalQuarter: string | null): string {
  const d = new Date(`${periodEnd}T00:00:00Z`);
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const yr = String(d.getUTCFullYear()).slice(2);
  return fiscalQuarter ? `${mon} ${yr}` : `${mon} ${yr}`;
}

const CORNER_CLASS: Record<Corner, string> = {
  "top-left": "left-1 top-1",
  "top-center": "left-1/2 top-1 -translate-x-1/2",
  "top-right": "right-1 top-1",
  "middle-left": "left-1 top-1/2 -translate-y-1/2",
  "middle-center": "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
  "middle-right": "right-1 top-1/2 -translate-y-1/2",
  "bottom-left": "left-1 bottom-1",
  "bottom-center": "left-1/2 bottom-1 -translate-x-1/2",
  "bottom-right": "right-1 bottom-1",
};

const SIZE_TEXT: Record<TableSize, string> = {
  tiny: "text-[9px]",
  small: "text-[10px]",
  normal: "text-[11px]",
};

/** On-chart quarterly EPS/Sales/OPM snapshot, styled after the reference
 * screenshot: FQ | EPS | QoQ | YoY | Sales | QoQ | YoY | OPM, green/red by
 * sign, collapsible. Free float is intentionally absent -- not ingested
 * anywhere in this app, so it's omitted rather than faked. */
export function EpsRevenueTable({ symbol, config }: { symbol: string; config: EpsTableConfig }) {
  const [data, setData] = useState<QuarterlySnapshotResponse | null>(null);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    let on = true;
    void api
      .quarterlySnapshot(symbol, config.quarters)
      .then((r) => on && setData(r))
      .catch(() => on && setData(null));
    return () => {
      on = false;
    };
  }, [symbol, config.quarters]);

  if (!data || data.rows.length === 0) return null;

  const cols: { key: "eps_qoq" | "eps_yoy"; label: string }[] =
    config.compare === "QoQ" ? [{ key: "eps_qoq", label: "QoQ" }] : config.compare === "YoY" ? [{ key: "eps_yoy", label: "YoY" }] : [{ key: "eps_qoq", label: "QoQ" }, { key: "eps_yoy", label: "YoY" }];
  const salesCols: { key: "sales_qoq" | "sales_yoy"; label: string }[] =
    config.compare === "QoQ"
      ? [{ key: "sales_qoq", label: "QoQ" }]
      : config.compare === "YoY"
        ? [{ key: "sales_yoy", label: "YoY" }]
        : [{ key: "sales_qoq", label: "QoQ" }, { key: "sales_yoy", label: "YoY" }];

  return (
    <div
      className={`pointer-events-auto absolute z-10 overflow-hidden rounded border font-data ${CORNER_CLASS[config.position]} ${SIZE_TEXT[config.size]}`}
      style={{ background: "var(--bg-surface, #0d0f12)", borderColor: "var(--border)", opacity: 0.95 }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1 border-b border-border px-1.5 py-0.5 text-left text-muted hover:text-primary"
      >
        <span>{open ? "▾" : "▸"}</span>
        <span>{data.rows.length}</span>
      </button>
      {open && (
        <div className="px-1.5 py-1">
          <p className="whitespace-nowrap text-secondary">
            {[data.industry, data.sector].filter(Boolean).join(" | ") || "—"}
          </p>
          <p className="whitespace-nowrap text-muted">
            mcap : {fmtCr(data.market_cap_cr)} Cr {data.rs_rating != null ? `| RS : ${data.rs_rating}` : ""}
            {data.free_float_pct != null ? ` | FFloat% : ${parseFloat(data.free_float_pct).toFixed(1)}` : ""}
          </p>
          <table className="mt-0.5 border-collapse">
            <thead>
              <tr className="text-muted">
                {["FQ", "EPS", ...cols.map((c) => c.label), "Sales", ...salesCols.map((c) => c.label), "OPM"].map((h, i) => (
                  <th key={i} className="border border-border px-1 py-0.5 text-left font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.period_end}>
                  <td className="whitespace-nowrap border border-border px-1 py-0.5 text-primary">
                    {fqLabel(r.period_end, r.fiscal_quarter)}
                  </td>
                  <td className="border border-border px-1 py-0.5" style={{ color: "var(--text-primary)" }}>
                    {r.eps_basic != null ? parseFloat(r.eps_basic).toFixed(2) : "—"}
                  </td>
                  {cols.map((c) => (
                    <td key={c.key} className="border border-border px-1 py-0.5" style={{ color: pctColor(r[c.key]) }}>
                      {fmtPct(r[c.key])}
                    </td>
                  ))}
                  <td className="border border-border px-1 py-0.5 text-primary">{fmtCr(r.sales_cr)}</td>
                  {salesCols.map((c) => (
                    <td key={c.key} className="border border-border px-1 py-0.5" style={{ color: pctColor(r[c.key]) }}>
                      {fmtPct(r[c.key])}
                    </td>
                  ))}
                  <td className="border border-border px-1 py-0.5" style={{ color: pctColor(r.opm_pct) }}>
                    {r.opm_pct != null ? parseFloat(r.opm_pct).toFixed(2) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
