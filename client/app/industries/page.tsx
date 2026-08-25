"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ChartGrid } from "@/components/charts/ChartGrid";
import { IconCandles, IconGrid4, IconTable } from "@/components/charts/LayoutIcons";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type IndustryDay, type IndustryDayStock } from "@/lib/api";
import { deskParam } from "@/lib/deskQuery";
import { exportPulseCsv } from "@/lib/exportDesk";
import { changeClass, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";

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
  const [pane, setPane] = useState<"heat" | "table">("heat");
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
      fill
      tradingDate={tradingDate}
      dates={dates}
      onDateChange={(d) => {
        setTradingDate(d);
        void load({ date: d });
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="shrink-0 rounded-xl border border-border bg-surface px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px]">
            <FilterGroup label="Time">
              <select
                value={window}
                onChange={(e) => {
                  const v = e.target.value as WindowKey;
                  setWindow(v);
                  void load({ win: v });
                }}
                className="rounded-md border border-border bg-page px-2 py-1.5 font-data text-[12px]"
              >
                <option value="1d">1 day</option>
                <option value="1w">1 week</option>
                <option value="1m">1 month</option>
              </select>
            </FilterGroup>

            <FilterGroup
              label="Rank by"
              title="Hot % = share of industry names above the cutoff. Median = middle stock’s return."
            >
              <div className="flex rounded-md border border-border p-0.5">
                {(
                  [
                    { key: "hot" as const, label: "Cluster (Hot %)" },
                    { key: "median" as const, label: "Typical (Median)" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => {
                      setRankBy(m.key);
                      void load({ mode: m.key });
                    }}
                    className={`rounded px-2.5 py-1 text-[12px] font-semibold ${
                      rankBy === m.key ? "is-selected-slab" : ""
                    }`}
                    style={rankBy === m.key ? undefined : { color: "var(--text-secondary)" }}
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
              <select
                value={minStocks}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMinStocks(v);
                  void load({ min: v });
                }}
                className="rounded-md border border-border bg-page px-2 py-1.5 font-data text-[12px] text-primary"
              >
                {[1, 2, 3, 5, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}+
                  </option>
                ))}
              </select>
            </FilterGroup>

            <FilterGroup label="Market cap ₹Cr">
              <select
                value={minMcap}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMinMcap(v);
                  void load({ mcap: v });
                }}
                className="rounded-md border border-border bg-page px-2 py-1.5 font-data text-[12px] text-primary"
              >
                <option value={0}>Any</option>
                <option value={500}>≥ 500</option>
                <option value={1000}>≥ 1000</option>
                <option value={5000}>≥ 5000</option>
                <option value={10000}>≥ 10000</option>
              </select>
            </FilterGroup>

            <FilterGroup label="Traded ₹Cr">
              <select
                value={minTv}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMinTv(v);
                  void load({ tv: v });
                }}
                className="rounded-md border border-border bg-page px-2 py-1.5 font-data text-[12px] text-primary"
              >
                <option value={0}>Any</option>
                <option value={1}>≥ 1</option>
                <option value={5}>≥ 5</option>
                <option value={10}>≥ 10</option>
                <option value={25}>≥ 25</option>
              </select>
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
          </div>
        </div>

        {error && <p className="text-sm text-down">{error}</p>}
        {loading && !rows.length && <DeskLoader label="Loading industries" />}

        <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[140px_minmax(0,1.2fr)_minmax(380px,1.1fr)]">
          <aside className="h-full overflow-y-auto rounded-xl border border-border bg-surface p-2">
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

          <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface">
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
                  title="Heat"
                  onClick={() => setPane("heat")}
                  className={`flex items-center justify-center px-2 py-1 ${pane === "heat" ? "is-selected-slab" : ""}`}
                  style={pane === "heat" ? undefined : { color: "var(--text-secondary)" }}
                >
                  <IconGrid4 />
                </button>
                <button
                  type="button"
                  title="Table"
                  onClick={() => setPane("table")}
                  className={`flex items-center justify-center px-2 py-1 ${pane === "table" ? "is-selected-slab" : ""}`}
                  style={pane === "table" ? undefined : { color: "var(--text-secondary)" }}
                >
                  <IconTable />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {pane === "heat" ? (
                <IndustryHeat
                  rows={filtered}
                  focus={focus?.industry ?? null}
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

          <aside className="flex h-full min-h-0 flex-col gap-2 overflow-hidden">
            {focus && (
              <div className="shrink-0 rounded-xl border border-border bg-surface p-3">
                <h3 className="text-lg font-semibold leading-tight tracking-tight">{focus.industry}</h3>
                <p className="text-[12px] text-secondary">{focus.sector}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <FocusMetric
                    label="Hot %"
                    value={fmtPct(focus.hot_pct).replace("+", "")}
                    accent
                  />
                  <FocusMetric label="Median" value={fmtPct(focus.median_change_pct)} />
                  <FocusMetric label="Avg" value={fmtPct(focus.avg_change_pct)} />
                  <FocusMetric
                    label="A / D"
                    value={`${focus.advancers} / ${focus.decliners}`}
                  />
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

function IndustryHeat({
  rows,
  focus,
  onPick,
  onHover,
}: {
  rows: IndustryDay[];
  focus: string | null;
  onPick: (row: IndustryDay) => void;
  onHover: (name: string | null) => void;
}) {
  if (!rows.length) {
    return <p className="py-10 text-center text-sm text-secondary">No industries match these filters.</p>;
  }
  return (
    <div className="flex min-h-full flex-wrap content-start gap-1 p-2">
      {rows.map((row) => {
        const med = parseFloat(row.median_change_pct) || 0;
        const on = focus === row.industry;
        const weight = Math.max(2, Math.sqrt(Math.max(1, row.stock_count)));
        return (
          <button
            key={row.industry}
            type="button"
            onClick={() => onPick(row)}
            onMouseEnter={() => onHover(row.industry)}
            onMouseLeave={() => onHover(null)}
            className="flex min-h-[4.5rem] min-w-[7.5rem] flex-col justify-between rounded-lg px-2 py-1.5 text-left"
            style={{
              flex: `${weight} 1 ${weight * 18}px`,
              background: wash(med),
              boxShadow: on ? "inset 0 0 0 1.5px var(--text-primary)" : "inset 0 0 0 1px var(--border)",
            }}
          >
            <span className="line-clamp-2 text-[12px] font-medium leading-tight tracking-tight">{row.industry}</span>
            <span className="flex items-baseline justify-between gap-2">
              <span className={`font-data text-[13px] font-semibold ${changeClass(row.median_change_pct)}`}>
                {fmtPct(row.median_change_pct)}
              </span>
              <span className="font-data text-[10px] text-muted">
                {row.hot_count}/{row.stock_count}
              </span>
            </span>
          </button>
        );
      })}
    </div>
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
      <select
        value={preset}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "custom") {
            onChange(HOT_PRESETS.includes(value) ? 3 : value);
            return;
          }
          onChange(Number(v));
        }}
        className="rounded-md border border-border bg-page px-2 py-1.5 font-data text-[12px] text-primary"
      >
        <option value="5">5%</option>
        <option value="10">10%</option>
        <option value="15">15%</option>
        <option value="custom">Custom</option>
      </select>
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

function FocusMetric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div
      className="rounded-lg px-2.5 py-2"
      style={{
        background: accent ? "var(--charcoal)" : "var(--bg-page)",
        color: accent ? "#fff" : undefined,
      }}
    >
      <div className="text-[10px] font-semibold uppercase tracking-wide opacity-70">{label}</div>
      <div className={`font-data text-[15px] font-semibold ${accent ? "text-accent" : ""}`}>
        {value}
      </div>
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
