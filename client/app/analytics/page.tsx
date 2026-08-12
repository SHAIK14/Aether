"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader, DeskLoaderBlock } from "@/components/ui/DeskLoader";
import {
  api,
  type StructureIndustry,
  type StructureLens,
  type StructureSector,
  type StructureStock,
} from "@/lib/api";
import { downloadCsv } from "@/lib/exportDesk";
import { changeClass, fmtDateShort, fmtPct } from "@/lib/format";

type MaPeriod = 50 | 200;

const LENSES: {
  id: StructureLens;
  label: string;
  question: string;
  blurb: string;
}[] = [
  {
    id: "near52w",
    label: "Near 52W",
    question: "Still pressed against highs?",
    blurb:
      "Share of names within X% of 52-week high (max high ~365d). High % = crowded near peaks.",
  },
  {
    id: "rs",
    label: "Relative strength",
    question: "Outrunning the universe?",
    blurb:
      "IBD-style RS 1–99 (weighted 63/126/189/252 sessions). Score = % with RS ≥ cutoff.",
  },
  {
    id: "ma",
    label: "Above MA",
    question: "Trend still intact?",
    blurb: "% of names with close above SMA50 or SMA200 from our EOD closes.",
  },
];

function scoreLabel(lens: StructureLens, maPeriod: MaPeriod): string {
  if (lens === "near52w") return "Near%";
  if (lens === "rs") return "Strong%";
  return `>SMA${maPeriod}`;
}

/** Discrete 0–100 LED meter — ink only (no blue/teal fight with lime slab). */
function ScoreMeter({
  pct,
  active,
  cells = 20,
}: {
  pct: number;
  active?: boolean;
  cells?: number;
}) {
  const clamped = Math.min(100, Math.max(0, pct));
  const filled = Math.round((clamped / 100) * cells);
  const on = !!active;
  return (
    <div
      className="flex h-2.5 w-full items-stretch gap-px"
      title={`${clamped.toFixed(1)}%`}
      aria-label={`${clamped.toFixed(0)} percent`}
    >
      {Array.from({ length: cells }, (_, i) => {
        const lit = i < filled;
        return (
          <span
            key={i}
            className="min-w-0 flex-1 rounded-[1px] transition-colors duration-200"
            style={{
              background: lit
                ? on
                  ? "var(--accent-ink)"
                  : "var(--text-primary)"
                : on
                  ? "rgba(0,0,0,0.14)"
                  : "var(--track)",
            }}
          />
        );
      })}
    </div>
  );
}

