"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { TickerJump } from "@/components/stock/TickerJump";
import { api, type CorpDoc, type DealRow, type GrowthBox, type StatementPeriod, type StockDossier } from "@/lib/api";
import { changeClass, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";

const Q_ROWS: { key: keyof StatementPeriod; label: string; kind: "cr" | "pct" | "eps" }[] = [
  { key: "sales_cr", label: "Sales", kind: "cr" },
  { key: "operating_profit_cr", label: "Operating profit", kind: "cr" },
  { key: "opm_pct", label: "OPM %", kind: "pct" },
  { key: "ebit_cr", label: "EBIT", kind: "cr" },
  { key: "pat_cr", label: "PAT", kind: "cr" },
  { key: "eps_basic", label: "EPS ₹", kind: "eps" },
];

const Y_ROWS: { key: keyof StatementPeriod; label: string; kind: "cr" | "pct" | "eps" }[] = [
  ...Q_ROWS,
  { key: "equity_cr", label: "Equity", kind: "cr" },
  { key: "total_debt_cr", label: "Debt", kind: "cr" },
  { key: "cash_cr", label: "Cash", kind: "cr" },
  { key: "total_assets_cr", label: "Assets", kind: "cr" },
  { key: "cfo_cr", label: "CFO", kind: "cr" },
  { key: "capex_cr", label: "Capex", kind: "cr" },
  { key: "fcf_cr", label: "FCF", kind: "cr" },
];

function num(raw: string | null | undefined, kind: "cr" | "pct" | "eps"): string {
  if (raw == null || raw === "") return "—";
  const n = parseFloat(raw);
  if (Number.isNaN(n)) return "—";
  if (kind === "pct") return `${n.toFixed(1)}%`;
  if (kind === "eps") return n.toFixed(2);
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function qLabel(p: StatementPeriod): string {
  if (p.fiscal_quarter === "TTM") return "TTM";
  const [y, m] = p.period_end.split("-");
  const mon = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][parseInt(m, 10)];
  return `${mon} ${y.slice(2)}`;
}

function yLabel(p: StatementPeriod): string {
  if (p.fiscal_quarter === "TTM") return "TTM";
  return `Mar ${p.period_end.slice(0, 4)}`;
}

export default function StockPage() {
  const params = useParams<{ symbol: string }>();
  const symbol = decodeURIComponent(params.symbol ?? "").toUpperCase();
  const [data, setData] = useState<StockDossier | null>(null);
  const [docs, setDocs] = useState<CorpDoc[]>([]);
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    setData(null);
    setError(null);
    void api
      .stock(symbol)
      .then((d) => {
        if (on) setData(d);
      })
      .catch(() => {
        if (on) setError(`${symbol} not in the NSE universe (BSE-only names won’t resolve).`);
      });
    void api.documents({ symbol }).then((r) => {
      if (on) setDocs(r.rows.slice(0, 8));
    }).catch(() => {
      if (on) setDocs([]);
    });
    void api.deals({ symbol }).then((r) => {
      if (on) setDeals(r.rows.slice(0, 8));
    }).catch(() => {
      if (on) setDeals([]);
    });
    return () => {
      on = false;
    };
  }, [symbol]);

  return (
    <AppShell dense>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-data text-xl font-semibold tracking-tight">{symbol}</h1>
          <p className="text-[12px] text-muted">{data?.name ?? "…"}</p>
        </div>
        <TickerJump initial={symbol} />
      </div>

      {error && <p className="text-sm text-down">{error}</p>}
      {!error && !data && <p className="text-sm text-secondary">Loading dossier…</p>}

      {data && (
        <div className="flex flex-col gap-3">
          <HeaderStrip d={data} />
          {(docs.length > 0 || deals.length > 0) && (
            <div className="grid gap-2 lg:grid-cols-2">
              {docs.length > 0 && (
                <section className="rounded-xl border border-border bg-surface p-3">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">Documents</h2>
                  <ul className="mt-2 space-y-1.5">
                    {docs.map((d) => (
                      <li key={d.nse_url} className="flex items-baseline gap-2 text-[12px]">
                        <span className="font-data text-[10px] uppercase text-muted">{d.kind}</span>
                        <a href={d.nse_url} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:text-primary">
                          {d.title}
                        </a>
                        {d.join_url && (
                          <a href={d.join_url} target="_blank" rel="noreferrer" className="shrink-0 text-[11px] text-secondary">
                            Join
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {deals.length > 0 && (
                <section className="rounded-xl border border-border bg-surface p-3">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">Bulk / block</h2>
                  <ul className="mt-2 space-y-1.5 font-data text-[12px]">
                    {deals.map((r, i) => (
                      <li key={`${r.client_name}-${i}`} className="flex justify-between gap-2">
                        <span className={r.side === "buy" ? "text-up" : "text-down"}>{r.side}</span>
                        <span className="min-w-0 truncate text-muted">{r.client_name}</span>
                        <span>{parseFloat(r.value_cr).toFixed(2)} Cr</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
          <StatementTable
            title="Quarters · ₹ Cr"
            cols={data.quarters}
            label={qLabel}
            rows={Q_ROWS}
          />
          <StatementTable
            title="Profit & Loss + sheet · ₹ Cr"
            cols={data.ttm ? [...data.annuals, data.ttm] : data.annuals}
            label={yLabel}
            rows={Y_ROWS}
          />
          <div className="grid gap-2 md:grid-cols-3">
            <GrowthCard title="Sales growth" box={data.sales_growth} />
            <GrowthCard title="Profit growth" box={data.profit_growth} />
            <GrowthCard title="Price CAGR" box={data.price_cagr} extra={
              <div className="mt-2 grid grid-cols-3 gap-1 text-[11px]">
                <Mini k="ROE" v={data.roe_last} pct />
                <Mini k="ROCE" v={data.roce_last} pct />
                <Mini k="D/E" v={data.de_last} />
              </div>
            } />
          </div>
        </div>
      )}
    </AppShell>
  );
}

function HeaderStrip({ d }: { d: StockDossier }) {
  const chg = d.change_pct != null ? parseFloat(d.change_pct) : null;
  return (
    <section className="rounded-xl border border-border bg-surface p-3">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="font-data text-2xl font-semibold">
          {d.close != null ? `₹${fmtPrice(d.close)}` : "—"}
        </span>
        {chg != null && (
          <span className={`font-data text-sm font-semibold ${changeClass(chg)}`}>{fmtPct(chg)}</span>
        )}
        <span className="text-[11px] text-muted">
          {d.trading_date ?? ""} · EOD{d.isin ? ` · ${d.isin}` : ""}
        </span>
      </div>
      <p className="mt-1 text-[12px] text-secondary">
        {[d.sector, d.industry].filter(Boolean).join(" · ") || "Unmapped industry"}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8">
        <Chip k="Mcap" v={d.market_cap_cr != null ? `₹${fmtCr(d.market_cap_cr)} Cr` : "—"} />
        <Chip k="P/E" v={fmtN(d.trailing_pe, 1)} />
        <Chip k="P/B" v={fmtN(d.price_to_book, 2)} />
        <Chip k="Book" v={d.book_value != null ? `₹${fmtN(d.book_value, 1)}` : "—"} />
        <Chip k="Yield" v={d.dividend_yield != null ? fmtPct(parseFloat(d.dividend_yield) * 100) : "—"} />
        <Chip k="RS" v={d.rs_rating != null ? String(d.rs_rating) : "—"} />
        <Chip
          k="52W"
          v={
            d.high_52w && d.low_52w
              ? `${fmtN(d.low_52w, 0)} / ${fmtN(d.high_52w, 0)}`
              : "—"
          }
        />
        <Chip
          k="vs 52W"
          v={d.pct_from_52w_high != null ? fmtPct(d.pct_from_52w_high) : "—"}
          tone={d.pct_from_52w_high}
        />
        <Chip k="SMA50" v={d.above_sma50 == null ? "—" : d.above_sma50 ? "above" : "below"} />
        <Chip k="SMA200" v={d.above_sma200 == null ? "—" : d.above_sma200 ? "above" : "below"} />
        <Chip
          k="Peer"
          v={d.peer_rank != null && d.peer_count != null ? `${d.peer_rank}/${d.peer_count}` : "—"}
        />
        <Chip k="Vol" v={d.volume != null ? fmtVolume(d.volume) : "—"} />
      </div>
    </section>
  );
}

function Chip({ k, v, tone }: { k: string; v: string; tone?: string | null }) {
  return (
    <div className="rounded-md border border-border bg-page px-2 py-1.5">
      <div className="text-[9px] uppercase text-muted">{k}</div>
      <div className={`font-data text-[12px] font-semibold ${tone ? changeClass(tone) : ""}`}>{v}</div>
    </div>
  );
}

function StatementTable({
  title,
  cols,
  rows,
  label,
}: {
  title: string;
  cols: StatementPeriod[];
  rows: { key: keyof StatementPeriod; label: string; kind: "cr" | "pct" | "eps" }[];
  label: (p: StatementPeriod) => string;
}) {
  if (!cols.length) {
    return (
      <section className="rounded-xl border border-border bg-surface px-3 py-4 text-[13px] text-muted">
        {title}: no statement periods yet.
      </section>
    );
  }
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-secondary">
        {title}
      </div>
      <div className="overflow-x-auto">
        <table className="desk-table">
          <thead>
            <tr>
              <th> </th>
              {cols.map((c) => (
                <th key={`${c.period_type}-${c.period_end}-${c.source}`} className="num">
                  {label(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} style={{ cursor: "default" }}>
                <td className="text-secondary">{r.label}</td>
                {cols.map((c) => (
                  <td key={`${c.period_type}-${c.period_end}-${c.source}-${r.key}`} className="num font-data">
                    {num(c[r.key] as string | null, r.kind)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function GrowthCard({
  title,
  box,
  extra,
}: {
  title: string;
  box: GrowthBox | null;
  extra?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-surface p-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">{title}</h3>
      <div className="mt-2 grid grid-cols-3 gap-1">
        <Mini k="1Y" v={box?.y1 ?? null} pct />
        <Mini k="3Y" v={box?.y3 ?? null} pct />
        <Mini k="5Y" v={box?.y5 ?? null} pct />
      </div>
      {extra}
    </section>
  );
}

function Mini({ k, v, pct }: { k: string; v: string | null; pct?: boolean }) {
  if (v == null) {
    return (
      <div className="rounded-md bg-page px-2 py-1.5">
        <div className="text-[9px] uppercase text-muted">{k}</div>
        <div className="font-data text-[12px]">—</div>
      </div>
    );
  }
  const n = parseFloat(v);
  const shown = pct ? fmtPct(n * 100) : n.toFixed(2);
  return (
    <div className="rounded-md bg-page px-2 py-1.5">
      <div className="text-[9px] uppercase text-muted">{k}</div>
      <div className={`font-data text-[12px] font-semibold ${pct ? changeClass(n * 100) : ""}`}>{shown}</div>
    </div>
  );
}

function fmtCr(raw: string): string {
  return parseFloat(raw).toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

function fmtN(raw: string | null, d: number): string {
  if (raw == null) return "—";
  return parseFloat(raw).toLocaleString("en-IN", { maximumFractionDigits: d });
}
