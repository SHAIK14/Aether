"use client";

/** Today: the session on one screen, top to bottom in the order a trader asks.
 * What happened (brief, indices, breadth, flows) → what to look at (today's action lists,
 * the tested shortlist, where 4% movers cluster) → what is coming (results this week).
 * Every list opens its stocks and every stock opens in the chart. */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BurstMonitor } from "@/components/market/BurstMonitor";
import { Shortlist } from "@/components/market/Shortlist";
import { Announcements, LatestCalls } from "@/components/market/TodayNews";
import { WatchlistsCard } from "@/components/market/WatchlistsCard";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { Card, Pill, SectionHead, Spark, StackedBar, StockListCard, signed, signTone } from "@/components/ui/kit";
import { SectionState, type LoadState } from "@/components/ui/SectionState";
import { StockListDrawer } from "@/components/ui/StockListDrawer";
import { api, type BurstMonitor as BurstMonitorData, type DataHealth, type EarningsEvent, type MarketToday, type ResultsSeason, type Shortlist as ShortlistData, type TodayList } from "@/lib/api";
import { ymdLocal } from "@/lib/earnings";
import { fmtDateShort } from "@/lib/format";
import { useShariah } from "@/lib/shariah";

const fmtLong = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const n = (v: number) => v.toLocaleString("en-IN");

function addDays(ymd: string, k: number): string {
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + k);
  return ymdLocal(d);
}

