"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ChartGrid } from "@/components/charts/ChartGrid";
import { IconCandles, IconTable } from "@/components/charts/LayoutIcons";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type IndustryDay, type IndustryDayStock } from "@/lib/api";
import { exportPulseCsv } from "@/lib/exportDesk";
import { changeClass, fmtDateShort, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";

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
        setSelected((prev) => {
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
      tradingDate={tradingDate}
      dates={dates}
      onDateChange={(d) => {
        setTradingDate(d);
        void load({ date: d });
      }}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {tradingDate && (
            <span className="font-data text-[12px] text-secondary">
              As of {fmtDateShort(tradingDate)}
            </span>
          )}
          <DeskActions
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

        <div className="rounded-xl border border-border bg-surface px-3 py-2.5">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2 text-[12px]">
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
                    style={{
                      color: rankBy === m.key ? "var(--accent-ink)" : "var(--text-secondary)",
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </FilterGroup>

            <FilterGroup label="Hot cutoff">
              <div className="flex flex-wrap gap-1">
                {[0, 5, 10, 15].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setMinPct(p);
                      void load({ pct: p });
                    }}
                    className={`rounded-md border px-2.5 py-1 font-data text-[12px] ${
                      minPct === p ? "is-selected-slab" : ""
                    }`}
                    style={{
                      borderColor: minPct === p ? "var(--accent-ink)" : "var(--border)",
                      color: minPct === p ? "var(--accent-ink)" : "var(--text-secondary)",
                    }}
                  >
                    {p === 0 ? "Any" : `>${p}%`}
                  </button>
                ))}
              </div>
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
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StripChip k="Industries matching" v={String(breadth.n)} />
          <StripChip k="Advancers" v={String(breadth.adv)} />
          <StripChip k="Decliners" v={String(breadth.dec)} />
          <StripChip k="Avg Hot %" v={`${breadth.hotAvg.toFixed(1)}%`} />
          <StripChip
            k="Avg Median"
            v={fmtPct(breadth.medAvg)}
            tone={breadth.medAvg >= 0 ? "up" : "down"}
          />
        </div>

        {error && <p className="text-sm text-down">{error}</p>}
        {loading && !rows.length && <DeskLoader label="Loading industries" />}

        <div className="grid h-[calc(100vh-200px)] min-h-[420px] gap-3 lg:grid-cols-[140px_minmax(0,1.2fr)_minmax(380px,1.1fr)]">
          <aside className="h-full overflow-y-auto rounded-xl border border-border bg-surface p-2">
            <h2 className="px-2 py-2 text-sm font-semibold text-primary">Sectors</h2>
            <button
              type="button"
              onClick={() => setSectorFilter("all")}
              className={`mb-0.5 w-full rounded-md px-2 py-2 text-left text-[13px] font-medium ${
                sectorFilter === "all" ? "is-selected-slab" : ""
              }`}
              style={{
                color: sectorFilter === "all" ? "var(--accent-ink)" : "var(--text-secondary)",
              }}
            >
              All ({rows.length})
            </button>
            {sectors.map((s) => {
              const n = rows.filter((r) => r.sector === s).length;
              const on = sectorFilter === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSectorFilter(s)}
                  className={`mb-0.5 w-full truncate rounded-md px-2 py-2 text-left text-[13px] font-medium ${
                    on ? "is-selected-slab" : ""
                  }`}
                  style={{
                    color: on ? "var(--accent-ink)" : "var(--text-secondary)",
                  }}
                  title={s}
                >
                  {s} ({n})
                </button>
              );
            })}
          </aside>

          <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface">
            <div className="shrink-0 border-b border-border bg-surface px-3 py-2.5">
              <h2 className="text-sm font-semibold text-primary">Industries</h2>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Industry</th>
                  <th>Sector</th>
                  <th className="num">Hot %</th>
                  <th className="num">In / N</th>
                  <th className="num">Median</th>
                  <th className="num">Avg</th>
                  <th className="num">Adv</th>
                  <th className="num">Dec</th>
                  <th className="num">Max</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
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
    <div className="flex flex-col gap-1">
      <span
        className="text-[11px] font-semibold uppercase tracking-wide text-secondary"
        title={title}
      >
        {label}
      </span>
      {children}
    </div>
  );
}

function StripChip({
  k,
  v,
  tone,
}: {
  k: string;
  v: string;
  tone?: "up" | "down";
}) {
  return (
    <div className="rounded-md border border-border bg-surface px-2.5 py-1.5">
      <span className="mr-1.5 text-[11px] text-secondary">{k}</span>
      <span
        className={`font-data text-[13px] font-semibold ${
          tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""
        }`}
      >
        {v}
      </span>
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
    <section
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-surface"
      style={tab === "drivers" ? { borderColor: "var(--accent-ink)" } : undefined}
    >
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
                style={{
                  color: on ? "var(--accent-ink)" : "var(--text-secondary)",
                }}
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
              className="flex items-center justify-center px-2 py-1"
              style={{
                background: view === "table" ? "var(--accent)" : "transparent",
                color: view === "table" ? "var(--accent-ink)" : "var(--text-secondary)",
              }}
            >
              <IconTable />
            </button>
            <button
              type="button"
              title="Charts"
              onClick={() => setView("charts")}
              className="flex items-center justify-center px-2 py-1"
              style={{
                background: view === "charts" ? "var(--accent)" : "transparent",
                color: view === "charts" ? "var(--accent-ink)" : "var(--text-secondary)",
              }}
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
