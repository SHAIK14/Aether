"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { InternalsStrip } from "@/components/market/InternalsStrip";
import { FlowArea, MoveBar, RotationScatter, TickNum } from "@/components/market/DeskViz";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { DeskLoader } from "@/components/ui/DeskLoader";
import {
  api,
  type DealRow,
  type EarningsEvent,
  type FiiDay,
  type IndexTapeRow,
  type IndustryDay,
  type IndustryDayStock,
  type InternalsResponse,
  type SectorOverviewRow,
  type SectorRotation,
} from "@/lib/api";
import { ymdLocal } from "@/lib/earnings";
import { changeClass, fmtDateShort, fmtPct, fmtPrice } from "@/lib/format";

function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return ymdLocal(dt);
}

type DealNet = { symbol: string; net: number; prints: number };

function rollDeals(rows: DealRow[]): DealNet[] {
  const map = new Map<string, DealNet>();
  for (const r of rows) {
    const cr = parseFloat(r.value_cr) || 0;
    const signed = r.side.toLowerCase() === "sell" ? -cr : cr;
    const cur = map.get(r.symbol) ?? { symbol: r.symbol, net: 0, prints: 0 };
    cur.net += signed;
    cur.prints += 1;
    map.set(r.symbol, cur);
  }
  return [...map.values()].sort((a, b) => Math.abs(b.net) - Math.abs(a.net)).slice(0, 8);
}

