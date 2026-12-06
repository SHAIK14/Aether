"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { FuelCard } from "@/components/stock/FuelCard";
import { ConcallCard } from "@/components/stock/ConcallCard";
import { StockNews } from "@/lib/newsEngine/NewsTab";
import { FundamentalsCard } from "@/components/stock/FundamentalsCard";
import { StockChart } from "@/components/stock/StockChart";
import { SetupMatches } from "@/components/stock/SetupMatches";
import { ShariahCard } from "@/components/stock/ShariahCard";
import { StockLink } from "@/components/stock/StockLink";
import { TickerJump } from "@/components/stock/TickerJump";
import { DeskLoader } from "@/components/ui/DeskLoader";
import {
  api,
  type CorpDoc,
  type DealRow,
  type GrowthBox,
  type InsiderTrade,
  type PeerRow,
  type RsLineResponse,
  type StatementPeriod,
  type StockDossier,
} from "@/lib/api";
import { changeClass, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";
import { QUADRANT_LABEL } from "@/lib/rotation";

const RS_WINDOWS = [
  { sessions: 63, label: "3M" },
  { sessions: 126, label: "6M" },
  { sessions: 252, label: "1Y" },
] as const;

/** Map Screener sector → preferred NSE index for the RS overlay. */
function sectorDefaultIndex(sector: string | null | undefined, industry?: string | null): string {
  const s = `${sector ?? ""} ${industry ?? ""}`.toLowerCase();
  if (/pharma|biotech|healthcare/.test(s)) return "NIFTYPHARMA";
  if (/bank|nbfc|finance|financial/.test(s)) return "NIFTYBANK";
  if (/\bit\b|software|technology|internet/.test(s)) return "NIFTYIT";
  if (/auto|automobile|components/.test(s)) return "NIFTYAUTO";
  if (/metal|steel|mining/.test(s)) return "NIFTYMETAL";
  if (/realty|real estate|construction|developer/.test(s)) return "NIFTYREALTY";
  if (/fmcg|personal|consumer|beverage|food/.test(s)) return "NIFTYFMCG";
  return "NIFTY50";
}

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
  const [peers, setPeers] = useState<PeerRow[]>([]);
  const [rsLine, setRsLine] = useState<RsLineResponse | null>(null);
  const [rsIndex, setRsIndex] = useState("NIFTY50");
  const [rsSessions, setRsSessions] = useState(126);
  const [rsIndexTouched, setRsIndexTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    setData(null);
    setError(null);
    setRsIndexTouched(false);
    setRsSessions(126);
    setRsIndex("NIFTY50");
    setRsLine(null);
    void api
      .stock(symbol)
      .then((d) => {
        if (!on) return;
        setData(d);
        setRsIndex(sectorDefaultIndex(d.sector, d.industry));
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
    void api.peers(symbol).then((r) => {
      if (on) setPeers(r.peers);
    }).catch(() => {
      if (on) setPeers([]);
    });
    return () => {
      on = false;
    };
  }, [symbol]);

  useEffect(() => {
    let on = true;
    setRsLine(null);
    void api
      .rsLine(symbol, rsSessions, rsIndex)
      .then((r) => {
        if (on) setRsLine(r);
      })
      .catch(() => {
        if (on) setRsLine(null);
      });
    return () => {
      on = false;
    };
  }, [symbol, rsIndex, rsSessions]);

  return (
    <AppShell dense>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-data text-xl font-semibold tracking-tight">{symbol}</h1>
          <p className="text-xs text-muted">{data?.name ?? "…"}</p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={`/chart?symbol=${encodeURIComponent(symbol)}`}
            target="_blank"
            rel="noreferrer"
            className="ui-button"
            data-variant="secondary"
            title="Open in the chart workspace (new tab)"
          >
            Open in chart ↗
          </a>
          <TickerJump initial={symbol} />
        </div>
      </div>

      {error && <p className="ui-feedback text-down" data-tone="error">{error}</p>}
      {!error && !data && <DeskLoader label="Loading dossier" />}

      {data && (
        <div className="flex flex-col gap-3">
          <HeaderStrip d={data} />
          <SetupMatches data={data.setups} />
          <FuelCard symbol={symbol} fuel={data.fuel} />
          <FundamentalsCard data={data.fundamentals_read} />
          <ConcallCard data={data.concall} />
          <section className="ui-surface overflow-hidden">
            <div className="flex items-baseline justify-between px-3 pt-3">
              <h2 className="text-[12px] font-medium text-muted">News, catalysts and earnings · what each did and what such events usually do</h2>
              <a href={`/news?symbol=${encodeURIComponent(symbol)}`} className="text-xs text-muted hover:text-primary hover:underline">
                All news
              </a>
            </div>
            <StockNews symbol={symbol} maxHeight={560} onSymbol={(s) => window.open(`/stock/${encodeURIComponent(s)}`, "_self")} />
          </section>
          <StockChart symbol={symbol} />
          {rsLine && rsLine.points.length > 10 && (
            <RsLinePanel
              series={rsLine}
              indexCode={rsIndex}
              sessions={rsSessions}
              onIndexChange={(code) => {
                setRsIndexTouched(true);
                setRsIndex(code);
              }}
              onSessionsChange={setRsSessions}
              sectorHint={!rsIndexTouched ? data.sector : null}
            />
          )}
          {(docs.length > 0 || deals.length > 0) && (
            <div className={`grid grid-cols-1 gap-2 ${docs.length > 0 && deals.length > 0 ? "lg:grid-cols-2" : ""}`}>
              {docs.length > 0 && (
                <section className="ui-surface p-3">
                  <h2 className="text-xs font-semibold text-secondary">Documents</h2>
                  <ul className="mt-2 space-y-1.5">
                    {docs.map((d) => (
                      <li key={d.nse_url} className="flex items-baseline gap-2 text-[12px]">
                        <span className="font-data text-xs font-semibold text-muted">{d.kind}</span>
                        <a href={d.nse_url} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:text-primary">
                          {d.title}
                        </a>
                        {d.join_url && (
                          <a href={d.join_url} target="_blank" rel="noreferrer" className="shrink-0 text-xs text-secondary">
                            Join
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {deals.length > 0 && (
                <section className="ui-surface p-3">
                  <h2 className="text-xs font-semibold text-secondary">Bulk / block</h2>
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
          <ShariahCard data={data.shariah} />
          {peers.length > 0 && <PeersTable rows={peers} />}
          {data.insider_recent && data.insider_recent.length > 0 && (
            <InsiderActivityCard rows={data.insider_recent} clusterCount={data.insider_cluster_count_15d ?? 0} />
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
              <div className="mt-2 grid grid-cols-3 gap-1 text-xs">
                <Mini k="ROE" v={data.roe_last} pct alreadyPct />
                <Mini k="ROCE" v={data.roce_last} pct alreadyPct />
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
    <section className="ui-surface p-3">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="font-data text-2xl font-semibold">
          {d.close != null ? `₹${fmtPrice(d.close)}` : "—"}
        </span>
        {chg != null && (
          <span className={`font-data text-sm font-semibold ${changeClass(chg)}`}>{fmtPct(chg)}</span>
        )}
        <span className="text-xs text-muted">
          {d.trading_date ?? ""} · EOD{d.isin ? ` · ${d.isin}` : ""}
        </span>
      </div>
      <p className="mt-1 text-xs text-secondary">
        {d.sector || d.industry ? (
          <>
            {d.sector && (
              <Link href={`/explore?sector=${encodeURIComponent(d.sector)}`} className="hover:text-primary hover:underline" title="Every industry in this sector">
                {d.sector}
              </Link>
            )}
            {d.sector && d.industry && " · "}
            {d.industry && (
              <Link href={`/industries?industry=${encodeURIComponent(d.industry)}`} className="hover:text-primary hover:underline" title="Every stock in this industry">
                {d.industry}
              </Link>
            )}
          </>
        ) : (
          "Unmapped industry"
        )}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8">
        <Chip k="Mcap" v={d.market_cap_cr != null ? `₹${fmtCr(d.market_cap_cr)} Cr` : "—"} />
        <Chip k="P/E" v={fmtN(d.trailing_pe, 1)} />
        <Chip k="P/B" v={fmtN(d.price_to_book, 2)} />
        <Chip k="Book" v={d.book_value != null ? `₹${fmtN(d.book_value, 1)}` : "—"} />
        <Chip k="Yield" v={d.dividend_yield != null ? fmtPct(d.dividend_yield) : "—"} />
        <Chip k="RS" v={d.rs_rating != null ? String(d.rs_rating) : "—"} />
        <Chip k="A/D" v={d.acc_dis ?? "—"} />
        <Chip
          k="Deliv"
          v={d.delivery_pct != null ? `${parseFloat(d.delivery_pct).toFixed(1)}%` : "—"}
        />
        <Chip
          k="Insiders"
          v={d.held_insiders_pct != null ? `${parseFloat(d.held_insiders_pct).toFixed(1)}%` : "—"}
        />
        <Chip
          k="Institutions"
          v={
            d.held_institutions_pct != null
              ? `${parseFloat(d.held_institutions_pct).toFixed(1)}%`
              : "—"
          }
        />
        <Chip
          k="Promoter"
          v={d.shp_promoter_pct != null ? `${parseFloat(d.shp_promoter_pct).toFixed(1)}%` : "—"}
        />
        <Chip
          k="Pledge"
          v={
            d.shp_promoter_pledge_pct != null
              ? `${parseFloat(d.shp_promoter_pledge_pct).toFixed(1)}%`
              : "—"
          }
          tone={
            d.shp_promoter_pledge_pct != null && parseFloat(d.shp_promoter_pledge_pct) > 0
              ? "-1"
              : null
          }
        />
        <Chip
          k="FII"
          v={d.shp_fii_pct != null ? `${parseFloat(d.shp_fii_pct).toFixed(1)}%` : "—"}
        />
        <Chip
          k="DII"
          v={d.shp_dii_pct != null ? `${parseFloat(d.shp_dii_pct).toFixed(1)}%` : "—"}
        />
        <Chip
          k="Inst QoQ"
          v={
            d.shp_fii_qoq_pp != null && d.shp_dii_qoq_pp != null
              ? `${(parseFloat(d.shp_fii_qoq_pp) + parseFloat(d.shp_dii_qoq_pp)) >= 0 ? "+" : ""}${(
                  parseFloat(d.shp_fii_qoq_pp) + parseFloat(d.shp_dii_qoq_pp)
                ).toFixed(2)}pp`
              : "—"
          }
          tone={
            d.shp_fii_qoq_pp != null && d.shp_dii_qoq_pp != null
              ? String(parseFloat(d.shp_fii_qoq_pp) + parseFloat(d.shp_dii_qoq_pp))
              : null
          }
        />
        <Chip
          k="Inst holders"
          v={
            d.shp_fii_holder_count != null || d.shp_dii_holder_count != null
              ? `${d.shp_fii_holder_count ?? "—"} FII / ${d.shp_dii_holder_count ?? "—"} DII`
              : "—"
          }
        />
        <Chip
          k="F&O OI"
          v={
            d.fno_total_oi != null
              ? `${(d.fno_total_oi / 1e6).toFixed(2)}M`
              : d.is_fno
                ? "—"
                : "cash"
          }
        />
        <Chip k="PCR" v={d.fno_pcr != null ? parseFloat(d.fno_pcr).toFixed(2) : "—"} />
        <Chip
          k="Rollover"
          v={d.fno_rollover_pct != null ? `${parseFloat(d.fno_rollover_pct).toFixed(1)}%` : "—"}
        />
        <Chip
          k="Max pain"
          v={
            d.fno_max_pain_strike != null
              ? `₹${fmtN(d.fno_max_pain_strike, 0)}${d.fno_max_pain_expiry ? ` · ${d.fno_max_pain_expiry.slice(5)}` : ""}`
              : "—"
          }
        />
        <Chip
          k="Cycle"
          v={d.cycle_phases && d.cycle_phases.length > 0 ? d.cycle_phases.join("/") : "—"}
        />
        <Chip
          k="Rotation"
          v={d.rotation_quadrant ? QUADRANT_LABEL[d.rotation_quadrant] : d.nse_sector ? "—" : "n/a"}
          tone={
            d.rotation_quadrant === "leading" || d.rotation_quadrant === "improving"
              ? "1"
              : d.rotation_quadrant
                ? "-1"
                : null
          }
        />
        <Chip
          k="Next results"
          v={d.next_board_meeting_date ? d.next_board_meeting_date.slice(5) : "—"}
        />
        <Chip
          k="Insider 90d"
          v={
            d.insider_net_value_90d != null
              ? `${parseFloat(d.insider_net_value_90d) >= 0 ? "+" : ""}₹${fmtCr(
                  String(parseFloat(d.insider_net_value_90d) / 1e7)
                )}Cr`
              : "—"
          }
          tone={d.insider_net_value_90d}
        />
        <Chip
          k="Mcap Δ"
          v={d.mcap_divergence_pct != null ? `${parseFloat(d.mcap_divergence_pct).toFixed(1)}%` : "—"}
        />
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
      <div className="text-xs font-semibold text-muted">{k}</div>
      <div className={`font-data text-[12px] font-semibold ${tone ? changeClass(tone) : ""}`}>{v}</div>
    </div>
  );
}

function PeersTable({ rows }: { rows: PeerRow[] }) {
  return (
    <section className="overflow-hidden ui-surface">
      <div className="border-b border-border px-3 py-2 text-xs font-semibold text-secondary">
        Peers (same industry, by mcap)
      </div>
      <div className="overflow-x-auto">
        <table className="w-full font-data text-[12px]">
          <thead>
            <tr className="text-xs text-muted">
              <th className="px-3 py-1.5 text-left font-normal">Symbol</th>
              <th className="px-3 py-1.5 text-right font-normal">Price</th>
              <th className="px-3 py-1.5 text-right font-normal">Chg %</th>
              <th className="px-3 py-1.5 text-right font-normal">Mcap Cr</th>
              <th className="px-3 py-1.5 text-right font-normal">P/E</th>
              <th className="px-3 py-1.5 text-right font-normal">RS</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.symbol} className="border-t border-border">
                <td className="px-3 py-1.5">
                  <StockLink
                    symbol={p.symbol}
                    className="font-semibold hover:text-accent hover:underline"
                  />
                  <span className="ml-1.5 hidden text-xs text-muted sm:inline">{p.name}</span>
                </td>
                <td className="px-3 py-1.5 text-right">{fmtPrice(p.close)}</td>
                <td className={`px-3 py-1.5 text-right ${changeClass(p.change_pct)}`}>{fmtPct(p.change_pct)}</td>
                <td className="px-3 py-1.5 text-right text-secondary">
                  {p.market_cap_cr != null ? parseFloat(p.market_cap_cr).toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "—"}
                </td>
                <td className="px-3 py-1.5 text-right text-secondary">{p.trailing_pe != null ? parseFloat(p.trailing_pe).toFixed(1) : "—"}</td>
                <td className="px-3 py-1.5 text-right text-secondary">{p.rs_rating ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function InsiderActivityCard({ rows, clusterCount }: { rows: InsiderTrade[]; clusterCount: number }) {
  return (
    <section className="ui-surface p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-secondary">
          Insider activity · SEBI PIT Reg. 7
        </h2>
        {clusterCount >= 3 && (
          <span
            className="rounded-md px-2 py-0.5 font-data text-xs font-semibold text-up"
            title="3+ distinct insiders on genuine open-market purchases within 15 days — Lakonishok & Lee 2001: predicts ~2x the abnormal return of a single buyer"
          >
            {clusterCount} insiders buying · last 15d
          </span>
        )}
      </div>
      <ul className="mt-2 space-y-1.5 font-data text-[12px]">
        {rows.map((r, i) => {
          const isBuy = r.transaction_type === "Buy";
          const isSell = r.transaction_type === "Sell";
          const valueCr = r.security_value != null ? parseFloat(r.security_value) / 1e7 : null;
          return (
            <li key={`${r.acquirer_name}-${r.intimation_date}-${i}`} className="flex items-baseline gap-2">
              <span className="w-20 shrink-0 whitespace-nowrap font-data text-xs text-muted">{r.intimation_date}</span>
              <span
                className={`w-14 shrink-0 text-xs font-semibold ${
                  isBuy ? "text-up" : isSell ? "text-down" : "text-muted"
                }`}
              >
                {r.transaction_type ?? "—"}
              </span>
              <span className="min-w-0 flex-1 truncate text-secondary" title={r.acquirer_name}>
                {r.acquirer_name}
              </span>
              <span className="hidden shrink-0 text-xs text-muted sm:inline">{r.person_category ?? "—"}</span>
              <span className="w-20 shrink-0 text-right">
                {valueCr != null ? `₹${valueCr.toFixed(valueCr >= 10 ? 1 : 2)}Cr` : "—"}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RsLinePanel({
  series,
  indexCode,
  sessions,
  onIndexChange,
  onSessionsChange,
  sectorHint,
}: {
  series: RsLineResponse;
  indexCode: string;
  sessions: number;
  onIndexChange: (code: string) => void;
  onSessionsChange: (n: number) => void;
  sectorHint: string | null;
}) {
  const pts = series.points;
  const stock = pts.map((p) => parseFloat(p.stock_rebased));
  const index = pts.map((p) => parseFloat(p.index_rebased));
  const lo = Math.min(...stock, ...index);
  const hi = Math.max(...stock, ...index);
  const span = hi - lo || 1;
  const w = 640;
  const h = 100;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const yAt = (v: number) => h - ((v - lo) / span) * (h - 10) - 5;
  const xAt = (i: number) => (i / Math.max(pts.length - 1, 1)) * w;
  const line = (vals: number[]) =>
    vals
      .map((v, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`)
      .join(" ");
  const area = (vals: number[]) => {
    if (vals.length < 2) return "";
    const top = vals
      .map((v, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`)
      .join(" ");
    return `${top} L${xAt(vals.length - 1).toFixed(1)},${h} L0,${h} Z`;
  };

  const options =
    series.indices.length > 0
      ? series.indices
      : [{ code: series.index_code, name: series.index_name || series.index_code }];

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const el = svgRef.current;
    if (!el || pts.length < 2) return;
    const rect = el.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * w;
    const i = Math.round((x / w) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  }

  const hiPt = hover != null ? pts[hover] : null;
  const stockLast = stock[stock.length - 1];
  const indexLast = index[index.length - 1];
  const stockNow = hiPt ? parseFloat(hiPt.stock_rebased) : stockLast;
  const indexNow = hiPt ? parseFloat(hiPt.index_rebased) : indexLast;
  const rsNow = hiPt
    ? (parseFloat(hiPt.ratio) / parseFloat(pts[0].ratio)) * 100
    : (parseFloat(pts[pts.length - 1].ratio) / parseFloat(pts[0].ratio)) * 100;

  return (
    <section className="ui-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xs font-semibold text-secondary">
            Relative performance
          </h2>
          <label className="flex items-center gap-1 text-xs font-semibold text-muted">
            vs
            <select
              className="rounded-lg border border-border bg-raised px-2 py-1 font-data text-xs font-normal text-primary"
              value={indexCode}
              onChange={(e) => onIndexChange(e.target.value)}
            >
              {options.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.name || o.code}
                </option>
              ))}
            </select>
          </label>
          <div className="flex overflow-hidden rounded border border-border" role="group" aria-label="Window">
            {RS_WINDOWS.map((wopt) => (
              <button
                key={wopt.sessions}
                type="button"
                className={`px-2 py-0.5 font-data text-xs ${
                  sessions === wopt.sessions
                    ? "bg-page text-primary"
                    : "bg-surface text-muted hover:text-primary"
                }`}
                onClick={() => onSessionsChange(wopt.sessions)}
              >
                {wopt.label}
              </button>
            ))}
          </div>
        </div>
        <span className="text-xs font-semibold text-muted">
          {series.rising == null ? "—" : series.rising ? "RS rising · 21d" : "RS flat/down · 21d"}
          {sectorHint ? ` · default ${series.index_code}` : ""} · rebased 100
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1 font-data">
        <span className="text-xs text-muted">
          {hiPt ? hiPt.date : (pts[pts.length - 1]?.date ?? "—")}
        </span>
        <span className="text-[13px] font-semibold" style={{ color: "var(--series-focus)" }}>
          <span className="mr-1.5 text-xs font-normal text-muted">
            {series.symbol}
          </span>
          {stockNow.toFixed(1)}
        </span>
        <span className="text-[13px] font-semibold text-secondary">
          <span className="mr-1.5 text-xs font-normal text-muted">
            {series.index_code}
          </span>
          {indexNow.toFixed(1)}
        </span>
        <span className="text-[13px] font-semibold" style={{ color: "var(--series-rs)" }}>
          <span className="mr-1.5 text-xs font-normal text-muted">RS</span>
          {rsNow.toFixed(1)}
        </span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${w} ${h}`}
        className="mt-1.5 h-24 w-full cursor-crosshair"
        preserveAspectRatio="none"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <path d={area(stock)} fill="var(--series-focus)" fillOpacity={0.08} stroke="none" />
        <path
          d={line(index)}
          fill="none"
          stroke="var(--series-bench)"
          strokeWidth="1.75"
          strokeDasharray="4 3"
        />
        <path d={line(stock)} fill="none" stroke="var(--series-focus)" strokeWidth="2.25" />
        {hover != null && (
          <>
            <line
              x1={xAt(hover)}
              x2={xAt(hover)}
              y1={0}
              y2={h}
              stroke="var(--series-crosshair)"
              strokeWidth="1"
            />
            <circle cx={xAt(hover)} cy={yAt(stock[hover])} r="3.5" fill="var(--series-focus)" />
            <circle cx={xAt(hover)} cy={yAt(index[hover])} r="3" fill="var(--series-bench)" />
          </>
        )}
      </svg>
      <div className="mt-1.5 flex flex-wrap gap-4 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5 normal-case tracking-normal">
          <span className="inline-block h-0.5 w-3.5 rounded-sm bg-series-focus" />
          {series.symbol} (adj)
        </span>
        <span className="inline-flex items-center gap-1.5 normal-case tracking-normal">
          <span
            className="inline-block h-px w-3.5 border-t border-dashed"
            style={{ borderColor: "var(--series-bench)" }}
          />
          {series.index_name || series.index_code}
        </span>
        <span className="normal-case tracking-normal text-muted">{pts.length} sessions</span>
      </div>
    </section>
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
      <section className="ui-surface px-3 py-4 text-[13px] text-muted">
        {title}: no statement periods yet.
      </section>
    );
  }
  return (
    <section className="overflow-hidden ui-surface">
      <div className="border-b border-border px-3 py-2 text-xs font-semibold text-secondary">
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
    <section className="ui-surface p-3">
      <h3 className="text-xs font-semibold text-secondary">{title}</h3>
      <div className="mt-2 grid grid-cols-3 gap-1">
        <Mini k="1Y" v={box?.y1 ?? null} pct />
        <Mini k="3Y" v={box?.y3 ?? null} pct />
        <Mini k="5Y" v={box?.y5 ?? null} pct />
      </div>
      {extra}
    </section>
  );
}

/** `pct`: show as a percentage. CAGR values arrive as fractions (0.12) and
 * are scaled ×100; ROE/ROCE arrive already in percent (8.9), so pass
 * `alreadyPct` — scaling those again showed RELIANCE's ROE as +893%. */
function Mini({ k, v, pct, alreadyPct }: { k: string; v: string | null; pct?: boolean; alreadyPct?: boolean }) {
  if (v == null) {
    return (
      <div className="rounded-md bg-page px-2 py-1.5">
        <div className="text-xs font-semibold text-muted">{k}</div>
        <div className="font-data text-[12px]">—</div>
      </div>
    );
  }
  const n = parseFloat(v);
  const asPct = alreadyPct ? n : n * 100;
  const shown = pct ? fmtPct(asPct) : n.toFixed(2);
  return (
    <div className="rounded-md bg-page px-2 py-1.5">
      <div className="text-xs font-semibold text-muted">{k}</div>
      <div className={`font-data text-[12px] font-semibold ${pct ? changeClass(asPct) : ""}`}>{shown}</div>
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
