"use client";

/** Aether's tabs in the chart's stock drawer: Story and Triggers. Facts only, from data
 * Aether already computes (setup state, tested track record, plain-language business
 * checks, news-engine catalysts, dates). Every dated line is a button that scrolls the
 * chart to that day, so a fact always points at its bar. No AI wording. */

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { WorkspaceTabContext } from "@/chart-engine";
import { api, type StockDossier, type StockTimeline, type TimelineEvent } from "@/lib/api";

type NewsEv = {
  story_id: string;
  type: string;
  type_label: string;
  group: string;
  line: string;
  title?: string;
  priority: number;
  direction: number;
  published_at: string;
  confirmed?: boolean;
  url?: string | null;
  base_rate?: { text: string } | null;
  reaction?: { date?: string; ar5?: number | null } | null;
  story?: { title?: string; confirmed?: boolean } | null;
};
type Upcoming = { id: string; day: string; kind: string; title: string; symbol: string | null };
type NewsTimeline = { events: NewsEv[]; upcoming: Upcoming[] };

type Data = { dossier: StockDossier | null; news: NewsTimeline | null; timeline: StockTimeline | null };

/** Dossier + news timeline + stock timeline for one symbol (requests are cached and shared). */
function useStockData(symbol: string | null): { data: Data | null; loading: boolean } {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!symbol) return setData(null);
    let live = true;
    setLoading(true);
    void Promise.all([
      api.stock(symbol).catch(() => null),
      fetch(`/api/v1/news/symbol/${encodeURIComponent(symbol)}/timeline?days=365&min_priority=30`)
        .then((r) => (r.ok ? (r.json() as Promise<NewsTimeline>) : null))
        .catch(() => null),
      api.stockTimeline(symbol, 365).catch(() => null),
    ]).then(([dossier, news, timeline]) => {
      if (!live) return;
      setData({ dossier, news, timeline });
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [symbol]);
  return { data, loading };
}