export default function DashboardPage() {
  const [industries, setIndustries] = useState<IndustryDay[]>([]);
  const [gainers, setGainers] = useState<IndustryDayStock[]>([]);
  const [losers, setLosers] = useState<IndustryDayStock[]>([]);
  const [earnNear, setEarnNear] = useState<EarningsEvent[]>([]);
  const [earnLater, setEarnLater] = useState<EarningsEvent[]>([]);
  const [deals, setDeals] = useState<DealNet[]>([]);
  const [flowToday, setFlowToday] = useState<FiiDay | null>(null);
  const [flowSeries, setFlowSeries] = useState<FiiDay[]>([]);
  const [indices, setIndices] = useState<IndexTapeRow[]>([]);
  const [sectors, setSectors] = useState<SectorOverviewRow[]>([]);
  const [rotation, setRotation] = useState<SectorRotation[]>([]);
  const [internals, setInternals] = useState<InternalsResponse | null>(null);
  const [asof, setAsof] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const today = ymdLocal(new Date());
    const nearTo = addDays(today, 7);
    const laterTo = addDays(today, 45);

    const jobs: Promise<unknown>[] = [
      api
        .industryDay({
          window: "1d",
          minPct: 5,
          rankBy: "hot",
          minStocks: 3,
          limit: 16,
          top: 8,
          minTradedValueCr: 0,
          minMarketCapCr: 1000,
        })
        .then((day) => {
          setAsof(day.trading_date);
          setIndustries(day.industries);
          setGainers((day.overall_gainers ?? []).slice(0, 8));
          setLosers((day.overall_losers ?? []).slice(0, 4));
        })
        .catch(() => {
          setError("Could not reach Aether API. Is uvicorn on 8001?");
        }),
      api.earningsCalendar({ from: today, to: laterTo }).then((cal) => {
        const events = cal?.events ?? [];
        setEarnNear(events.filter((e) => e.broadcast_date <= nearTo));
        setEarnLater(events.filter((e) => e.broadcast_date > nearTo));
      }).catch(() => {}),
      api.indices({ kind: "broad", window: "1d" }).then((tape) => {
        setIndices((tape?.rows ?? []).slice(0, 8));
        if (tape?.asof) setAsof((prev) => prev ?? tape.asof);
      }).catch(() => {}),
      api.deals({ hideHft: true }).then((dealBook) => {
        const dealRows = dealBook?.rows ?? [];
        const scoped = dealRows.some((r) => r.in_universe) ? dealRows.filter((r) => r.in_universe) : dealRows;
        setDeals(rollDeals(scoped));
      }).catch(() => {}),
      api.flows(63).then((flows) => {
        setFlowToday(flows?.today ?? null);
        setFlowSeries(flows?.series ?? []);
      }).catch(() => {}),
      api.sectorOverview({ level: "sector" }).then((overview) => {
        const ranked = [...(overview?.sectors ?? [])].sort((a, b) => {
          return parseFloat(b.chg_1d_pct ?? "-999") - parseFloat(a.chg_1d_pct ?? "-999");
        });
        setSectors(ranked.slice(0, 12));
      }).catch(() => {}),
      api.sectorRotation({ windowSessions: 60, level: "sector" }).then((rot) => {
        setRotation(rot?.sectors ?? []);
      }).catch(() => {}),
      api.internals({ universe: "nifty500", sessions: 63 }).then((r) => {
        setInternals(r);
      }).catch(() => setInternals(null)),
    ];

    await Promise.allSettled(jobs);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const notables = useMemo(() => [...gainers, ...losers], [gainers, losers]);
  const today = ymdLocal(new Date());
  const nextLater = earnLater[0];

  return (
    <AppShell dense fill>
      {error && (
        <p className="mb-2 rounded-md border border-border px-3 py-2 text-sm text-down">{error}</p>
      )}
      {loading && !asof && indices.length === 0 && industries.length === 0 && !flowToday && (
        <DeskLoader label="Loading cockpit" />
      )}

      {(asof || indices.length > 0 || industries.length > 0 || flowToday) && (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {earnNear.length === 0 && nextLater && (
            <p className="font-data text-[11px] text-muted">Next filings {fmtDateShort(nextLater.broadcast_date)}</p>
          )}

          <div className="grid shrink-0 gap-2 lg:grid-cols-2">
            <div className="min-h-0 [&_section]:h-full">
              <InternalsStrip compact data={internals} waiting={loading && internals == null} />
            </div>
            <FlowsCard today={flowToday} series={flowSeries} />
          </div>

          {indices.length > 0 && (
            <div className="grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4 lg:grid-cols-8">
              {indices.map((r) => (
                <Link
                  key={r.code}
                  href={q("/indices", { code: r.code })}
                  className="bg-surface px-3 py-1.5 hover:bg-hover"
                >
                  <div className="truncate text-[12px] tracking-tight">{r.name}</div>
                  <div className="font-data text-[11px] tabular-nums text-muted">{fmtPrice(r.close)}</div>
                  <div className={`font-data text-[15px] font-semibold tabular-nums ${changeClass(r.change_pct)}`}>
                    {fmtPct(r.change_pct)}
                  </div>
                </Link>
              ))}
            </div>
          )}

          {deals.length > 0 && (
            <section className="shrink-0 overflow-hidden rounded-xl border border-border bg-surface">
              <div className="flex items-baseline justify-between border-b border-border px-3 py-1.5">
                <h2 className="text-[12px] font-medium text-muted">Block / bulk · net ₹Cr</h2>
                <Link href="/deals" className="text-[11px] text-muted hover:text-primary">
                  All
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4 lg:grid-cols-8">
                {deals.map((d) => (
                  <div key={d.symbol} className="bg-surface px-3 py-1.5">
                    <StockLink symbol={d.symbol} className="font-data text-[13px] font-semibold hover:underline" />
                    <div className={`font-data text-[14px] font-semibold tabular-nums ${d.net >= 0 ? "text-up" : "text-down"}`}>
                      {d.net >= 0 ? "+" : ""}
                      {d.net.toFixed(0)}
                    </div>
                    {d.prints > 1 && <div className="text-[10px] text-muted">{d.prints} prints</div>}
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-3">
            <div className="flex h-full min-h-0 flex-col gap-2">
              <Widget title="Industry heat">
                {industries.length === 0 ? (
                  <p className="text-[12px] text-muted">No industries match the current filters.</p>
                ) : (
                <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-1">
                  {industries.map((row) => {
                    const med = parseFloat(row.median_change_pct) || 0;
                    return (
                      <Link
                        key={row.industry}
                        href={q("/industries", { industry: row.industry })}
                        className="flex min-h-[3.25rem] flex-col justify-between rounded-lg px-2 py-1.5 hover:opacity-90"
                        style={{ background: wash(med) }}
                      >
                        <span className="line-clamp-2 text-[12px] font-medium leading-tight tracking-tight">
                          {row.industry}
                        </span>
                        <span className={`font-data text-[13px] font-semibold tabular-nums ${changeClass(row.median_change_pct)}`}>
                          {fmtPct(row.median_change_pct)}
                        </span>
                      </Link>
                    );
                  })}
                </div>
                )}
              </Widget>
              {notables.length > 0 && (
                <Widget title="Liquid movers · ₹1,000 Cr+">
                  <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-x-3 gap-y-1">
                    {notables.map((m) => (
                      <NotableTile key={m.symbol} m={m} />
                    ))}
                  </div>
                </Widget>
              )}
            </div>

            <Widget title="Sectors today">
              <div className="grid min-h-0 flex-1 grid-cols-2 gap-1 sm:grid-cols-3">
                {sectors.map((r) => {
                  const pct = parseFloat(r.chg_1d_pct ?? "0") || 0;
                  return (
                    <Link
                      key={r.sector}
                      href={q("/sectors", { name: r.sector })}
                      className="flex min-h-[4.5rem] flex-col justify-between rounded-lg px-2 py-1.5 hover:opacity-90"
                      style={{ background: wash(pct) }}
                    >
                      <span className="line-clamp-2 text-[12px] font-medium leading-tight tracking-tight">{r.sector}</span>
                      <span className={`font-data text-[14px] font-semibold tabular-nums ${changeClass(r.chg_1d_pct)}`}>
                        {fmtPct(r.chg_1d_pct)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </Widget>

            {rotation.length > 0 && (
              <Widget title="Rotation · RS">
                <RotationScatter rows={rotation} />
              </Widget>
            )}
          </div>

          {earnNear.length > 0 && <EarningsRail rows={earnNear} today={today} />}
        </div>
      )}
    </AppShell>
  );
}

function wash(pct: number): string {
  const t = Math.min(0.42, Math.abs(pct) / 8);
  const ink = pct >= 0 ? "var(--up)" : "var(--down)";
  return `color-mix(in srgb, ${ink} ${t * 100}%, var(--bg-surface))`;
}

function q(path: string, params: Record<string, string | undefined>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) s.set(k, v);
  }
  const qs = s.toString();
  return qs ? `${path}?${qs}` : path;
}

function Widget({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex h-full min-h-0 flex-1 flex-col rounded-xl border border-border bg-surface px-3 py-2.5">
      <h2 className="mb-1.5 shrink-0 text-[12px] font-medium text-muted">{title}</h2>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">{children}</div>
    </section>
  );
}

function FlowsCard({ today, series }: { today: FiiDay | null; series: FiiDay[] }) {
  if (!today && series.length < 2) return null;
  return (
    <Link
      href="/flows"
      className="flex h-full min-h-0 flex-col justify-between rounded-xl border border-border bg-surface px-3 py-2 hover:bg-hover"
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="text-[12px] font-medium text-muted">FII</div>
          <div className={`font-data text-[18px] font-semibold tabular-nums ${tone(num(today?.fii_net_cr ?? null))}`}>
            <TickNum value={fmtCr(today?.fii_net_cr ?? null)} />
          </div>
        </div>
        <div>
          <div className="text-[12px] font-medium text-muted">DII</div>
          <div className={`font-data text-[18px] font-semibold tabular-nums ${tone(num(today?.dii_net_cr ?? null))}`}>
            <TickNum value={fmtCr(today?.dii_net_cr ?? null)} />
          </div>
        </div>
      </div>
      {series.length > 2 && (
        <div className="mt-1 grid grid-cols-2 gap-3">
          <FlowArea series={series} field="fii_net_cr" />
          <FlowArea series={series} field="dii_net_cr" />
        </div>
      )}
      {today?.provisional && <span className="font-data text-[10px] text-muted">provisional</span>}
    </Link>
  );
}

function EarningsRail({ rows, today }: { rows: EarningsEvent[]; today: string }) {
  const filed = rows.filter((e) => e.broadcast_date === today);
  const upcoming = rows.filter((e) => e.broadcast_date > today);
  const show = filed.length ? filed : upcoming;
  return (
    <section className="shrink-0 rounded-xl border border-border bg-surface px-3 py-2">
      <div className="mb-1 flex items-baseline justify-between">
        <h2 className="text-[12px] font-medium text-muted">{filed.length ? "Filed today" : "Filings · 7d"}</h2>
        <Link href="/earnings" className="text-[11px] text-muted hover:text-primary">
          Calendar
        </Link>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {show.slice(0, 16).map((e) => (
          <span key={`${e.symbol}-${e.period_end}`} className="inline-flex items-baseline gap-1 text-[13px]">
            <StockLink symbol={e.symbol} className="font-data text-[13px] font-semibold hover:underline" />
            {e.quality ? <span className="capitalize text-muted">{e.quality}</span> : null}
            {e.broadcast_date !== today && (
              <span className="font-data text-[11px] text-muted">{fmtDateShort(e.broadcast_date)}</span>
            )}
          </span>
        ))}
      </div>
    </section>
  );
}

function num(raw: string | null): number | null {
  if (raw == null || raw === "") return null;
  const n = parseFloat(raw);
  return Number.isNaN(n) ? null : n;
}

function fmtCr(raw: string | null): string {
  const n = num(raw);
  if (n == null) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(0)} Cr`;
}

function tone(n: number | null): string {
  if (n == null || n === 0) return "text-primary";
  return n > 0 ? "text-up" : "text-down";
}

function NotableTile({ m }: { m: IndustryDayStock }) {
  const pct = parseFloat(m.change_pct) || 0;
  const up = pct >= 0;
  return (
    <div className="min-w-0 py-0.5">
      <div className="flex items-baseline justify-between gap-1">
        <StockLink symbol={m.symbol} className="font-data text-[13px] font-bold hover:underline" />
        <span className={`font-data text-[13px] font-semibold tabular-nums ${up ? "text-up" : "text-down"}`}>
          {fmtPct(m.change_pct)}
        </span>
      </div>
      <MoveBar pct={pct} />
      <div className="truncate text-[11px] text-muted">{m.name}</div>
    </div>
  );
}