export default function TodayPage() {
  const [today, setToday] = useState<MarketToday | null>(null);
  const [todayState, setTodayState] = useState<LoadState>("loading");
  const [shortlist, setShortlist] = useState<ShortlistData | null>(null);
  const [shortlistState, setShortlistState] = useState<LoadState>("loading");
  const [bursts, setBursts] = useState<BurstMonitorData | null>(null);
  const [burstState, setBurstState] = useState<LoadState>("loading");
  const [health, setHealth] = useState<DataHealth | null>(null);
  const [earnings, setEarnings] = useState<EarningsEvent[]>([]);
  const [drawer, setDrawer] = useState<TodayList | null>(null);
  const [season, setSeason] = useState<ResultsSeason | null>(null);
  const shariah = useShariah();

  const loadToday = useCallback(() => {
    setTodayState("loading");
    return api
      .marketToday()
      .then((d) => (setToday(d), setTodayState("ok")))
      .catch(() => setTodayState("error"));
  }, []);
  const loadShortlist = useCallback(() => {
    setShortlistState("loading");
    return api
      .shortlist()
      .then((d) => (setShortlist(d), setShortlistState("ok")))
      .catch(() => (setShortlist(null), setShortlistState("error")));
  }, []);
  const loadBursts = useCallback(() => {
    setBurstState("loading");
    return api
      .burstMonitor({ sessions: 30 })
      .then((d) => (setBursts(d), setBurstState("ok")))
      .catch(() => (setBursts(null), setBurstState("error")));
  }, []);

  useEffect(() => {
    void loadToday();
    void loadShortlist();
    void loadBursts();
    api.dataHealth().then(setHealth).catch(() => setHealth(null));
    api.resultsSeason().then(setSeason).catch(() => setSeason(null));
    const d = ymdLocal(new Date());
    api
      .earningsCalendar({ from: d, to: addDays(d, 7) })
      .then((c) => setEarnings(c?.events ?? []))
      .catch(() => setEarnings([]));
  }, [loadToday, loadShortlist, loadBursts]);

  // With the Shariah filter on, names that fail it drop out of every list.
  const shownShortlist = useMemo(
    () => shortlist && { ...shortlist, ready: shortlist.ready.filter((r) => shariah.allowed(r.symbol)), moving: shortlist.moving.filter((r) => shariah.allowed(r.symbol)), late: shortlist.late.filter((r) => shariah.allowed(r.symbol)) },
    [shortlist, shariah],
  );
  const shownBursts = useMemo(() => bursts && { ...bursts, industries: bursts.industries.map((r) => ({ ...r, symbols: r.symbols.filter((s) => shariah.allowed(s)) })) }, [bursts, shariah]);

  return (
    <AppShell>
      <div className="mx-auto flex max-w-[1400px] flex-col gap-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="t-title text-primary">Today</h1>
            <p className="t-caption mt-1">{today ? `Data as of ${fmtLong(today.asof)} · ${n(today.counts.traded)} NSE stocks traded` : "The session on one screen."}</p>
          </div>
          <Link href="/market" className="t-label text-accent hover:underline">
            Full market read →
          </Link>
        </header>

        {health && health.problems.length > 0 && (
          <Card className="px-5 py-4">
            <div role="alert">
              <h2 className="t-label text-down">
                Data problem: {health.problems.length} source{health.problems.length > 1 ? "s" : ""} went quiet
              </h2>
              <ul className="t-caption mt-1">
                {health.problems.map((p) => (
                  <li key={p.key}>
                    <span className="text-primary">{p.label}</span>: {p.message}
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        )}

        {todayState !== "ok" || !today ? (
          <SectionState title="Today in brief" state={todayState} onRetry={() => void loadToday()} height="h-48" />
        ) : (
          <>
            <section className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
              <Brief t={today} />
              <WatchlistsCard />
            </section>

            <section className="flex flex-col gap-4">
              <SectionHead title="Indices" hint="Today's move, distance from the 52-week high, and whether it is above its 50-day and 200-day EMA." />
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 xl:grid-cols-8">
                {today.indices.map((i) => (
                  <IndexTile key={i.code} i={i} />
                ))}
              </div>
            </section>

            <section className="flex flex-col gap-4">
              <SectionHead title="Breadth and flows" hint="How many stocks took part, in which size bracket, whether institutions were selling, and who was buying." />
              <div className="grid gap-6 md:grid-cols-2 2xl:grid-cols-4">
                <AdvDec t={today} />
                <BySize t={today} />
                <Distribution t={today} />
                <Flows t={today} />
              </div>
            </section>

            <section className="flex flex-col gap-4">
              <SectionHead title="Today's action" hint="Stocks that did something today. Open any list in the chart and step through it with ↓." />
              <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
                {today.lists.map((l) => {
                  const rows = l.rows.filter((r) => shariah.allowed(r.symbol));
                  return (
                    <StockListCard
                      key={l.key}
                      title={l.title}
                      hint={l.hint}
                      total={l.count}
                      onSeeAll={() => setDrawer(l)}
                      rows={rows.map((r) => ({
                        symbol: r.symbol,
                        name: r.name,
                        value: signed(r.change_pct, 2, "%"),
                        valueTone: signTone(r.change_pct),
                        extra: r.show === "rvol" ? (r.rvol != null ? `${r.rvol.toFixed(1)}× vol` : "—") : r.rs_rating != null ? `RS ${r.rs_rating}` : "—",
                        line: `${signed(r.change_pct, 2, "%")}${r.rs_rating != null ? ` · RS ${r.rs_rating}` : ""}`,
                      }))}
                    />
                  );
                })}
              </div>
            </section>
          </>
        )}

        <Announcements />
        <LatestCalls />

        <section className="flex flex-col gap-4">
          <SectionHead title="Leaders to watch" hint="The tested shortlist, and where the 4% movers cluster by industry, with the story behind each move." />
          <Shortlist data={shownShortlist} state={shortlistState} onRetry={() => void loadShortlist()} />
          <BurstMonitor data={shownBursts} state={burstState} onRetry={() => void loadBursts()} />
        </section>

        {season?.quarter && <SeasonSnapshot s={season} />}
        {earnings.length > 0 && <ResultsWeek rows={earnings} />}
      </div>

      {drawer && <StockListDrawer title={drawer.title} note={drawer.hint} load={() => api.marketTodayList(drawer.key)} onClose={() => setDrawer(null)} />}
    </AppShell>
  );
}

/* --------------------------------------------------------------- pieces */

function Brief({ t }: { t: MarketToday }) {
  return (
    <Card className="p-6">
      <h2 className="t-heading text-primary">Today in brief</h2>
      <ul className="mt-4 flex flex-col gap-2.5">
        {t.brief.map((b) => (
          <li key={b} className="t-body flex gap-3 text-secondary">
            <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]" aria-hidden />
            <span>{b}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Flows({ t }: { t: MarketToday }) {
  const f = t.fii;
  if (!f) return <Card className="p-6"><p className="t-caption">No FII / DII figures yet.</p></Card>;
  const Row = ({ who, net, buy, sell }: { who: string; net: number; buy: number; sell: number }) => (
    <div className="flex items-start justify-between gap-4">
      <span className="t-label text-secondary">{who}</span>
      <div className="text-right">
        <div className={`num text-[17px] font-[650] ${net >= 0 ? "text-up" : "text-down"}`}>{signed(net, 0, "")} Cr</div>
        <div className="t-caption num">
          bought {n(Math.round(buy))} · sold {n(Math.round(sell))} Cr
        </div>
      </div>
    </div>
  );
  return (
    <Card className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="t-heading text-primary">FII / DII flows</h2>
        <p className="t-caption mt-0.5">Cash market, provisional · {fmtDateShort(f.date)}</p>
      </div>
      <Row who="FII / FPI" net={f.fii_net} buy={f.fii_buy} sell={f.fii_sell} />
      <Row who="DII" net={f.dii_net} buy={f.dii_buy} sell={f.dii_sell} />
      <p className="t-caption mt-auto">
        Month to date ({f.mtd_sessions} sessions): FII <span className={`num font-semibold ${f.mtd_fii >= 0 ? "text-up" : "text-down"}`}>{signed(f.mtd_fii, 0)} Cr</span> · DII{" "}
        <span className={`num font-semibold ${f.mtd_dii >= 0 ? "text-up" : "text-down"}`}>{signed(f.mtd_dii, 0)} Cr</span>.{" "}
        <Link href="/flows" className="hover:text-primary hover:underline">
          History →
        </Link>
      </p>
    </Card>
  );
}

function EmaDot({ on, label }: { on: boolean | null; label: string }) {
  if (on == null) return null;
  return (
    <span className={`num text-[11px] font-semibold ${on ? "text-up" : "text-down"}`} title={`${on ? "Above" : "Below"} its ${label === "50E" ? "50" : "200"}-day EMA`}>
      {on ? "▲" : "▼"} {label}
      <span className="sr-only"> {on ? "above" : "below"}</span>
    </span>
  );
}

function IndexTile({ i }: { i: MarketToday["indices"][number] }) {
  const vix = i.code === "INDIAVIX";
  return (
    <Link href={vix ? "/indices" : `/indices?code=${encodeURIComponent(i.code)}`} className="kit-card flex flex-col gap-1 p-4 transition-[box-shadow] duration-150 hover:shadow-[var(--shadow-border-hover)]">
      <span className="t-caption truncate text-secondary">{i.name}</span>
      <span className="flex items-baseline justify-between gap-2">
        <span className="num text-[17px] font-[650] text-primary">{i.close.toLocaleString("en-IN", { maximumFractionDigits: vix ? 2 : 0 })}</span>
        <span className={`num text-[13px] font-semibold ${i.change_pct >= 0 ? "text-up" : "text-down"}`}>{signed(i.change_pct, 2, "%")}</span>
      </span>
      <Spark values={i.spark} width={112} height={28} tone={vix ? "neutral" : undefined} label={`${i.name}, last 3 months`} />
      {vix ? (
        <span className="t-caption">Expected volatility, next 30 days</span>
      ) : (
        <>
          <span className="t-caption num whitespace-nowrap">{i.from_high != null ? `${Math.abs(i.from_high).toFixed(1)}% from high` : ""}</span>
          <span className="flex gap-2">
            <EmaDot on={i.above_ema50} label="50E" />
            <EmaDot on={i.above_ema200} label="200E" />
          </span>
        </>
      )}
    </Link>
  );
}

function Delta({ now, prev, goodUp = true }: { now: number; prev: number; goodUp?: boolean }) {
  const d = now - prev;
  if (!d) return <span className="num w-12 text-right text-[12px] text-muted">0</span>;
  const good = d > 0 === goodUp;
  return (
    <span className={`num w-12 text-right text-[12px] ${good ? "text-up" : "text-down"}`} title="Change vs the previous session">
      {d > 0 ? "▲" : "▼"}
      {Math.abs(d)}
    </span>
  );
}

function AdvDec({ t }: { t: MarketToday }) {
  const c = t.counts;
  const rows: [string, number, number, boolean][] = [
    ["Up 4%+", c.up4, c.prev.up4, true],
    ["Down 4%+", c.dn4, c.prev.dn4, false],
    ["At 52-week highs", c.nh52, c.prev.nh52, true],
    ["At 52-week lows", c.nl52, c.prev.nl52, false],
  ];
  return (
    <Card className="flex flex-col gap-4 p-6">
      <h3 className="t-heading text-primary">Advancers vs decliners</h3>
      <div>
        <StackedBar
          height={12}
          showCounts={false}
          segments={[
            { key: "adv", label: "Advanced", value: c.adv, color: "var(--viz-stage-up)" },
            { key: "dec", label: "Declined", value: c.dec, color: "var(--viz-stage-down)" },
          ]}
        />
        <div className="mt-2 flex justify-between text-[13px]">
          <span className="num font-semibold text-up">{n(c.adv)} up</span>
          <span className="num font-semibold text-down">{n(c.dec)} down</span>
        </div>
      </div>
      <ul className="flex flex-col gap-1.5">
        {rows.map(([label, now, prev, goodUp]) => (
          <li key={label} className="flex items-center justify-between gap-3 text-[13px]">
            <span className="text-secondary">{label}</span>
            <span className="flex items-center gap-2">
              <span className="num font-semibold text-primary">{n(now)}</span>
              <Delta now={now} prev={prev} goodUp={goodUp} />
            </span>
          </li>
        ))}
      </ul>
      <p className="t-caption mt-auto">▲▼ vs the previous session.</p>
    </Card>
  );
}

function BySize({ t }: { t: MarketToday }) {
  const hint: Record<string, string> = { large: "Nifty 100", mid: "Midcap 150", small: "Smallcap 250", micro: "everything else" };
  return (
    <Card className="flex flex-col gap-4 p-6">
      <div>
        <h3 className="t-heading text-primary">By size</h3>
        <p className="t-caption mt-0.5">Where the buying or selling was.</p>
      </div>
      <ul className="flex flex-col gap-3.5">
        {t.size.map((b) => (
          <li key={b.key}>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="text-primary">
                {b.label} <span className="t-caption">{hint[b.key]}</span>
              </span>
              <span className={`num text-[12px] font-semibold ${b.median == null ? "text-muted" : b.median >= 0 ? "text-up" : "text-down"}`}>median {signed(b.median, 2, "%")}</span>
            </div>
            <div className="mt-1.5">
              <StackedBar
                height={8}
                showCounts={false}
                segments={[
                  { key: "up", label: `${b.label}: up`, value: b.up, color: "var(--viz-stage-up)" },
                  { key: "down", label: `${b.label}: down`, value: b.down, color: "var(--viz-stage-down)" },
                ]}
              />
            </div>
            <div className="t-caption num mt-1 flex justify-between">
              <span>{n(b.up)} up</span>
              <span>{n(b.down)} down</span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Distribution({ t }: { t: MarketToday }) {
  const d = t.distribution;
  const pressure = d.count >= 5;
  return (
    <Card className="flex flex-col gap-4 p-6">
      <div>
        <h3 className="t-heading text-primary">Distribution days</h3>
        <p className="t-caption mt-0.5">Nifty 500 down 0.2%+ on higher volume than the day before: institutions selling. Last 25 sessions.</p>
      </div>
      <div className="flex items-center gap-3">
        <span className="num t-display text-primary">{d.count}</span>
        <Pill tone={pressure ? "down" : "neutral"}>{pressure ? "Under pressure" : "Normal"}</Pill>
      </div>
      {d.dates.length > 0 && <p className="t-caption num">On {d.dates.map((x) => fmtDateShort(x)).join(", ")}.</p>}
      <p className="t-caption mt-auto">5 or more means the uptrend is under pressure. A day drops off after 25 sessions.</p>
    </Card>
  );
}

function ResultsWeek({ rows }: { rows: EarningsEvent[] }) {
  const byDay = new Map<string, EarningsEvent[]>();
  for (const e of rows) byDay.set(e.broadcast_date, [...(byDay.get(e.broadcast_date) ?? []), e]);
  return (
    <section className="flex flex-col gap-4">
      <SectionHead
        title="Results this week"
        hint="Board meetings for results in the next 7 days. The price can jump either way."
        actions={
          <Link href="/earnings" className="t-label text-accent hover:underline">
            Calendar →
          </Link>
        }
      />
      <Card className="p-6">
        <div className="flex flex-col gap-4">
          {[...byDay.entries()].slice(0, 7).map(([day, list]) => (
            <div key={day} className="grid gap-2 md:grid-cols-[120px_1fr]">
              <span className="t-label num text-secondary">{fmtDateShort(day)}</span>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {list.slice(0, 24).map((e) => (
                  <StockLink key={`${e.symbol}-${e.period_end}`} symbol={e.symbol} className="text-[13px] font-semibold text-primary hover:underline" />
                ))}
                {list.length > 24 && <span className="t-caption">+{list.length - 24} more</span>}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </section>
  );
}

const SEASON_COLOR: Record<string, string> = {
  Blockbuster: "var(--viz-grade-blockbuster)",
  Good: "var(--viz-grade-good)",
  Turnaround: "var(--viz-grade-turnaround)",
  Steady: "var(--viz-grade-steady)",
  Mixed: "var(--viz-grade-mixed)",
  Weak: "var(--viz-grade-weak)",
};

function SeasonSnapshot({ s }: { s: ResultsSeason }) {
  const q = new Date(`${s.quarter}T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  const g = Object.fromEntries(s.grades.map((x) => [x.grade, x]));
  const good = g.Good?.ar20;
  const weak = g.Weak?.ar20;
  return (
    <section className="flex flex-col gap-4">
      <SectionHead
        title={`Results season · ${q}`}
        hint={`${n(s.reported)} companies graded against the same quarter last year.`}
        actions={
          <Link href="/results" className="t-label text-accent hover:underline">
            Open results season →
          </Link>
        }
      />
      <Card className="flex flex-col gap-4 p-6">
        <StackedBar
          height={28}
          unit="companies"
          segments={s.grades.map((x) => ({ key: x.grade, label: x.grade, value: x.count, color: SEASON_COLOR[x.grade], href: "/results", detail: <p className="t-caption max-w-60">{x.rule}</p> }))}
        />
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-secondary">
          {s.grades.map((x) => (
            <span key={x.grade} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SEASON_COLOR[x.grade] }} aria-hidden />
              {x.grade} <span className="num text-primary">{n(x.count)}</span>
            </span>
          ))}
        </div>
        {good != null && weak != null && (
          <p className="t-body text-secondary">
            Over the 20 sessions after results, Good results{" "}
            <span className={`num font-semibold ${good >= 0 ? "text-up" : "text-down"}`}>{good >= 0 ? "beat" : "trailed"} the average stock by {Math.abs(good).toFixed(1)}%</span>; Weak ones{" "}
            <span className={`num font-semibold ${weak >= 0 ? "text-up" : "text-down"}`}>{weak >= 0 ? "beat" : "trailed"} it by {Math.abs(weak).toFixed(1)}%</span> (medians).
          </p>
        )}
      </Card>
    </section>
  );
}