const DAY_MS = 86_400_000;
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const toTime = (day: string) => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 1000;
const fmtDay = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const daysFrom = (day: string) => Math.round((new Date(`${day}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / DAY_MS);
const num = (v: string | number | null | undefined) => (v == null || v === "" ? null : Number(v));

function Empty({ loading, symbol }: { loading: boolean; symbol: string | null }) {
  return <p className="px-4 py-6 text-[13px] text-muted">{!symbol ? "Open a stock to see its story." : loading ? "Loading…" : "Nothing found for this stock."}</p>;
}

function Block({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <section className="flex flex-col gap-2.5">
      <div>
        <h3 className="t-eyebrow">{title}</h3>
        {hint && <p className="t-caption mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const DOT: Record<string, string> = { good: "bg-up", ok: "bg-[var(--text-muted)]", bad: "bg-down", unknown: "bg-border-strong" };

/* ------------------------------------------------------------------ Story */

export function StoryTab({ ctx }: { ctx: WorkspaceTabContext }) {
  const symbol = ctx.activeSymbol;
  const { data, loading } = useStockData(symbol);
  const d = data?.dossier;
  if (!symbol || !d) return <Empty loading={loading} symbol={symbol} />;

  const rs = d.rs_rating;
  const fromHigh = num(d.pct_from_52w_high);
  const fuel = d.fuel;
  const reads = d.fundamentals_read;
  const latest = (data?.news?.events ?? []).filter((e) => Date.now() - new Date(e.published_at).getTime() < 45 * DAY_MS).sort((a, b) => b.priority - a.priority)[0];
  const next = d.next_board_meeting_date && daysFrom(d.next_board_meeting_date) >= 0 ? d.next_board_meeting_date : null;

  return (
    <div className="flex flex-col gap-6 px-4 py-4">
      <header className="flex flex-col gap-1">
        <div className="t-heading text-primary">{d.name}</div>
        <div className="t-caption flex flex-wrap gap-x-1.5">
          {d.sector && (
            <Link href={`/explore?sector=${encodeURIComponent(d.sector)}`} className="hover:text-primary hover:underline">
              {d.sector}
            </Link>
          )}
          {d.industry && <span aria-hidden>›</span>}
          {d.industry && (
            <Link href={`/industries?industry=${encodeURIComponent(d.industry)}`} className="hover:text-primary hover:underline">
              {d.industry}
            </Link>
          )}
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-3">
          <Fig k="RS rating" v={rs != null ? String(rs) : "—"} hint="1–99 against every NSE stock. 80+ = top fifth." />
          <Fig k="From 52W high" v={fromHigh != null ? `${fromHigh.toFixed(1)}%` : "—"} hint="How far below its highest close of the last year." />
          <Fig k="Rank in group" v={d.peer_rank != null && d.peer_count ? `${d.peer_rank} of ${d.peer_count}` : "—"} hint="By RS among stocks in the same industry." />
        </dl>
      </header>

      {(fuel?.label || (d.setups?.length ?? 0) > 0) && (
        <Block title="The setup">
          {fuel?.label && (
            <div className="flex flex-col gap-1.5">
              <div className="t-label text-primary">{fuel.label}</div>
              <ul className="flex flex-col gap-1">
                {fuel.reasons.map((r) => (
                  <li key={r} className="t-body flex gap-2 text-secondary">
                    <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-[var(--text-muted)]" aria-hidden />
                    {r}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {d.setups?.map((s) => (
            <div key={s.key} className="rounded-lg bg-hover px-3 py-2.5">
              <div className="t-label text-primary">{s.label}</div>
              <p className="t-caption mt-0.5">
                Past cases{s.cases ? ` (${s.cases.toLocaleString("en-IN")})` : ""}:{" "}
                {s.edge60 != null && (
                  <span className={s.edge60 > 0 ? "text-up" : s.edge60 < 0 ? "text-down" : ""}>
                    {s.edge60 > 0 ? "+" : ""}
                    {s.edge60.toFixed(1)} pts vs the average stock over 60 sessions
                  </span>
                )}
                {s.win20 != null ? ` · higher after 20 sessions ${s.win20.toFixed(0)}% of the time` : ""}
              </p>
            </div>
          ))}
        </Block>
      )}

      {latest && (
        <Block title="Latest catalyst">
          <EventRow e={latest} onGo={ctx.goTo} />
        </Block>
      )}

      {reads && (
        <Block title={`The business · ${reads.verdict}`} hint={reads.quarter_end ? `Quarter to ${fmtDay(reads.quarter_end)}` : undefined}>
          <ul className="flex flex-col gap-2">
            {reads.checks.map((c) => (
              <li key={c.key} className="flex gap-2.5">
                <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${DOT[c.status] ?? DOT.unknown}`} aria-hidden />
                <div className="min-w-0">
                  <div className="t-label text-primary">
                    {c.question} <span className="sr-only">({c.status})</span>
                  </div>
                  <div className="t-caption text-secondary">{c.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {(next || d.rotation_quadrant) && (
        <Block title="Next and around it">
          <ul className="flex flex-col gap-1.5">
            {next && (
              <li className="t-body text-secondary">
                <span className="text-primary">{d.next_board_meeting_purpose || "Board meeting"}</span> · {fmtDay(next)}
                <span className="text-muted"> · in {daysFrom(next)} days</span>
              </li>
            )}
            {d.rotation_quadrant && (
              <li className="t-body text-secondary">
                Its sector is <span className="text-primary">{d.rotation_quadrant}</span> on the rotation map.
              </li>
            )}
          </ul>
        </Block>
      )}
    </div>
  );
}

function Fig({ k, v, hint }: { k: string; v: string; hint: string }) {
  return (
    <div className="min-w-0" title={hint}>
      <dt className="t-caption truncate">{k}</dt>
      <dd className="num text-[17px] font-[650] text-primary">{v}</dd>
    </div>
  );
}

/* --------------------------------------------------------------- Triggers */

type Item = { key: string; day: string; title: string; detail?: string | null; note?: string | null; usual?: string | null; tone: "up" | "down" | "neutral"; url?: string | null };

const PRICE_KIND: Record<string, { title: string; tone: Item["tone"] }> = {
  burst_up: { title: "Rose 4%+ on heavy volume", tone: "up" },
  burst_dn: { title: "Fell 4%+ on heavy volume", tone: "down" },
  high_52w: { title: "New 52-week high", tone: "up" },
  low_52w: { title: "New 52-week low", tone: "down" },
  corp_dividend: { title: "Dividend ex-date", tone: "neutral" },
  corp_split: { title: "Split ex-date", tone: "neutral" },
  corp_bonus: { title: "Bonus ex-date", tone: "neutral" },
  corp_rights: { title: "Rights ex-date", tone: "neutral" },
};

/** The engine's one-line summary without the symbol prefix, the type word and the
 * "unconfirmed" tail (shown separately). */
function cleanLine(e: NewsEv, symbol: string, text = e.line): string {
  const out = text
    .split(" · ")
    .filter((part, i) => !(i === 0 && part === symbol) && !/^unconfirmed/i.test(part))
    .join(" · ")
    .trim();
  const lower = out.toLowerCase();
  const lead = e.type_label.toLowerCase();
  return lower.startsWith(lead) ? out.slice(lead.length).replace(/^[:\s·]+/, "").trim() : out;
}

function fromNews(e: NewsEv, symbol: string): Item {
  const day = e.reaction?.date ?? istDay(e.published_at);
  const ar5 = e.reaction?.ar5;
  const unconfirmed = e.story?.confirmed === false || e.confirmed === false;
  const line = cleanLine(e, symbol);
  return {
    key: e.story_id,
    day,
    title: e.type_label,
    detail: line || cleanLine(e, symbol, e.story?.title || e.title || "") || null,
    note: [unconfirmed ? "News only, not yet in a filing" : null, ar5 != null ? `5 days later ${ar5 > 0 ? "+" : ""}${ar5.toFixed(1)}% vs market` : null].filter(Boolean).join(" · ") || null,
    usual: e.base_rate?.text ?? null,
    tone: e.direction > 0 ? "up" : e.direction < 0 ? "down" : "neutral",
    url: e.url,
  };
}

function fromTimeline(e: TimelineEvent, i: number): Item | null {
  const k = PRICE_KIND[e.kind];
  if (!k) return null;
  return { key: `${e.kind}-${e.date}-${i}`, day: e.date, title: k.title, detail: e.detail, note: e.note, tone: k.tone, url: e.url };
}

export function TriggersTab({ ctx }: { ctx: WorkspaceTabContext }) {
  const symbol = ctx.activeSymbol;
  const { data, loading } = useStockData(symbol);
  const today = new Date(new Date().getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);

  const { coming, past } = useMemo(() => {
    const d = data?.dossier;
    const coming: Item[] = [];
    if (d?.next_board_meeting_date && d.next_board_meeting_date >= today)
      coming.push({ key: "bm", day: d.next_board_meeting_date, title: d.next_board_meeting_purpose || "Board meeting", tone: "neutral" });
    for (const u of data?.news?.upcoming ?? []) {
      if (u.symbol === symbol) coming.push({ key: u.id, day: u.day, title: u.title, tone: "neutral" });
    }
    if (d?.is_fno) {
      const exp = (data?.news?.upcoming ?? []).find((u) => u.kind === "fno_expiry");
      if (exp) coming.push({ key: exp.id, day: exp.day, title: "Monthly F&O expiry", tone: "neutral" });
    }
    const tl = (data?.timeline?.events ?? []).map(fromTimeline).filter((x): x is Item => x != null);
    coming.push(...tl.filter((x) => x.day > today));
    const past = [...(data?.news?.events ?? []).map((e) => fromNews(e, symbol ?? "")), ...tl.filter((x) => x.day <= today)].sort((a, b) => (a.day < b.day ? 1 : -1));
    return { coming: coming.sort((a, b) => (a.day < b.day ? -1 : 1)), past };
  }, [data, symbol, today]);

  if (!symbol || !data) return <Empty loading={loading} symbol={symbol} />;

  // Group the past by month for scanning.
  const months: { label: string; items: Item[] }[] = [];
  for (const it of past) {
    const label = new Date(`${it.day}T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    const last = months[months.length - 1];
    if (last?.label === label) last.items.push(it);
    else months.push({ label, items: [it] });
  }

  return (
    <div className="flex flex-col gap-6 px-4 py-4">
      <Block title="Coming up" hint="Dated events ahead. Click one to see where it falls on the chart.">
        {coming.length === 0 ? <p className="t-caption">No dated events ahead.</p> : <Timeline items={coming} onGo={ctx.goTo} future />}
      </Block>
      <Block title="What happened" hint="The last 12 months, newest first: catalysts from filings and news, big moves, new highs.">
        {months.length === 0 && <p className="t-caption">Nothing recorded in the last year.</p>}
        {months.map((m) => (
          <div key={m.label} className="flex flex-col gap-1">
            <div className="t-label text-secondary">{m.label}</div>
            <Timeline items={m.items} onGo={ctx.goTo} />
          </div>
        ))}
      </Block>
    </div>
  );
}

const TONE_DOT: Record<Item["tone"], string> = { up: "bg-up", down: "bg-down", neutral: "bg-[var(--text-muted)]" };
const TONE_WORD: Record<Item["tone"], string> = { up: "good for the price", down: "bad for the price", neutral: "neutral" };

function Timeline({ items, onGo, future }: { items: Item[]; onGo: (t: number) => void; future?: boolean }) {
  return (
    <ol className="relative flex flex-col">
      <span className="absolute bottom-3 left-[5px] top-3 w-px bg-border" aria-hidden />
      {items.map((it) => (
        <li key={it.key} className="relative">
          <button type="button" onClick={() => onGo(toTime(it.day))} className="group flex w-full gap-3 rounded-lg py-2 pr-2 text-left transition-colors duration-150 hover:bg-hover" title="Show this day on the chart">
            <span className={`relative z-[1] mt-[6px] h-[11px] w-[11px] shrink-0 rounded-full ring-2 ring-[var(--ce-panel)] ${TONE_DOT[it.tone]}`} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="t-label text-primary">
                  {it.title}
                  <span className="sr-only"> ({TONE_WORD[it.tone]})</span>
                </span>
                <span className="num shrink-0 text-[12px] text-muted">
                  {fmtDay(it.day)}
                  {future ? ` · in ${daysFrom(it.day)}d` : ""}
                </span>
              </span>
              {it.detail && <span className="t-caption line-clamp-2 block text-secondary">{it.detail}</span>}
              {it.note && <span className="t-caption block">{it.note}</span>}
              {it.usual && <span className="t-caption block opacity-80">Past cases: {it.usual}</span>}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function EventRow({ e, onGo }: { e: NewsEv; onGo: (t: number) => void }) {
  return <Timeline items={[fromNews(e, e.line.split(" · ")[0])]} onGo={onGo} />;
}

/* ---------------------------------------------------------------- Concall */

type Call = { date: string; url: string | null; order_book_cr: number | null; order_book_years: number | null; highlights: { topic: string; label: string; text: string }[] };
type Promise_ = { metric: string; unit: string; low: number; high: number; period: string; said_on: string; sentence: string; status: string; actual: number | null; note: string | null };

const METRIC: Record<string, string> = {
  revenue_growth: "Revenue growth",
  pat_growth: "Profit growth",
  ebitda_margin: "EBITDA margin",
  order_inflow: "Order inflow",
  capex: "Capex",
  revenue: "Revenue",
};
const STATUS: Record<string, { label: string; cls: string; hint: string }> = {
  raised: { label: "Raised", cls: "bg-up-soft text-up", hint: "Management raised this target on a later call." },
  cut: { label: "Cut", cls: "bg-down-soft text-down", hint: "Management cut this target on a later call." },
  on_track: { label: "On track", cls: "bg-up-soft text-up", hint: "Results so far are at or ahead of the pace needed." },
  behind: { label: "Behind", cls: "bg-down-soft text-down", hint: "Results so far are behind the pace needed." },
  met: { label: "Met", cls: "bg-up-soft text-up", hint: "The period is over and the target was met." },
  beat: { label: "Beat", cls: "bg-up-soft text-up", hint: "The period is over and the target was beaten." },
  missed: { label: "Missed", cls: "bg-down-soft text-down", hint: "The period is over and the target was missed." },
  open: { label: "Open", cls: "bg-hover text-secondary", hint: "Not checkable yet: the period's results are not in." },
  unverifiable: { label: "Can't check", cls: "bg-hover text-muted", hint: "We don't have the numbers to check this one." },
};

function target(p: Promise_): string {
  const v = (x: number) => (p.unit === "%" ? `${x % 1 ? x.toFixed(1) : x}%` : `₹${x.toLocaleString("en-IN")} Cr`);
  return p.low === p.high ? v(p.low) : `${v(p.low)}–${v(p.high)}`;
}

export function ConcallTab({ ctx }: { ctx: WorkspaceTabContext }) {
  const symbol = ctx.activeSymbol;
  const [d, setD] = useState<{ calls: Call[]; promises: Promise_[] } | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!symbol) return setD(null);
    let live = true;
    setLoading(true);
    fetch(`/api/v1/stocks/${encodeURIComponent(symbol)}/concalls`)
      .then((r) => (r.ok ? r.json() : null))
      .then((x) => live && (setD(x), setLoading(false)))
      .catch(() => live && (setD(null), setLoading(false)));
    return () => {
      live = false;
    };
  }, [symbol]);

  // One line per distinct target: the newest statement of it.
  const promises = useMemo(() => {
    const seen = new Set<string>();
    return (d?.promises ?? []).filter((p) => {
      const k = `${p.metric}|${p.low}|${p.high}|${p.period}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [d]);

  if (!symbol || !d) return <Empty loading={loading} symbol={symbol} />;
  const [latest, prev] = d.calls;
  if (!latest && !promises.length) return <p className="px-4 py-6 text-[13px] text-muted">No concall transcript read for this stock yet.</p>;

  const topics = latest ? [...new Set(latest.highlights.map((h) => h.label))] : [];
  return (
    <div className="flex flex-col gap-6 px-4 py-4">
      {promises.length > 0 && (
        <Block title="Guidance tracker" hint="Targets management gave on calls, checked against the results since.">
          <ul className="flex flex-col gap-2.5">
            {promises.map((p) => {
              const st = STATUS[p.status] ?? STATUS.open;
              return (
                <li key={`${p.metric}${p.low}${p.high}${p.period}`} className="rounded-lg bg-hover px-3 py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="t-label text-primary">
                        {METRIC[p.metric] ?? p.metric} <span className="num">{target(p)}</span> · {p.period}
                      </div>
                      {p.note && <div className="t-caption">{p.note}</div>}
                    </div>
                    <span title={st.hint} className={`inline-flex h-6 shrink-0 items-center rounded-md px-2 text-[12px] font-semibold ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>
                  <button type="button" onClick={() => ctx.goTo(toTime(p.said_on))} className="t-caption mt-1.5 block text-left hover:text-primary" title="Show the day it was said on the chart">
                    “{p.sentence.length > 220 ? `${p.sentence.slice(0, 220)}…` : p.sentence}” · said {fmtDay(p.said_on)}
                  </button>
                </li>
              );
            })}
          </ul>
        </Block>
      )}

      {latest && (
        <Block title={`Latest call · ${fmtDay(latest.date)}`} hint={prev ? `Under each quote: the same topic on the call before (${fmtDay(prev.date)}).` : undefined}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {latest.url && (
              <a href={latest.url} target="_blank" rel="noreferrer" className="t-label text-accent hover:underline">
                Transcript ↗
              </a>
            )}
            <button type="button" onClick={() => ctx.goTo(toTime(latest.date))} className="t-label text-secondary hover:text-primary">
              Show on chart
            </button>
            {latest.order_book_cr != null && (
              <span className="t-caption num">
                Order book ₹{latest.order_book_cr.toLocaleString("en-IN")} Cr{latest.order_book_years != null ? ` · ${latest.order_book_years} years of sales` : ""}
                {prev?.order_book_cr != null ? ` (was ₹${prev.order_book_cr.toLocaleString("en-IN")} Cr)` : ""}
              </span>
            )}
          </div>
          {topics.map((label) => {
            const now = latest.highlights.filter((h) => h.label === label);
            const then = prev?.highlights.filter((h) => h.label === label) ?? [];
            return (
              <div key={label} className="flex flex-col gap-1.5">
                <div className="t-label text-primary">{label}</div>
                {now.map((h, i) => (
                  <p key={i} className="t-body border-l-2 border-[var(--viz-line)] pl-3 text-secondary">
                    {h.text}
                  </p>
                ))}
                {then.slice(0, 1).map((h, i) => (
                  <p key={`p${i}`} className="t-caption border-l-2 border-border pl-3">
                    <span className="font-semibold">Last call: </span>
                    {h.text}
                  </p>
                ))}
              </div>
            );
          })}
        </Block>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Results */

type RQ = { quarter: string; grade: string | null; rule: string | null; sales_g: number | null; pat_g: number | null; date: string | null; ar1: number | null; ar5: number | null; ar20: number | null };
const GRADE_COLOR: Record<string, string> = {
  Blockbuster: "var(--viz-grade-blockbuster)",
  Good: "var(--viz-grade-good)",
  Turnaround: "var(--viz-grade-turnaround)",
  Steady: "var(--viz-grade-steady)",
  Mixed: "var(--viz-grade-mixed)",
  Weak: "var(--viz-grade-weak)",
};
const sg = (v: number | null, d = 1) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}%`);
const tone = (v: number | null) => (v == null ? "text-muted" : v > 0 ? "text-up" : v < 0 ? "text-down" : "text-secondary");

export function ResultsTab({ ctx }: { ctx: WorkspaceTabContext }) {
  const symbol = ctx.activeSymbol;
  const [d, setD] = useState<{ quarters: RQ[]; habit: { good_n: number; good_avg: number | null; bad_n: number; bad_avg: number | null } } | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!symbol) return setD(null);
    let live = true;
    setLoading(true);
    fetch(`/api/v1/results/stock/${encodeURIComponent(symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((x) => live && (setD(x), setLoading(false)))
      .catch(() => live && (setD(null), setLoading(false)));
    return () => {
      live = false;
    };
  }, [symbol]);
  if (!symbol || !d) return <Empty loading={loading} symbol={symbol} />;
  if (!d.quarters.length) return <p className="px-4 py-6 text-[13px] text-muted">No quarterly results on file for this stock.</p>;
  const h = d.habit;
  const qLabel = (q: string) => new Date(`${q}T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  return (
    <div className="flex flex-col gap-6 px-4 py-4">
      {(h.good_n > 0 || h.bad_n > 0) && (
        <Block title="How it reacts to results" hint="Its own record: the move against the average stock 20 sessions after each results day.">
          <ul className="flex flex-col gap-1.5">
            {h.good_n > 0 && (
              <li className="t-body text-secondary">
                After good results (Blockbuster, Good, Turnaround):{" "}
                <span className={`num font-semibold ${tone(h.good_avg)}`}>{sg(h.good_avg)}</span> on average ({h.good_n} {h.good_n === 1 ? "time" : "times"}).
              </li>
            )}
            {h.bad_n > 0 && (
              <li className="t-body text-secondary">
                After weak results (Weak, Mixed): <span className={`num font-semibold ${tone(h.bad_avg)}`}>{sg(h.bad_avg)}</span> on average ({h.bad_n} {h.bad_n === 1 ? "time" : "times"}).
              </li>
            )}
          </ul>
        </Block>
      )}
      <Block title="Every quarter" hint="Graded against the same quarter a year earlier. Click a row to see the results day on the chart.">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="t-eyebrow text-left">
              <th className="pb-2 font-[650]">Quarter</th>
              <th className="pb-2 font-[650]">Grade</th>
              <th className="pb-2 text-right font-[650]">Sales</th>
              <th className="pb-2 text-right font-[650]">Profit</th>
              <th className="pb-2 text-right font-[650]" title="Day 1 vs the average stock">D1</th>
              <th className="pb-2 text-right font-[650]" title="20 sessions vs the average stock">20D</th>
            </tr>
          </thead>
          <tbody>
            {d.quarters.map((q) => (
              <tr
                key={q.quarter}
                className={q.date ? "cursor-pointer hover:bg-hover" : undefined}
                onClick={() => q.date && ctx.goTo(toTime(q.date))}
                title={q.date ? `Results on ${fmtDay(q.date)}: show on the chart` : undefined}
              >
                <td className="py-1.5 text-primary">{qLabel(q.quarter)}</td>
                <td className="py-1.5">
                  {q.grade ? (
                    <span className="flex items-center gap-1.5 text-secondary" title={q.rule ?? undefined}>
                      <span className="h-2 w-2 rounded-sm" style={{ background: GRADE_COLOR[q.grade] }} aria-hidden />
                      {q.grade}
                    </span>
                  ) : (
                    <span className="text-muted" title="No year-ago quarter on file to compare with">—</span>
                  )}
                </td>
                <td className={`num py-1.5 text-right ${tone(q.sales_g)}`}>{sg(q.sales_g, 0)}</td>
                <td className={`num py-1.5 text-right ${tone(q.pat_g)}`}>{sg(q.pat_g, 0)}</td>
                <td className={`num py-1.5 text-right ${tone(q.ar1)}`}>{sg(q.ar1)}</td>
                <td className={`num py-1.5 text-right font-semibold ${tone(q.ar20)}`}>{sg(q.ar20)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Block>
      <Link href="/results" className="t-label text-accent hover:underline">
        The whole results season →
      </Link>
    </div>
  );
}
