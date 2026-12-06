"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { heatBg } from "@/lib/heat";
import Link from "next/link";
import { BurstMonitor } from "@/components/market/BurstMonitor";
import { Shortlist } from "@/components/market/Shortlist";
import { InternalsStrip } from "@/components/market/InternalsStrip";
import { FlowArea, MoveBar, RotationScatter, TickNum } from "@/components/market/DeskViz";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { DeskLoader } from "@/components/ui/DeskLoader";
import type { LoadState } from "@/components/ui/SectionState";
import {
  api,
  type BurstMonitor as BurstMonitorData,
  type Shortlist as ShortlistData,
  type DataHealth,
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
import { useShariah } from "@/lib/shariah";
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
  const [bursts, setBursts] = useState<BurstMonitorData | null>(null);
  const [shortlist, setShortlist] = useState<ShortlistData | null>(null);
  const [shortlistState, setShortlistState] = useState<LoadState>("loading");
  const [burstState, setBurstState] = useState<LoadState>("loading");
  const [health, setHealth] = useState<DataHealth | null>(null);
  const [asof, setAsof] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadShortlist = useCallback(() => {
    setShortlistState("loading");
    return api
      .shortlist()
      .then((d) => {
        setShortlist(d);
        setShortlistState("ok");
      })
      .catch(() => {
        setShortlist(null);
        setShortlistState("error");
      });
  }, []);

  const loadBursts = useCallback(() => {
    setBurstState("loading");
    return api
      .burstMonitor({ sessions: 30 })
      .then((d) => {
        setBursts(d);
        setBurstState("ok");
      })
      .catch(() => {
        setBursts(null);
        setBurstState("error");
      });
  }, []);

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
      loadBursts(),
      loadShortlist(),
      api.dataHealth().then(setHealth).catch(() => setHealth(null)),
      api.internals({ universe: "nifty500", sessions: 63 }).then((r) => {
        setInternals(r);
      }).catch(() => setInternals(null)),
    ];

    await Promise.allSettled(jobs);
    setLoading(false);
  }, [loadBursts, loadShortlist]);

  useEffect(() => {
    void load();
  }, [load]);

  const shariah = useShariah();
  // With the Shariah filter on, drop names that fail it from the stock lists.
  const notables = useMemo(
    () => [...gainers, ...losers].filter((m) => shariah.allowed(m.symbol)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gainers, losers, shariah.settings, shariah.statuses],
  );
  const shownDeals = deals.filter((d) => shariah.allowed(d.symbol));
  const shownShortlist = useMemo(
    () =>
      shortlist && {
        ...shortlist,
        ready: shortlist.ready.filter((r) => shariah.allowed(r.symbol)),
        moving: shortlist.moving.filter((r) => shariah.allowed(r.symbol)),
        late: shortlist.late.filter((r) => shariah.allowed(r.symbol)),
      },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shortlist, shariah.settings, shariah.statuses],
  );
  const shownBursts = useMemo(
    () =>
      bursts && {
        ...bursts,
        industries: bursts.industries.map((r) => ({
          ...r,
          symbols: r.symbols.filter((s) => shariah.allowed(s)),
        })),
      },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bursts, shariah.settings, shariah.statuses],
  );
  const today = ymdLocal(new Date());
  const nextLater = earnLater[0];

  return (
    <AppShell dense fill>
      <h1 className="sr-only">Market dashboard</h1>
      {error && (
        <p className="ui-feedback mb-2 text-down" data-tone="error">{error}</p>
      )}
      {loading && !asof && indices.length === 0 && industries.length === 0 && !flowToday && (
        <DeskLoader label="Loading cockpit" />
      )}

      {(asof || indices.length > 0 || industries.length > 0 || flowToday) && (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {earnNear.length === 0 && nextLater && (
            <p className="font-data text-xs text-muted">Next filings {fmtDateShort(nextLater.broadcast_date)}</p>
          )}

          {health && health.problems.length > 0 && (
            <section className="ui-surface shrink-0 border-l-2 border-down px-3 py-2 text-[12px]" role="alert">
              <h2 className="font-semibold text-down">
                Data problem: {health.problems.length} source{health.problems.length > 1 ? "s" : ""} went quiet
              </h2>
              <ul className="mt-1 space-y-0.5 text-secondary">
                {health.problems.map((p) => (
                  <li key={p.key}>
                    <span className="font-medium text-primary">{p.label}</span>: {p.message}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <BurstMonitor data={shownBursts} state={burstState} onRetry={() => void loadBursts()} />
          <Shortlist data={shownShortlist} state={shortlistState} onRetry={() => void loadShortlist()} />

          <div className="grid shrink-0 gap-2 lg:grid-cols-2">
            <div className="min-h-0 [&_section]:h-full">
              <InternalsStrip compact data={internals} waiting={loading && internals == null} />
            </div>
            <FlowsCard today={flowToday} series={flowSeries} />
          </div>

          {indices.length > 0 && (
            <div className="ui-surface grid shrink-0 grid-cols-2 gap-px overflow-hidden bg-border sm:grid-cols-4 lg:grid-cols-8">
              {indices.map((r) => (
                <Link
                  key={r.code}
                  href={q("/indices", { code: r.code })}
                  className="bg-surface px-3 py-2 transition-colors hover:bg-hover"
                >
                  <div className="truncate text-[12px] tracking-tight">{r.name}</div>
                  <div className="font-data text-xs tabular-nums text-muted">{fmtPrice(r.close)}</div>
                  <div className={`font-data text-[15px] font-semibold tabular-nums ${changeClass(r.change_pct)}`}>
                    {fmtPct(r.change_pct)}
                  </div>
                </Link>
              ))}
            </div>
          )}

          {shownDeals.length > 0 && (
            <section className="ui-surface shrink-0 overflow-hidden">
              <div className="flex items-baseline justify-between border-b border-border px-3 py-1.5">
                <h2 className="text-[12px] font-medium text-muted">Block / bulk · net ₹Cr</h2>
                <Link href="/deals" className="text-xs text-muted hover:text-primary">
                  All
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4 lg:grid-cols-8">
                {shownDeals.map((d) => (
                  <div key={d.symbol} className="bg-surface px-3 py-1.5">
                    <StockLink symbol={d.symbol} className="font-data text-[13px] font-semibold hover:underline" />
                    <div className={`font-data text-[14px] font-semibold tabular-nums ${d.net >= 0 ? "text-up" : "text-down"}`}>
                      {d.net >= 0 ? "+" : ""}
                      {d.net.toFixed(0)}
                    </div>
                    {d.prints > 1 && <div className="text-xs text-muted">{d.prints} prints</div>}
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-3">
            <div className="flex h-full min-h-0 flex-col gap-2">
              <Widget title="Industry heat" href="/industries" hrefLabel="All industries" scrollCue>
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
                        className="flex min-h-[3.25rem] flex-col justify-between gap-1 rounded-lg px-2.5 py-2 hover:opacity-90"
                        style={{ background: heatBg(med) }}
                      >
                        <span className="line-clamp-2 text-xs font-medium leading-tight text-primary">
                          {row.industry}
                        </span>
                        <span className="font-data text-[13px] font-semibold tabular-nums text-primary">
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

            <Widget title="Sectors today" href="/sectors" hrefLabel="All sectors">
              <div className="grid min-h-0 grid-cols-2 content-start gap-1 sm:grid-cols-3">
                {sectors.map((r) => {
                  const pct = parseFloat(r.chg_1d_pct ?? "0") || 0;
                  return (
                    <Link
                      key={r.sector}
                      href={q("/sectors", { name: r.sector })}
                      className="flex min-h-[3.75rem] flex-col justify-between gap-1 rounded-lg px-2.5 py-2 hover:opacity-90"
                      style={{ background: heatBg(pct) }}
                    >
                      <span className="line-clamp-2 text-xs font-medium leading-tight text-primary">{r.sector}</span>
                      <span className="font-data text-[14px] font-semibold tabular-nums text-primary">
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

function q(path: string, params: Record<string, string | undefined>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) s.set(k, v);
  }
  const qs = s.toString();
  return qs ? `${path}?${qs}` : path;
}

function Widget({
  title,
  children,
  href,
  hrefLabel = "View all",
  scrollCue = false,
}: {
  title: string;
  children: ReactNode;
  href?: string;
  hrefLabel?: string;
  /** Fade the bottom edge so clipped content reads as "scroll for more". */
  scrollCue?: boolean;
}) {
  return (
    <section className="ui-surface flex h-full min-h-0 flex-1 flex-col px-3 py-3">
      <div className="mb-2 flex shrink-0 items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-primary">{title}</h2>
        {href && (
          <Link href={href} className="text-xs font-medium text-accent hover:underline">
            {hrefLabel} →
          </Link>
        )}
      </div>
      <div
        className={`flex min-h-0 flex-1 flex-col overflow-auto ${
          scrollCue ? "pb-4 [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]" : ""
        }`}
      >
        {children}
      </div>
    </section>
  );
}

function FlowsCard({ today, series }: { today: FiiDay | null; series: FiiDay[] }) {
  if (!today && series.length < 2) return null;
  return (
    <Link
      href="/flows"
      className="ui-surface flex h-full min-h-0 flex-col justify-between px-3 py-2 transition-colors hover:bg-hover"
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
      {today?.provisional && <span className="font-data text-xs text-muted">provisional</span>}
    </Link>
  );
}

function EarningsRail({ rows, today }: { rows: EarningsEvent[]; today: string }) {
  const filed = rows.filter((e) => e.broadcast_date === today);
  const upcoming = rows.filter((e) => e.broadcast_date > today);
  const show = filed.length ? filed : upcoming;
  return (
    <section className="shrink-0 ui-surface px-3 py-2">
      <div className="mb-1 flex items-baseline justify-between">
        <h2 className="text-[12px] font-medium text-muted">{filed.length ? "Filed today" : "Filings · 7d"}</h2>
        <Link href="/earnings" className="text-xs text-muted hover:text-primary">
          Calendar
        </Link>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {show.slice(0, 16).map((e) => (
          <span key={`${e.symbol}-${e.period_end}`} className="inline-flex items-baseline gap-1 text-[13px]">
            <StockLink symbol={e.symbol} className="font-data text-[13px] font-semibold hover:underline" />
            {e.quality ? <span className="capitalize text-muted">{e.quality}</span> : null}
            {e.broadcast_date !== today && (
              <span className="font-data text-xs text-muted">{fmtDateShort(e.broadcast_date)}</span>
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
      <div className="truncate text-xs text-muted">{m.name}</div>
    </div>
  );
}
