"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { ChartGrid } from "@/components/charts/ChartGrid";
import { IconCandles, IconTable } from "@/components/charts/LayoutIcons";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { Select, OPT } from "@/components/ui/Select";
import { api, type IndustryDay, type IndustryDayStock } from "@/lib/api";
import { deskParam } from "@/lib/deskQuery";
import { exportPulseCsv } from "@/lib/exportDesk";
import { changeClass, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";

/** Every industry routes here — the scanner pre-filtered to that industry,
 * where you get the full sortable roster (RS, vs-52W, NEW lens) to hunt the
 * high-RS names that haven't moved yet. */
const industryHref = (name: string) => `/scan?industry=${encodeURIComponent(name)}`;

function IconLadder({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M2 4h12M2 8h9M2 12h5" />
    </svg>
  );
}

function IconOpen({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 3h7v7M13 3 7 9M11 9v3.5H3.5V5H7" />
    </svg>
  );
}

type WindowKey = "1d" | "1w" | "1m";
type RankBy = "hot" | "median";

const WINDOW_LABEL: Record<WindowKey, string> = {
  "1d": "1D",
  "1w": "1W",
  "1m": "1M",
};

export default function DeskPage() {
  const [rows, setRows] = useState<IndustryDay[]>([]);
  const [overallGainers, setOverallGainers] = useState<IndustryDayStock[]>([]);
  const [dates, setDates] = useState<string[]>([]);
  const [tradingDate, setTradingDate] = useState<string | undefined>();
  const [selected, setSelected] = useState<IndustryDay | null>(null);
  const [sectorFilter, setSectorFilter] = useState<string | "all">("all");
  const [window, setWindow] = useState<WindowKey>("1d");
  const [rankBy, setRankBy] = useState<RankBy>("hot");
  const [minPct, setMinPct] = useState(5);
  const [minStocks, setMinStocks] = useState(3);
  const [minTv, setMinTv] = useState(0);
  const [minMcap, setMinMcap] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pane, setPane] = useState<"ladder" | "table">("ladder");
  const [hover, setHover] = useState<string | null>(null);

  const load = useCallback(
    async (opts?: {
      date?: string;
      win?: WindowKey;
      pct?: number;
      min?: number;
      mode?: RankBy;
      tv?: number;
      mcap?: number;
    }) => {
      const date = opts?.date ?? tradingDate;
      const win = opts?.win ?? window;
      const pct = opts?.pct ?? minPct;
      const min = opts?.min ?? minStocks;
      const mode = opts?.mode ?? rankBy;
      const tv = opts?.tv ?? minTv;
      const mcap = opts?.mcap ?? minMcap;
      setLoading(true);
      setError(null);
      try {
        const [res, d] = await Promise.all([
          api.industryDay({
            date,
            window: win,
            minPct: pct,
            rankBy: mode,
            minStocks: min,
            minTradedValueCr: tv,
            minMarketCapCr: mcap,
            limit: 50,
            top: 10,
          }),
          api.dates(),
        ]);
        setRows(res.industries);
        setOverallGainers(res.overall_gainers ?? []);
        setDates(d.dates);
        setTradingDate(res.trading_date);
        const want = deskParam("industry");
        const wantSector = deskParam("sector");
        if (wantSector) setSectorFilter(wantSector);
        setSelected((prev) => {
          if (want) {
            const hit = res.industries.find((r) => r.industry === want);
            if (hit) return hit;
          }
          if (!prev) return res.industries[0] ?? null;
          return res.industries.find((r) => r.industry === prev.industry) ?? res.industries[0] ?? null;
        });
      } catch {
        setError("Could not load industry pulse.");
        setRows([]);
        setOverallGainers([]);
        setSelected(null);
      } finally {
        setLoading(false);
      }
    },
    [tradingDate, window, minPct, minStocks, rankBy, minTv, minMcap]
  );

  useEffect(() => {
    void load({ date: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sectors = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows) if (r.sector) s.add(r.sector);
    return Array.from(s).sort();
  }, [rows]);

  const filtered = useMemo(
    () => (sectorFilter === "all" ? rows : rows.filter((r) => r.sector === sectorFilter)),
    [rows, sectorFilter]
  );

  const [sortKey, setSortKey] = useState<keyof IndustryDay>("rank");
  const [sortDir, setSortDir] = useState<1 | -1>(1);

  function sortBy(key: keyof IndustryDay) {
    if (sortKey === key) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortKey(key);
      setSortDir(key === "rank" ? 1 : -1);
    }
  }

  const th = (label: string, key: keyof IndustryDay) => (
    <th className="num cursor-pointer select-none" onClick={() => sortBy(key)}>
      {label}
      {sortKey === key ? (sortDir === 1 ? " ↑" : " ↓") : ""}
    </th>
  );

  const tableRows = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const af = av == null ? -Infinity : typeof av === "number" ? av : parseFloat(String(av));
      const bf = bv == null ? -Infinity : typeof bv === "number" ? bv : parseFloat(String(bv));
      return (af - bf) * sortDir;
    });
    return copy;
  }, [filtered, sortKey, sortDir]);

  const breadth = useMemo(() => {
    const adv = filtered.reduce((a, r) => a + r.advancers, 0);
    const dec = filtered.reduce((a, r) => a + r.decliners, 0);
    const hotAvg =
      filtered.length > 0
        ? filtered.reduce((a, r) => a + (parseFloat(r.hot_pct) || 0), 0) / filtered.length
        : 0;
    const medAvg =
      filtered.length > 0
        ? filtered.reduce((a, r) => a + (parseFloat(r.median_change_pct) || 0), 0) / filtered.length
        : 0;
    return { adv, dec, hotAvg, medAvg, n: filtered.length };
  }, [filtered]);

  const focus =
    selected && filtered.find((r) => r.industry === selected.industry)
      ? selected
      : filtered[0] ?? null;

  const drivers = focus?.qualifiers?.length
    ? focus.qualifiers
    : focus?.top_gainers ?? [];
  const weakInGroup = focus?.top_losers ?? [];

  const hoverRow = hover ? filtered.find((r) => r.industry === hover) : null;
  const insight = hoverRow ?? focus;

  const retLabel = WINDOW_LABEL[window];

  const filteredUniverse = useMemo(() => {
    const map = new Map<string, IndustryDayStock>();
    for (const g of overallGainers) map.set(g.symbol, g);
    for (const ind of filtered) {
      for (const q of ind.qualifiers?.length ? ind.qualifiers : ind.top_gainers) {
        map.set(q.symbol, q);
      }
    }
    return Array.from(map.values());
  }, [overallGainers, filtered]);

  return (
    <AppShell
      dense
      bleed
      tradingDate={tradingDate}
      dates={dates}
      onDateChange={(d) => {
        setTradingDate(d);
        void load({ date: d });
      }}
    >
      <div className="flex min-h-[calc(100vh-var(--header-h))] flex-col overflow-y-auto bg-surface lg:h-[calc(100vh-var(--header-h))] lg:min-h-0 lg:overflow-hidden">
        {/* flush toolbar — no floating card, no gap under the nav */}
        <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2">
          <FilterGroup label="Time">
            <Select
              label="Return window"
              className="w-[86px]"
              value={window}
              onChange={(v) => {
                setWindow(v as WindowKey);
                void load({ win: v as WindowKey });
              }}
              options={OPT([["1d", "1 day"], ["1w", "1 week"], ["1m", "1 month"]])}
            />
          </FilterGroup>

          <FilterGroup
            label="Rank by"
            title="Hot % = share of industry names above the cutoff. Median = middle stock’s return."
          >
            <div className="flex overflow-hidden rounded-md border border-border">
              {(
                [
                  { key: "hot" as const, label: "Cluster" },
                  { key: "median" as const, label: "Typical" },
                ] as const
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => {
                    setRankBy(m.key);
                    void load({ mode: m.key });
                  }}
                  className={`px-2.5 py-1 font-data text-[12px] font-semibold ${
                    rankBy === m.key ? "is-selected-slab" : "text-secondary hover:text-primary"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </FilterGroup>

          <FilterGroup label="Hot cutoff" title="Share of names in the industry up more than this. Default 5%.">
            <HotCutoff
              value={minPct}
              onChange={(p) => {
                setMinPct(p);
                void load({ pct: p });
              }}
            />
          </FilterGroup>

          <FilterGroup label="Min names">
            <Select
              label="Minimum names in industry"
              className="w-[64px]"
              value={String(minStocks)}
              onChange={(v) => {
                setMinStocks(Number(v));
                void load({ min: Number(v) });
              }}
              options={OPT([1, 2, 3, 5, 8].map((n) => [String(n), `${n}+`]))}
            />
          </FilterGroup>

          <FilterGroup label="Market cap ₹Cr">
            <Select
              label="Minimum market cap"
              className="w-[92px]"
              value={String(minMcap)}
              onChange={(v) => {
                setMinMcap(Number(v));
                void load({ mcap: Number(v) });
              }}
              options={OPT([
                ["0", "Any"],
                ["500", "≥ 500"],
                ["1000", "≥ 1000"],
                ["5000", "≥ 5000"],
                ["10000", "≥ 10000"],
              ])}
            />
          </FilterGroup>

          <FilterGroup label="Traded ₹Cr">
            <Select
              label="Minimum traded value"
              className="w-[80px]"
              value={String(minTv)}
              onChange={(v) => {
                setMinTv(Number(v));
                void load({ tv: Number(v) });
              }}
              options={OPT([
                ["0", "Any"],
                ["1", "≥ 1"],
                ["5", "≥ 5"],
                ["10", "≥ 10"],
                ["25", "≥ 25"],
              ])}
            />
          </FilterGroup>

          <div className="ml-auto">
            <DeskActions
              dense
              symbols={filteredUniverse.map((s) => s.symbol)}
              onExport={() =>
                exportPulseCsv(
                  `aether-pulse-filtered-${tradingDate ?? "asof"}.csv`,
                  filteredUniverse,
                  retLabel
                )
              }
            />
          </div>
        </header>

        {error && <p className="shrink-0 px-3 py-2 text-sm text-down">{error}</p>}
        {loading && !rows.length && (
          <div className="shrink-0 px-3 py-2">
            <DeskLoader label="Loading industries" />
          </div>
        )}

        <div className="flex flex-col gap-2 p-2 lg:grid lg:min-h-0 lg:flex-1 lg:overflow-hidden lg:grid-cols-[150px_minmax(0,1.15fr)_minmax(400px,1fr)]">
          <aside className="max-h-[40vh] overflow-y-auto rounded-xl border border-border bg-surface p-2 lg:max-h-none lg:h-full">
            <h2 className="px-2 py-1.5 text-[12px] font-medium text-muted">Sectors</h2>
            <button
              type="button"
              onClick={() => setSectorFilter("all")}
              className={`mb-0.5 w-full rounded-md px-2 py-2 text-left text-[13px] font-medium ${
                sectorFilter === "all" ? "is-selected-slab" : "text-secondary"
              }`}
            >
              All ({rows.length})
            </button>
            {sectors.map((s) => {
              const group = rows.filter((r) => r.sector === s);
              const n = group.length;
              const on = sectorFilter === s;
              const med =
                group.reduce((a, r) => a + (parseFloat(r.median_change_pct) || 0), 0) / Math.max(1, n);
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSectorFilter(s)}
                  className={`mb-0.5 flex w-full items-center gap-2 truncate rounded-md px-2 py-2 text-left text-[13px] font-medium ${
                    on ? "is-selected-slab" : "text-secondary"
                  }`}
                  title={s}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{ background: wash(med) }}
                    aria-hidden
                  />
                  <span className="min-w-0 truncate">
                    {s} ({n})
                  </span>
                </button>
              );
            })}
          </aside>

          <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface max-lg:h-[70vh] lg:h-full">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
              <div className="min-w-0">
                <h2 className="text-[13px] font-semibold">Industries</h2>
                <p className="min-w-0 truncate font-data text-[11px] text-muted">
                  {insight ? (
                    <>
                      {insight.industry} · hot {fmtPct(insight.hot_pct).replace("+", "")} ·{" "}
                      {insight.hot_count}/{insight.stock_count} ·{" "}
                      <span className={changeClass(insight.median_change_pct)}>{fmtPct(insight.median_change_pct)}</span>
                    </>
                  ) : (
                    <>
                      {breadth.n} · A {breadth.adv} / D {breadth.dec} · hot {breadth.hotAvg.toFixed(1)}%
                    </>
                  )}
                </p>
              </div>
              <div className="flex overflow-hidden rounded-md border border-border">
                <button
                  type="button"
                  title="Strength ladder"
                  onClick={() => setPane("ladder")}
                  className={`flex items-center justify-center px-2 py-1 ${pane === "ladder" ? "is-selected-slab" : "text-secondary hover:text-primary"}`}
                >
                  <IconLadder />
                </button>
                <button
                  type="button"
                  title="Table"
                  onClick={() => setPane("table")}
                  className={`flex items-center justify-center px-2 py-1 ${pane === "table" ? "is-selected-slab" : "text-secondary hover:text-primary"}`}
                >
                  <IconTable />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {pane === "ladder" ? (
                <IndustryLadder
                  rows={tableRows}
                  focus={focus?.industry ?? null}
                  retLabel={retLabel}
                  onPick={setSelected}
                  onHover={setHover}
                />
              ) : (
                <>
                <table className="desk-table">
              <thead>
                <tr>
                  {th("#", "rank")}
                  <th>Industry</th>
                  <th>Sector</th>
                  {th("Hot %", "hot_pct")}
                  {th("In / N", "hot_count")}
                  {th("Median", "median_change_pct")}
                  {th("Avg", "avg_change_pct")}
                  {th("Adv", "advancers")}
                  {th("Dec", "decliners")}
                  {th("Max", "max_return_pct")}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row) => {
                  const on = focus?.industry === row.industry;
                  return (
                    <tr
                      key={row.industry}
                      className={on ? "selected" : ""}
                      onClick={() => setSelected(row)}
                    >
                      <td className="font-data text-muted">{row.rank}</td>
                      <td className="max-w-[200px] truncate font-medium">{row.industry}</td>
                      <td className="max-w-[120px] truncate text-secondary">{row.sector ?? "—"}</td>
                      <td className="num font-data font-semibold">
                        {fmtPct(row.hot_pct).replace("+", "")}
                      </td>
                      <td className="num font-data">
                        {row.hot_count}/{row.stock_count}
                      </td>
                      <td className={`num font-data ${on ? "" : changeClass(row.median_change_pct)}`}>
                        {fmtPct(row.median_change_pct)}
                      </td>
                      <td className={`num font-data ${on ? "" : changeClass(row.avg_change_pct)}`}>
                        {fmtPct(row.avg_change_pct)}
                      </td>
                      <td className="num font-data">{row.advancers}</td>
                      <td className="num font-data">{row.decliners}</td>
                      <td className={`num font-data ${on ? "" : changeClass(row.max_return_pct)}`}>
                        {fmtPct(row.max_return_pct)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filtered.length && !loading && (
              <p className="py-10 text-center text-sm text-secondary">
                No industries match these filters.
              </p>
            )}
                </>
              )}
            </div>
          </section>

          <aside className="flex min-h-0 flex-col gap-2 overflow-hidden max-lg:h-[80vh] lg:h-full">
            {focus && (
              <div className="shrink-0 overflow-hidden rounded-xl border border-border bg-surface">
                <div className="flex items-start justify-between gap-2 px-3 pt-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-[15px] font-semibold leading-tight tracking-tight">{focus.industry}</h3>
                    <p className="truncate font-data text-[11px] text-muted">{focus.sector}</p>
                  </div>
                  <Link
                    href={industryHref(focus.industry)}
                    className="flex shrink-0 items-center gap-1.5 rounded-md border border-active-mark/40 bg-active-wash px-2.5 py-1.5 font-data text-[11px] font-semibold text-active-mark transition-colors hover:border-active-mark hover:bg-active-mark hover:text-white"
                    title={`Open the full ${focus.industry} roster in the scanner`}
                  >
                    Open roster <IconOpen />
                  </Link>
                </div>

                {/* One headline number (what actually matters), a breadth bar
                    for weight, secondary stats as plain inline text -- not
                    four identical bordered boxes. */}
                <div className="flex items-baseline gap-2 px-3 pt-3">
                  <span className={`font-data text-[28px] font-semibold leading-none tabular-nums ${changeClass(focus.median_change_pct)}`}>
                    {fmtPct(focus.median_change_pct)}
                  </span>
                  <span className="text-[11px] text-muted">median move</span>
                </div>

                <div className="px-3 pt-2.5">
                  <BreadthBar adv={focus.advancers} dec={focus.decliners} />
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2.5 font-data text-[11px] text-secondary">
                  <span>
                    {focus.advancers}<span className="text-up">▲</span> {focus.decliners}<span className="text-down">▼</span>
                  </span>
                  <span className="text-border">·</span>
                  <span>
                    <span className="font-semibold text-primary">{fmtPct(focus.hot_pct).replace("+", "")}</span> hot
                  </span>
                  <span className="text-border">·</span>
                  <span>{focus.hot_count}/{focus.stock_count} names</span>
                  <span className="text-border">·</span>
                  <span>
                    avg <span className={changeClass(focus.avg_change_pct)}>{fmtPct(focus.avg_change_pct)}</span>
                  </span>
                </div>
              </div>
            )}

            <PulseStockBlotter
              retLabel={retLabel}
              drivers={drivers}
              overall={overallGainers.slice(0, 40)}
              weak={weakInGroup}
              industry={focus?.industry ?? null}
              tradingDate={tradingDate}
            />
          </aside>
        </div>
      </div>
    </AppShell>
  );
}

function wash(pct: number): string {
  const t = Math.min(0.5, Math.abs(pct) / 8);
  const ink = pct >= 0 ? "var(--up)" : "var(--down)";
  return `color-mix(in srgb, ${ink} ${t * 100}%, var(--bg-surface))`;
}

/** Advancers vs decliners as a proportion bar — is the whole group moving, or
 * just two names carrying the median? */
function BreadthBar({ adv, dec }: { adv: number; dec: number }) {
  const total = Math.max(1, adv + dec);
  const advPct = (adv / total) * 100;
  return (
    <span
      className="flex h-1.5 w-full overflow-hidden rounded-full bg-hover"
      title={`${adv} advancing · ${dec} declining`}
      aria-hidden
    >
      <span className="h-full bg-up" style={{ width: `${advPct}%` }} />
      <span className="h-full bg-down" style={{ width: `${100 - advPct}%` }} />
    </span>
  );
}

/** Replaces the heatmap: one scannable row per industry, sorted by the active
 * rank. Encodes magnitude (median), participation (breadth bar + hot fraction),
 * and who's carrying it (driver tickers) — click the name to open the full
 * roster in the scanner. */
function IndustryLadder({
  rows,
  focus,
  retLabel,
  onPick,
  onHover,
}: {
  rows: IndustryDay[];
  focus: string | null;
  retLabel: string;
  onPick: (row: IndustryDay) => void;
  onHover: (name: string | null) => void;
}) {
  if (!rows.length) {
    return <p className="py-10 text-center text-sm text-secondary">No industries match these filters.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => {
        const on = focus === row.industry;
        const drivers = (row.qualifiers?.length ? row.qualifiers : row.top_gainers).slice(0, 3);
        return (
          <li
            key={row.industry}
            onMouseEnter={() => onHover(row.industry)}
            onMouseLeave={() => onHover(null)}
            className={`group flex items-center gap-3 px-3 py-2 ${on ? "bg-active-wash" : "hover:bg-hover"}`}
            style={on ? { boxShadow: "inset 2px 0 0 var(--active-mark)" } : undefined}
          >
            <span className="w-6 shrink-0 text-right font-data text-[11px] tabular-nums text-muted">{row.rank}</span>

            <button
              type="button"
              onClick={() => onPick(row)}
              className="flex min-w-0 flex-1 flex-col items-start text-left"
            >
              <span className="flex w-full items-center gap-1.5">
                <Link
                  href={industryHref(row.industry)}
                  onClick={(e) => e.stopPropagation()}
                  className="truncate text-[13px] font-semibold text-primary hover:text-active-mark hover:underline"
                  title={`Open ${row.industry} in the scanner`}
                >
                  {row.industry}
                </Link>
                <IconOpen className="shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
              <span className="truncate font-data text-[10px] text-muted">{row.sector ?? "—"}</span>
            </button>

            <div className="hidden w-24 shrink-0 flex-col gap-1 sm:flex">
              <BreadthBar adv={row.advancers} dec={row.decliners} />
              <span className="font-data text-[10px] tabular-nums text-muted">
                {row.advancers}▲ {row.decliners}▼
              </span>
            </div>

            <span
              className="hidden w-16 shrink-0 rounded bg-hover px-1.5 py-0.5 text-center font-data text-[10px] font-semibold tabular-nums text-secondary md:inline-block"
              title={`${row.hot_count} of ${row.stock_count} names hot`}
            >
              {row.hot_count}/{row.stock_count}
            </span>

            <span className={`w-16 shrink-0 text-right font-data text-[13px] font-semibold tabular-nums ${changeClass(row.median_change_pct)}`}>
              {fmtPct(row.median_change_pct)}
            </span>

            <span className="hidden min-w-0 basis-[168px] items-center gap-1.5 lg:flex" title={`Top movers (${retLabel})`}>
              {drivers.map((d) => (
                <Link
                  key={d.symbol}
                  href={`/stock/${encodeURIComponent(d.symbol)}`}
                  onClick={(e) => e.stopPropagation()}
                  className="truncate font-data text-[10px] font-semibold text-secondary hover:text-active-mark hover:underline"
                >
                  {d.symbol}
                  <span className={`ml-0.5 ${changeClass(d.change_pct)}`}>{fmtPct(d.change_pct).replace("+", "")}</span>
                </Link>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function FilterGroup({
  label,
  title,
  children,
}: {
  label: string;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-1.5" title={title}>
      <span className="text-[11px] text-muted">{label}</span>
      {children}
    </label>
  );
}

const HOT_PRESETS = [5, 10, 15];

function HotCutoff({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const preset = HOT_PRESETS.includes(value) ? String(value) : "custom";
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const n = Number(draft);
    if (!Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    onChange(Math.max(0, Math.min(80, Math.round(n))));
  };

  return (
    <div className="flex items-center gap-1">
      <Select
        label="Hot cutoff"
        className="w-[76px]"
        value={preset}
        onChange={(v) => {
          if (v === "custom") {
            onChange(HOT_PRESETS.includes(value) ? 3 : value);
            return;
          }
          onChange(Number(v));
        }}
        options={OPT([["5", "5%"], ["10", "10%"], ["15", "15%"], ["custom", "Custom"]])}
      />
      {preset === "custom" && (
        <input
          type="number"
          min={0}
          max={80}
          step={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className="w-14 rounded-md border border-border bg-page px-1.5 py-1.5 font-data text-[12px] text-primary"
          aria-label="Custom hot cutoff percent"
        />
      )}
    </div>
  );
}

function PulseStockBlotter({
  retLabel,
  drivers,
  overall,
  weak,
  industry,
  tradingDate,
}: {
  retLabel: string;
  drivers: IndustryDayStock[];
  overall: IndustryDayStock[];
  weak: IndustryDayStock[];
  industry: string | null;
  tradingDate: string | undefined;
}) {
  type Tab = "drivers" | "overall" | "weak";
  const [tab, setTab] = useState<Tab>("drivers");
  const [view, setView] = useState<"table" | "charts">("table");

  useEffect(() => {
    setTab("drivers");
  }, [industry]);

  const tabs: { id: Tab; label: string; rows: IndustryDayStock[]; empty: string; file: string }[] = [
    {
      id: "drivers",
      label: "Drivers",
      rows: drivers,
      empty: "No names pass the cutoff.",
      file: `aether-drivers-${industry ?? "none"}-${tradingDate ?? "asof"}.csv`,
    },
    {
      id: "overall",
      label: "Overall",
      rows: overall,
      empty: "No overall gainers.",
      file: `aether-overall-${tradingDate ?? "asof"}.csv`,
    },
    {
      id: "weak",
      label: "Weak",
      rows: weak,
      empty: "No weak names.",
      file: `aether-weak-${industry ?? "none"}-${tradingDate ?? "asof"}.csv`,
    },
  ];

  const active = tabs.find((t) => t.id === tab) ?? tabs[0];

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1.5">
        <div className="flex overflow-hidden rounded-md border border-border">
          {tabs.map((t) => {
            const on = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-2.5 py-1 text-[12px] font-semibold ${
                  on ? "is-selected-slab" : ""
                }`}
                style={on ? undefined : { color: "var(--text-secondary)" }}
              >
                {t.label}
                <span className="ml-1 font-data text-[10px] opacity-70">{t.rows.length}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex overflow-hidden rounded-md border border-border">
            <button
              type="button"
              title="Table"
              onClick={() => setView("table")}
              className={`flex items-center justify-center px-2 py-1 ${view === "table" ? "is-selected-slab" : ""}`}
              style={view === "table" ? undefined : { color: "var(--text-secondary)" }}
            >
              <IconTable />
            </button>
            <button
              type="button"
              title="Charts"
              onClick={() => setView("charts")}
              className={`flex items-center justify-center px-2 py-1 ${view === "charts" ? "is-selected-slab" : ""}`}
              style={view === "charts" ? undefined : { color: "var(--text-secondary)" }}
            >
              <IconCandles />
            </button>
          </div>
          <DeskActions
            symbols={active.rows.map((r) => r.symbol)}
            onExport={() => exportPulseCsv(active.file, active.rows, retLabel)}
            dense
          />
        </div>
      </div>
      {/* Fixed body: height comes from parent column, not from row count */}
      <div className="min-h-0 flex-1 overflow-auto">
        {!active.rows.length ? (
          <p className="flex h-full items-center justify-center px-3 text-center text-[12px] text-secondary">
            {active.empty}
          </p>
        ) : view === "charts" ? (
          <ChartGrid items={active.rows.map((r) => ({ symbol: r.symbol, label: fmtPct(r.change_pct) }))} />
        ) : (
          <StockBlotterTable retLabel={retLabel} rows={active.rows} rowKey={tab} />
        )}
      </div>
    </section>
  );
}

function StockBlotterTable({
  retLabel,
  rows,
  rowKey,
}: {
  retLabel: string;
  rows: IndustryDayStock[];
  rowKey: string;
}) {
  return (
    <table className="desk-table">
      <thead>
        <tr>
          <th className="num">#</th>
          <th>Symbol</th>
          <th>Name</th>
          <th className="num">{retLabel}</th>
          <th className="num">RS</th>
          <th className="num">Close</th>
          <th className="num">Vol</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${rowKey}-${r.symbol}`} style={{ cursor: "default" }}>
            <td className="num font-data text-muted">{i + 1}</td>
            <td className="font-data text-[13px] font-bold">
              <StockLink symbol={r.symbol} />
            </td>
            <td className="max-w-[140px] truncate text-[12px] text-secondary" title={r.name}>
              {r.name}
            </td>
            <td className={`num font-data font-semibold ${changeClass(r.change_pct)}`}>
              {fmtPct(r.change_pct)}
            </td>
            <td className="num font-data">{r.rs_rating ?? "—"}</td>
            <td className="num font-data">{r.close != null ? fmtPrice(r.close) : "—"}</td>
            <td className="num font-data text-secondary">
              {r.volume != null ? fmtVolume(r.volume) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