export default function AnalyticsPage() {
  const [lens, setLens] = useState<StructureLens>("near52w");
  const [threshold, setThreshold] = useState(5);
  const [rsMin, setRsMin] = useState(80);
  const [maPeriod, setMaPeriod] = useState<MaPeriod>(200);
  const [hitsOnly, setHitsOnly] = useState(true);

  const [sectors, setSectors] = useState<StructureSector[]>([]);
  const [industries, setIndustries] = useState<StructureIndustry[]>([]);
  const [stocks, setStocks] = useState<StructureStock[]>([]);
  const [selectedSector, setSelectedSector] = useState<string | null>(null);
  const [selectedIndustry, setSelectedIndustry] = useState<string | null>(null);
  const [tradingDate, setTradingDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingSide, setLoadingSide] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const metric = scoreLabel(lens, maPeriod);

  const maxScore = useMemo(
    () => Math.max(1, ...sectors.map((s) => parseFloat(s.score_pct) || 0)),
    [sectors]
  );

  const lensParams = useMemo(
    () => ({
      lens,
      threshold,
      rsMin,
      maPeriod,
      view: "nse" as const,
    }),
    [lens, threshold, rsMin, maPeriod]
  );

  const loadDrill = useCallback(
    async (sector: string, industry?: string | null, onlyHits?: boolean) => {
      setLoadingSide(true);
      setError(null);
      try {
        const [inds, sts] = await Promise.all([
          api.structureIndustries(sector, lensParams),
          api.structureStocks(sector, {
            ...lensParams,
            industry: industry ?? undefined,
            hitsOnly: onlyHits ?? hitsOnly,
          }),
        ]);
        setIndustries(inds.industries);
        setStocks(sts.stocks);
      } catch {
        setError("Failed to load sector drill-down.");
        setIndustries([]);
        setStocks([]);
      } finally {
        setLoadingSide(false);
      }
    },
    [lensParams, hitsOnly]
  );

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await api.structureSectors(lensParams);
        setSectors(res.sectors);
        setTradingDate(res.trading_date);

        const keep =
          selectedSector && res.sectors.some((s) => s.sector === selectedSector)
            ? selectedSector
            : res.sectors[0]?.sector ?? null;

        if (keep) {
          const industryKeep =
            keep === selectedSector ? selectedIndustry : null;
          setSelectedSector(keep);
          if (keep !== selectedSector) setSelectedIndustry(null);
          await loadDrill(keep, industryKeep);
        } else {
          setSelectedSector(null);
          setSelectedIndustry(null);
          setIndustries([]);
          setStocks([]);
        }
      } catch {
        setError("Could not load structure analytics. Need EOD prices (+ daily_metrics for RS/MA).");
        setSectors([]);
        setSelectedSector(null);
        setSelectedIndustry(null);
        setIndustries([]);
        setStocks([]);
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lensParams]);

  const onSectorClick = async (sector: string) => {
    setSelectedSector(sector);
    setSelectedIndustry(null);
    await loadDrill(sector, null);
  };

  const onIndustryClick = async (industry: string) => {
    if (!selectedSector) return;
    setSelectedIndustry(industry);
    await loadDrill(selectedSector, industry);
  };

  const reloadStocks = async (only: boolean) => {
    setHitsOnly(only);
    if (!selectedSector) return;
    await loadDrill(selectedSector, selectedIndustry, only);
  };

  const focusSector = selectedSector
    ? sectors.find((s) => s.sector === selectedSector) ?? null
    : null;

  /** Contrib% = this industry's hits / all hits in the sector (who drives the sector score). */
  const industriesWithContrib = useMemo(() => {
    const sectorHits = industries.reduce((a, i) => a + i.hit_count, 0);
    return industries.map((i) => ({
      ...i,
      contrib_pct:
        sectorHits > 0 ? (i.hit_count / sectorHits) * 100 : 0,
    }));
  }, [industries]);

  const exportStocks = () => {
    downloadCsv(
      `aether-sector-stocks-${selectedSector ?? "none"}-${tradingDate ?? "asof"}.csv`,
      [
        "symbol",
        "name",
        "industry",
        "rs",
        "vs_52w",
        "1d",
        "1w",
        "1m",
        "vs_sma50",
        "vs_sma200",
      ],
      stocks.map((s) => [
        s.symbol,
        s.name,
        s.industry,
        s.rs_rating ?? "",
        s.pct_from_52w_high ?? "",
        s.change_pct_1d ?? "",
        s.change_pct_1w ?? "",
        s.change_pct_1m ?? "",
        s.pct_vs_sma50 ?? "",
        s.pct_vs_sma200 ?? "",
      ])
    );
  };

  return (
    <AppShell dense>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {tradingDate && (
            <span className="font-data text-[12px] text-secondary">
              As of {fmtDateShort(tradingDate)}
            </span>
          )}
          <DeskActions
            symbols={stocks.map((s) => s.symbol)}
            onExport={exportStocks}
          />
        </div>

        <div className="rounded-xl border border-border bg-surface p-1">
          <div className="grid gap-1 sm:grid-cols-3">
            {LENSES.map((l) => {
              const on = lens === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setLens(l.id)}
                  title={l.blurb}
                  className={`rounded-lg px-3 py-2.5 text-left transition-colors ${
                    on ? "is-selected-slab" : ""
                  }`}
                  style={{
                    color: on ? "var(--accent-ink)" : "var(--text-primary)",
                  }}
                >
                  <div className="text-sm font-semibold">{l.label}</div>
                  <div
                    className="mt-0.5 text-[11px] leading-snug"
                    style={{
                      color: on ? "var(--accent-ink)" : "var(--text-secondary)",
                      opacity: on ? 0.85 : 1,
                    }}
                  >
                    {l.question}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface px-3 py-2.5">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2 text-[12px]">
            {lens === "near52w" && (
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-medium uppercase tracking-wide text-muted">
                  Within 52W high
                </span>
                <select
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="rounded-md border border-border bg-page px-2 py-1.5 font-data text-[12px]"
                >
                  {[3, 5, 8, 10, 15].map((n) => (
                    <option key={n} value={n}>
                      −{n}%
                    </option>
                  ))}
                </select>
              </label>
            )}
            {lens === "rs" && (
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-medium uppercase tracking-wide text-muted">
                  RS cutoff
                </span>
                <select
                  value={rsMin}
                  onChange={(e) => setRsMin(Number(e.target.value))}
                  className="rounded-md border border-border bg-page px-2 py-1.5 font-data text-[12px]"
                >
                  {[50, 60, 70, 80, 90].map((n) => (
                    <option key={n} value={n}>
                      ≥ {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {lens === "ma" && (
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-medium uppercase tracking-wide text-muted">
                  Moving average
                </span>
                <div className="flex rounded-md border border-border p-0.5">
                  {([50, 200] as MaPeriod[]).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMaPeriod(n)}
                      className={`rounded px-2.5 py-1 font-data text-[12px] font-semibold ${
                        maPeriod === n ? "is-selected-slab" : ""
                      }`}
                      style={maPeriod === n ? undefined : { color: "var(--text-secondary)" }}
                    >
                      SMA{n}
                    </button>
                  ))}
                </div>
              </label>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-medium uppercase tracking-wide text-muted">
                Stock list
              </span>
              <div className="flex rounded-md border border-border p-0.5">
                <button
                  type="button"
                  onClick={() => void reloadStocks(true)}
                  className={`rounded px-2.5 py-1 text-[12px] font-semibold ${
                    hitsOnly ? "is-selected-slab" : ""
                  }`}
                  style={{
                    color: hitsOnly ? "var(--accent-ink)" : "var(--text-secondary)",
                  }}
                >
                  Hits only
                </button>
                <button
                  type="button"
                  onClick={() => void reloadStocks(false)}
                  className={`rounded px-2.5 py-1 text-[12px] font-semibold ${
                    !hitsOnly ? "is-selected-slab" : ""
                  }`}
                  style={{
                    color: !hitsOnly ? "var(--accent-ink)" : "var(--text-secondary)",
                  }}
                >
                  All names
                </button>
              </div>
            </label>
          </div>
        </div>

        {error && (
          <div className="rounded-md border border-down/30 bg-down/5 px-4 py-2 text-sm text-down">
            {error}
          </div>
        )}

        {loading ? (
          <DeskLoaderBlock label="Loading sectors" />
        ) : (
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1.1fr)_minmax(340px,0.9fr)]">
            <section className="flex max-h-[calc(100vh-260px)] flex-col overflow-hidden rounded-xl border border-border bg-surface">
              <div className="shrink-0 border-b border-border px-4 py-2.5">
                <h2 className="text-sm font-semibold text-primary">Sectors · {metric}</h2>
              </div>
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2.5">
                {sectors.map((s) => {
                  const pct = parseFloat(s.score_pct) || 0;
                  const active = selectedSector === s.sector;
                  const vsLead = maxScore > 0 ? (pct / maxScore) * 100 : 0;
                  return (
                    <button
                      key={s.sector}
                      type="button"
                      onClick={() => void onSectorClick(s.sector)}
                      className={`w-full rounded-md px-3 py-2 text-left transition-colors ${
                        active ? "is-selected-slab" : "hover:bg-hover"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-primary">{s.sector}</span>
                        <span className="font-data font-semibold text-primary">
                          {pct.toFixed(0)}%
                        </span>
                      </div>
                      <ScoreMeter pct={pct} active={active} />
                      {/* Relative-to-leader — same ink family, no second accent */}
                      <div
                        className="mt-1 h-0.5 overflow-hidden rounded-full"
                        style={{
                          background: active ? "rgba(0,0,0,0.12)" : "var(--track)",
                        }}
                      >
                        <div
                          className="h-full rounded-full transition-[width] duration-300"
                          style={{
                            width: `${Math.max(2, vsLead)}%`,
                            background: active
                              ? "rgba(0,0,0,0.35)"
                              : "var(--text-muted)",
                          }}
                        />
                      </div>
                      <div className="mt-1 flex justify-between font-data text-[11px] text-secondary">
                        <span>
                          {s.hit_count}/{s.total} · {s.industry_count} industries
                        </span>
                        {s.median_rs != null && <span>med RS {s.median_rs}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="flex max-h-[calc(100vh-260px)] flex-col gap-3 overflow-hidden">
              <section className="shrink-0 rounded-xl border border-border bg-surface px-4 py-3">
                <h2 className="text-sm font-semibold text-primary">
                  {selectedSector ?? "—"}
                </h2>
                {focusSector && (
                  <p className="mt-1 font-data text-[12px] text-secondary">
                    {metric} {parseFloat(focusSector.score_pct).toFixed(0)}% ·{" "}
                    {focusSector.hit_count}/{focusSector.total}
                    {focusSector.median_rs != null
                      ? ` · med RS ${focusSector.median_rs}`
                      : ""}
                  </p>
                )}
              </section>

              <section className="flex min-h-0 flex-[0.9] flex-col overflow-hidden rounded-xl border border-border bg-surface">
                <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2.5">
                  <div>
                    <h2 className="text-sm font-semibold text-primary">Industries</h2>
                    <p className="text-[11px] text-secondary">
                      {metric} = heat inside industry · Contrib = share of sector hits
                    </p>
                  </div>
                  <DeskActions
                    symbols={industriesWithContrib.map((i) => i.industry)}
                    onExport={() =>
                      downloadCsv(
                        `aether-industries-${selectedSector ?? "none"}.csv`,
                        [
                          "industry",
                          "score_pct",
                          "contrib_pct",
                          "hit_count",
                          "stock_count",
                          "median_rs",
                        ],
                        industriesWithContrib.map((i) => [
                          i.industry,
                          i.score_pct,
                          i.contrib_pct.toFixed(2),
                          i.hit_count,
                          i.stock_count,
                          i.median_rs ?? "",
                        ])
                      )
                    }
                    dense
                  />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {loadingSide && !industries.length ? (
                    <DeskLoader label="Loading industries" variant="fill" className="py-8" />
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Industry</th>
                          <th
                            className="num"
                            title="Share of names in this industry that pass the lens"
                          >
                            {metric}
                          </th>
                          <th
                            className="num"
                            title="This industry's hits as % of all hits in the sector"
                          >
                            Contrib
                          </th>
                          <th className="w-24" title="Contrib as LED share">
                            Share
                          </th>
                          <th className="num">n</th>
                          <th className="num">RS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {industriesWithContrib.map((i) => {
                          const on = selectedIndustry === i.industry;
                          return (
                          <tr
                            key={i.industry}
                            className={on ? "selected" : ""}
                            onClick={() => void onIndustryClick(i.industry)}
                          >
                            <td className="font-medium text-primary">{i.industry}</td>
                            <td className="num font-data font-semibold text-primary">
                              {parseFloat(i.score_pct).toFixed(1)}%
                            </td>
                            <td className="num font-data text-primary">
                              {i.contrib_pct.toFixed(1)}%
                            </td>
                            <td className="w-24 px-2">
                              <ScoreMeter pct={i.contrib_pct} active={on} cells={12} />
                            </td>
                            <td className="num font-data text-secondary">
                              {i.hit_count}/{i.stock_count}
                            </td>
                            <td className="num font-data text-secondary">
                              {i.median_rs ?? "—"}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>

              <section className="flex min-h-0 flex-[1.2] flex-col overflow-hidden rounded-xl border border-border bg-surface">
                <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2.5">
                  <div>
                    <h2 className="text-sm font-semibold text-primary">
                      Stocks
                      {selectedIndustry
                        ? ` · ${selectedIndustry}`
                        : selectedSector
                          ? ` · ${selectedSector}`
                          : ""}
                    </h2>
                    <p className="text-[11px] text-secondary">
                      Sorted by RS · {hitsOnly ? "hits only" : "all names"}
                    </p>
                  </div>
                  <DeskActions
                    symbols={stocks.map((s) => s.symbol)}
                    onExport={exportStocks}
                    dense
                  />
                </div>
                <div className="min-h-0 flex-1 overflow-x-auto overflow-y-auto">
                  {loadingSide && !stocks.length ? (
                    <DeskLoader label="Loading stocks" variant="fill" className="py-8" />
                  ) : stocks.length === 0 ? (
                    <p className="p-6 text-center text-sm text-secondary">
                      No names match — try All names or loosen the cutoff
                    </p>
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Symbol</th>
                          <th className="num">RS</th>
                          <th className="num">vs 52W</th>
                          <th className="num">1D</th>
                          <th className="num">1W</th>
                          <th className="num">1M</th>
                          {lens === "ma" && (
                            <th className="num">vs SMA{maPeriod}</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {stocks.map((s) => {
                          const vsMa =
                            maPeriod === 50 ? s.pct_vs_sma50 : s.pct_vs_sma200;
                          return (
                            <tr key={s.symbol} style={{ cursor: "default" }}>
                              <td>
                                <div className="font-data font-bold text-primary">
                                  <StockLink symbol={s.symbol} />
                                </div>
                                <div className="text-[10px] text-secondary">{s.industry}</div>
                              </td>
                              <td className="num font-data font-semibold text-primary">
                                {s.rs_rating ?? "—"}
                              </td>
                              <td className="num font-data text-primary">
                                {s.pct_from_52w_high != null
                                  ? fmtPct(s.pct_from_52w_high)
                                  : "—"}
                              </td>
                              <td
                                className={`num font-data ${
                                  s.change_pct_1d != null
                                    ? changeClass(s.change_pct_1d)
                                    : "text-muted"
                                }`}
                              >
                                {s.change_pct_1d != null ? fmtPct(s.change_pct_1d) : "—"}
                              </td>
                              <td
                                className={`num font-data ${
                                  s.change_pct_1w != null
                                    ? changeClass(s.change_pct_1w)
                                    : "text-muted"
                                }`}
                              >
                                {s.change_pct_1w != null ? fmtPct(s.change_pct_1w) : "—"}
                              </td>
                              <td
                                className={`num font-data ${
                                  s.change_pct_1m != null
                                    ? changeClass(s.change_pct_1m)
                                    : "text-muted"
                                }`}
                              >
                                {s.change_pct_1m != null ? fmtPct(s.change_pct_1m) : "—"}
                              </td>
                              {lens === "ma" && (
                                <td
                                  className={`num font-data ${
                                    vsMa != null ? changeClass(vsMa) : "text-muted"
                                  }`}
                                >
                                  {vsMa != null ? fmtPct(vsMa) : "—"}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
