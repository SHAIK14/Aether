"use client";

/** IPO catalogue: every stock listed in the window, how it has done since listing, where
 * it is in its first base, and when its lock-in ends. Connects to the chart (open any
 * filtered set), to the stock page, and to the news engine's lock-in calendar. */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { Card, Pill, Segmented, Spark, signed, type Tone } from "@/components/ui/kit";
import { ListActions } from "@/components/ui/ListActions";
import { SectionState, type LoadState } from "@/components/ui/SectionState";
import { api, type IpoCatalogue, type IpoRow } from "@/lib/api";
import { useShariah } from "@/lib/shariah";

type Period = "90" | "180" | "365" | "730";
type Filter = "all" | "New high" | "Basing" | "breakout" | "Below listing" | "lockin";
type SortKey = "listed_on" | "since_listing_pct" | "from_high_pct" | "listing_day_pct" | "tv20_cr" | "market_cap_cr" | "rs_rating";

const STATE_TONE: Record<string, Tone> = { "New high": "up", Basing: "accent", "Pulled back": "neutral", "Below listing": "down", "No trades yet": "neutral" };
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" });
const PAGE = 50;

export default function IposPage() {
  const [period, setPeriod] = useState<Period>("365");
  const [data, setData] = useState<IpoCatalogue | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "listed_on", dir: -1 });
  const [page, setPage] = useState(0);
  const shariah = useShariah();

  const load = useCallback((p: Period) => {
    setState("loading");
    api
      .ipos(+p)
      .then((d) => (setData(d), setState("ok")))
      .catch(() => setState("error"));
  }, []);
  useEffect(() => load(period), [load, period]);
  useEffect(() => setPage(0), [filter, q, sort, period]);

  const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const rows = useMemo(() => {
    let r = (data?.rows ?? []).filter((x) => shariah.allowed(x.symbol));
    if (filter === "breakout") r = r.filter((x) => x.base_breakout);
    else if (filter === "lockin") r = r.filter((x) => x.lockin_day && x.lockin_day <= soon);
    else if (filter !== "all") r = r.filter((x) => x.state === filter);
    const t = q.trim().toUpperCase();
    if (t) r = r.filter((x) => x.symbol.includes(t) || x.name.toUpperCase().includes(t));
    const val = (x: IpoRow) => (sort.key === "listed_on" ? x.listed_on : (x[sort.key] as number | null | undefined) ?? null);
    return [...r].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [data, filter, q, sort, shariah, soon]);

  const chips: { id: Filter; label: string; count?: number; hint: string }[] = data
    ? [
        { id: "all", label: "All", count: data.count, hint: "Every stock listed in the window." },
        { id: "New high", label: "New high", count: data.states["New high"] ?? 0, hint: "Closed at its highest close since listing today." },
        { id: "Basing", label: "Basing", count: data.states["Basing"] ?? 0, hint: "10+ sessions since its post-listing high and within 25% of it: the first IPO base." },
        { id: "breakout", label: "Base breakout today", count: data.breakouts, hint: "A new post-listing high after 10+ sessions of basing." },
        { id: "Below listing", label: "Below listing price", count: data.states["Below listing"] ?? 0, hint: "Closed below the first session's open." },
        { id: "lockin", label: "Lock-in ends in 30 days", count: data.lockins_30d, hint: "Shares held by anchors or pre-IPO holders can be sold after this date." },
      ]
    : [];

  const th = (key: SortKey, label: string, right = true) => (
    <th className={`px-3 py-3 font-[650] ${right ? "text-right" : ""}`} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <button type="button" className="inline-flex items-center gap-1 [letter-spacing:inherit] [text-transform:inherit] hover:text-primary" onClick={() => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: -1 }))}>
        {label}
        <span aria-hidden className={sort.key === key ? "text-primary" : "opacity-40"}>
          {sort.key === key ? (sort.dir === 1 ? "↑" : "↓") : "↕"}
        </span>
      </button>
    </th>
  );

  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));

  return (
    <AppShell>
      <div className="mx-auto flex max-w-[1400px] flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="t-title text-primary">IPO catalogue</h1>
            <p className="t-caption mt-1" title={data?.rule}>
              New NSE listings: how each has done since listing, its first base, and when its lock-in ends.{" "}
              <Link href="/glossary" className="hover:text-primary hover:underline">
                Terms ↗
              </Link>
            </p>
          </div>
          <Segmented<Period>
            label="Listing period"
            value={period}
            onChange={setPeriod}
            options={[
              { id: "90", label: "3M" },
              { id: "180", label: "6M" },
              { id: "365", label: "1Y" },
              { id: "730", label: "2Y" },
            ]}
          />
        </header>

        {state !== "ok" || !data ? (
          <SectionState title="IPO catalogue" state={state} onRetry={() => load(period)} height="h-64" />
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Filter">
              {chips.map((c) => {
                const on = c.id === filter;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    title={c.hint}
                    onClick={() => setFilter(c.id)}
                    className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-[550] transition-colors duration-150 ${on ? "bg-surface text-primary shadow-[var(--shadow-border-hover)]" : "bg-hover text-secondary hover:text-primary"}`}
                  >
                    {c.label}
                    <span className="num text-[12px] text-muted">{c.count}</span>
                  </button>
                );
              })}
            </div>

            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <p className="t-heading text-primary">
                  <span className="num">{rows.length.toLocaleString("en-IN")}</span> <span className="font-[450] text-secondary">listings</span>
                </p>
                <div className="flex items-center gap-3">
                  <label>
                    <span className="sr-only">Search symbol or name</span>
                    <input
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Search symbol or name"
                      className="h-8 w-56 rounded-lg bg-hover px-3 text-[13px] text-primary outline-none placeholder:text-muted focus:shadow-[0_0_0_2px_var(--active-mark)]"
                    />
                  </label>
                  {rows.length > 0 && <ListActions name={`IPOs · ${chips.find((c) => c.id === filter)?.label ?? ""}`} items={rows.map((r) => ({ symbol: r.symbol, line: `listed ${r.listed_on} · ${r.state}` }))} />}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="t-eyebrow text-left" style={{ boxShadow: "inset 0 -1px 0 var(--border), inset 0 1px 0 var(--border)" }}>
                      <th className="px-5 py-3 font-[650]">Company</th>
                      {th("listed_on", "Listed", false)}
                      {th("listing_day_pct", "Listing day")}
                      {th("since_listing_pct", "Since listing")}
                      {th("from_high_pct", "From high")}
                      <th className="px-3 py-3 font-[650]">State</th>
                      <th className="px-3 py-3 font-[650]">Since listing</th>
                      {th("tv20_cr", "Turnover/day")}
                      {th("market_cap_cr", "Mcap")}
                      <th className="px-5 py-3 font-[650]">Lock-in ends</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.symbol} className="hover:bg-hover">
                        <td className="max-w-[260px] px-5 py-2.5">
                          <StockLink symbol={r.symbol} className="font-semibold text-primary hover:underline" />
                          <div className="truncate text-[12px] text-muted" title={[r.name, r.industry].filter(Boolean).join(" · ")}>
                            {r.name}
                            {r.industry ? ` · ${r.industry}` : ""}
                          </div>
                        </td>
                        <td className="num whitespace-nowrap px-3 py-2.5 text-secondary">
                          {fmtDay(r.listed_on)}
                          <div className="text-[12px] text-muted">{r.days_listed}d ago</div>
                        </td>
                        <Pct v={r.listing_day_pct} />
                        <Pct v={r.since_listing_pct} bold />
                        <Pct v={r.from_high_pct} />
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <Pill tone={STATE_TONE[r.state] ?? "neutral"}>{r.state}</Pill>
                          {r.base_breakout && <span className="t-caption ml-2 text-up">breakout</span>}
                        </td>
                        <td className="px-3 py-2.5">{r.spark && r.spark.length > 1 ? <Spark values={r.spark} width={96} height={26} baseline={r.listing_price} label={`${r.symbol} since listing`} /> : <span className="t-caption">—</span>}</td>
                        <td className="num px-3 py-2.5 text-right text-secondary">{r.tv20_cr == null ? "—" : `₹${r.tv20_cr.toLocaleString("en-IN", { maximumFractionDigits: r.tv20_cr < 10 ? 2 : 0 })} Cr`}</td>
                        <td className="num px-3 py-2.5 text-right text-secondary">{r.market_cap_cr == null ? "—" : `₹${r.market_cap_cr.toLocaleString("en-IN")} Cr`}</td>
                        <td className="num whitespace-nowrap px-5 py-2.5 text-secondary" title={r.lockin_title ?? undefined}>
                          {r.lockin_day ? (
                            <span className={r.lockin_day <= soon ? "font-semibold text-warning" : undefined}>{fmtDay(r.lockin_day)}</span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length === 0 && <p className="t-body px-5 py-6 text-secondary">No listings match.</p>}
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3" style={{ boxShadow: "inset 0 1px 0 var(--border)" }}>
                <span className="t-caption num">
                  {rows.length ? `${page * PAGE + 1}–${Math.min(rows.length, (page + 1) * PAGE)} of ${rows.length.toLocaleString("en-IN")}` : ""}
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="h-8 rounded-lg px-3 text-[13px] font-[550] text-secondary hover:bg-hover hover:text-primary disabled:opacity-40">
                    ← Previous
                  </button>
                  <span className="t-caption num">
                    {page + 1} / {pages}
                  </span>
                  <button type="button" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} className="h-8 rounded-lg px-3 text-[13px] font-[550] text-secondary hover:bg-hover hover:text-primary disabled:opacity-40">
                    Next →
                  </button>
                </div>
              </div>
            </Card>
            <p className="t-caption">{data.rule} The line in each chart is the listing price.</p>
          </>
        )}
      </div>
    </AppShell>
  );
}

function Pct({ v, bold }: { v: number | undefined | null; bold?: boolean }) {
  return <td className={`num px-3 py-2.5 text-right ${bold ? "font-semibold" : ""} ${v == null ? "text-muted" : v >= 0 ? "text-up" : "text-down"}`}>{signed(v ?? null, 1, "%")}</td>;
}
