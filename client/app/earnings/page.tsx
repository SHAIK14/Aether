"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { EarningsMonthCalendar } from "@/components/earnings/EarningsMonthCalendar";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, apiErrorMessage, type CorpDoc, type EarningsEvent } from "@/lib/api";
import { downloadCsv } from "@/lib/exportDesk";
import { useAdminSession } from "@/lib/useAdminSession";
import {
  expanderShare,
  fmtBroadcastAt,
  fmtCr,
  fmtMcap,
  printWhy,
  ymdLocal,
} from "@/lib/earnings";
import { StockLink } from "@/components/stock/StockLink";
import { reactionFor, useResultsReactions } from "@/lib/newsEngine/useResultsReactions";
import { Badge } from "@/components/ui/primitives";
import { changeClass, fmtPct } from "@/lib/format";

const QUALITY = ["excellent", "great", "good", "ok", "weak"] as const;
const FILTER_KEYS = ["all", ...QUALITY, "unrated", "upcoming"] as const;

type SortKey =
  | "symbol"
  | "when"
  | "tag"
  | "sales_yoy"
  | "pat_yoy"
  | "eps_yoy"
  | "opm_yoy"
  | "sales_qoq"
  | "pat_qoq"
  | "sales_cr"
  | "pat_cr"
  | "opm_pct"
  | "mcap"
  | "rs"
  | "vs52w"
  | "deliv"
  | "sector";

type SalesBand = "any" | "up" | "strong" | "weak";
type OpmBand = "any" | "up" | "strong" | "weak";
type McapBand = "any" | "500" | "1000" | "5000" | "10000";
type StatusBand = "all" | "filed" | "upcoming";

function monthBounds(anchor: Date): { from: string; to: string; label: string } {
  const y = anchor.getFullYear();
  const m = anchor.getMonth();
  const from = new Date(y, m, 1);
  const to = new Date(y, m + 1, 0);
  return {
    from: ymdLocal(from),
    to: ymdLocal(to),
    label: from.toLocaleString("en-IN", { month: "short", year: "numeric" }),
  };
}

function yoyPct(raw: string | null): string {
  if (raw == null) return "—";
  return fmtPct(parseFloat(raw) * 100);
}

function pp(raw: string | null): string {
  if (raw == null) return "—";
  const n = parseFloat(raw);
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(1)}pp`;
}

function num(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === "") return null;
  const n = typeof raw === "number" ? raw : parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

function surfacePill(on: boolean) {
  return on
    ? undefined
    : { background: "transparent", color: "var(--text-secondary)" };
}

function matchSalesBand(e: EarningsEvent, band: SalesBand): boolean {
  if (band === "any") return true;
  const v = num(e.sales_yoy);
  if (v == null) return false;
  if (band === "up") return v > 0;
  if (band === "strong") return v >= 0.1;
  return v <= -0.05;
}

function matchOpmBand(e: EarningsEvent, band: OpmBand): boolean {
  if (band === "any") return true;
  const v = num(e.opm_yoy_pp);
  if (v == null) return false;
  if (band === "up") return v > 0;
  if (band === "strong") return v >= 1;
  return v <= -1;
}

function matchMcap(e: EarningsEvent, band: McapBand): boolean {
  if (band === "any") return true;
  const v = num(e.market_cap_cr);
  if (v == null) return false;
  return v >= Number(band);
}

function sortValue(e: EarningsEvent, key: SortKey): string | number {
  switch (key) {
    case "symbol":
      return e.symbol;
    case "when":
      return e.broadcast_at ?? e.broadcast_date;
    case "tag":
      return e.status === "scheduled" ? "upcoming" : e.quality ?? "zzz";
    case "sales_yoy":
      return num(e.sales_yoy) ?? -999;
    case "pat_yoy":
      return num(e.pat_yoy) ?? -999;
    case "eps_yoy":
      return num(e.eps_yoy) ?? -999;
    case "opm_yoy":
      return num(e.opm_yoy_pp) ?? -999;
    case "sales_qoq":
      return num(e.sales_qoq) ?? -999;
    case "pat_qoq":
      return num(e.pat_qoq) ?? -999;
    case "sales_cr":
      return num(e.sales_cr) ?? -999;
    case "pat_cr":
      return num(e.pat_cr) ?? -999;
    case "opm_pct":
      return num(e.opm_pct) ?? -999;
    case "mcap":
      return num(e.market_cap_cr) ?? -999;
    case "rs":
      return e.rs_rating ?? -999;
    case "vs52w":
      return num(e.pct_from_52w_high) ?? -999;
    case "deliv":
      return num(e.delivery_pct) ?? -999;
    case "sector":
      return e.sector ?? "";
    default:
      return 0;
  }
}

export default function EarningsPage() {
  const { getToken, isAdmin } = useAdminSession();
  const [anchor, setAnchor] = useState(() => new Date());
  const [events, setEvents] = useState<EarningsEvent[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [formula, setFormula] = useState("");
  const [tab, setTab] = useState<"filed" | "docs">("filed");
  const [docs, setDocs] = useState<CorpDoc[]>([]);
  const [qFilter, setQFilter] = useState<string>("all");
  const [salesBand, setSalesBand] = useState<SalesBand>("any");
  const [opmBand, setOpmBand] = useState<OpmBand>("any");
  const [sectorFilter, setSectorFilter] = useState("all");
  const [mcapBand, setMcapBand] = useState<McapBand>("any");
  const [statusBand, setStatusBand] = useState<StatusBand>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "when",
    dir: "desc",
  });
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [showFormula, setShowFormula] = useState(false);
  const [calFollowFilters, setCalFollowFilters] = useState(true);

  const bounds = useMemo(() => monthBounds(anchor), [anchor]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, docsRes] = await Promise.all([
        api.earningsCalendar({ from: bounds.from, to: bounds.to }),
        api.documents({ from: bounds.from, to: bounds.to }).catch(() => ({ rows: [] as CorpDoc[] })),
      ]);
      setEvents(res.events);
      setCounts(res.counts);
      setFormula(res.formula);
      setDocs(docsRes.rows);
    } catch {
      setError("Could not load earnings calendar.");
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [bounds.from, bounds.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const sectors = useMemo(() => {
    const s = new Set<string>();
    for (const e of events) if (e.sector) s.add(e.sector);
    return Array.from(s).sort();
  }, [events]);

  const filtersActive =
    qFilter !== "all" ||
    salesBand !== "any" ||
    opmBand !== "any" ||
    sectorFilter !== "all" ||
    mcapBand !== "any" ||
    statusBand !== "all";

  const filtered = useMemo(() => {
    return events.filter((e) => {
      if (statusBand === "filed" && e.status === "scheduled") return false;
      if (statusBand === "upcoming" && e.status !== "scheduled") return false;

      if (qFilter === "upcoming") {
        if (e.status !== "scheduled") return false;
      } else if (qFilter === "unrated") {
        if (e.status === "scheduled" || e.quality) return false;
      } else if (qFilter !== "all") {
        if (e.quality !== qFilter) return false;
      }

      if (!matchSalesBand(e, salesBand)) return false;
      if (!matchOpmBand(e, opmBand)) return false;
      if (sectorFilter !== "all" && e.sector !== sectorFilter) return false;
      if (!matchMcap(e, mcapBand)) return false;
      return true;
    });
  }, [events, qFilter, salesBand, opmBand, sectorFilter, mcapBand, statusBand]);

  const byDay = useMemo(() => {
    const src = calFollowFilters && filtersActive ? filtered : events;
    const map = new Map<string, EarningsEvent[]>();
    for (const e of src) {
      const list = map.get(e.broadcast_date) ?? [];
      list.push(e);
      map.set(e.broadcast_date, list);
    }
    return map;
  }, [events, filtered, calFollowFilters, filtersActive]);

  const grid = useMemo(() => {
    const start = new Date(`${bounds.from}T00:00:00`);
    const pad = (start.getDay() + 6) % 7;
    const days: Array<{ iso: string; n: number } | null> = [];
    for (let i = 0; i < pad; i++) days.push(null);
    const last = new Date(`${bounds.to}T00:00:00`).getDate();
    for (let d = 1; d <= last; d++) {
      const iso = `${bounds.from.slice(0, 8)}${String(d).padStart(2, "0")}`;
      days.push({ iso, n: d });
    }
    return days;
  }, [bounds.from, bounds.to]);

  const shiftMonth = (dir: number) => {
    setSelectedDay(null);
    setAnchor((a) => new Date(a.getFullYear(), a.getMonth() + dir, 1));
  };

  const tableRows = useMemo(() => {
    const base = selectedDay
      ? filtered.filter((e) => e.broadcast_date === selectedDay)
      : filtered;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...base].sort((a, b) => {
      const av = sortValue(a, sort.key);
      const bv = sortValue(b, sort.key);
      if (typeof av === "string" && typeof bv === "string") {
        return av.localeCompare(bv) * dir;
      }
      return ((av as number) - (bv as number)) * dir;
    });
  }, [filtered, selectedDay, sort]);

  const reactions = useResultsReactions(tableRows.map((e) => e.symbol));

  const expandPct = expanderShare(counts);
  const filed = counts.filed ?? 0;
  const upcoming = counts.upcoming ?? 0;

  const clickSort = (key: SortKey) => {
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }
    );
  };

  const sync = async () => {
    setSyncing(true);
    setSyncNote(null);
    try {
      const token = await getToken();
      const [r, d] = await Promise.all([
        api.earningsIngest(token, { days: 21 }),
        api.documentsIngest(token, { days: 14 }).catch(() => null),
      ]);
      setSyncNote(
        `Filings ${r.listed} · new ${r.new_filings} · saved ${r.upserted}` +
          (d ? ` · docs ${d.upserted} · join ${d.joins}` : "")
      );
      await load();
    } catch (error) {
      setSyncNote(apiErrorMessage(error, "Ingest failed. Retry from the admin scheduler."));
    } finally {
      setSyncing(false);
    }
  };

  const Th = ({
    k,
    label,
    num: isNum,
    title,
  }: {
    k: SortKey;
    label: string;
    num?: boolean;
    title?: string;
  }) => {
    const on = sort.key === k;
    return (
      <th
        className={`${isNum ? "num" : ""} cursor-pointer select-none hover:text-primary`}
        title={title}
        onClick={() => clickSort(k)}
      >
        {label}
        {on ? (sort.dir === "desc" ? " ↓" : " ↑") : ""}
      </th>
    );
  };

  return (
    <AppShell dense>
      <h1 className="sr-only">Earnings</h1>
      <div className="ui-surface flex flex-wrap items-center gap-2 bg-raised px-3 py-2.5">
        <span className="text-xs font-semibold tracking-[0.08em] text-muted">
          Earnings
        </span>

        <div className="ui-segmented">
          {(
            [
              ["filed", "Filed"],
              ["docs", "PPT / call"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`font-semibold ${tab === id ? "is-selected-slab" : ""}`}
            >
              {label}
            </button>
          ))}
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing}
            className="ui-button"
            data-variant="primary"
          >
            {syncing ? "Pulling…" : "Pull filings"}
          </button>
        )}

        <div className="ml-auto">
          <DeskActions
            symbols={tableRows.map((e) => e.symbol)}
            onExport={() =>
              downloadCsv(
                `earnings-${bounds.from}`,
                [
                  "symbol",
                  "name",
                  "datetime",
                  "quality",
                  "why",
                  "sales_yoy",
                  "pat_yoy",
                  "eps_yoy",
                  "opm_yoy_pp",
                  "sales_qoq",
                  "pat_qoq",
                  "sales_cr",
                  "pat_cr",
                  "opm_pct",
                  "mcap_cr",
                  "rs",
                  "pct_52w",
                  "delivery_pct",
                  "sector",
                  "industry",
                  "source",
                ],
                tableRows.map((e) => [
                  e.symbol,
                  e.name,
                  e.broadcast_at ?? e.broadcast_date,
                  e.status === "scheduled" ? "upcoming" : e.quality,
                  printWhy(e.sales_yoy, e.opm_yoy_pp),
                  e.sales_yoy,
                  e.pat_yoy,
                  e.eps_yoy,
                  e.opm_yoy_pp,
                  e.sales_qoq,
                  e.pat_qoq,
                  e.sales_cr,
                  e.pat_cr,
                  e.opm_pct,
                  e.market_cap_cr,
                  e.rs_rating,
                  e.pct_from_52w_high,
                  e.delivery_pct,
                  e.sector,
                  e.industry,
                  e.source,
                ])
              )
            }
            dense
          />
        </div>
      </div>

      {syncNote && <p className="mt-2 font-data text-xs text-muted">{syncNote}</p>}
      {error && <p className="ui-feedback mt-2 text-down" data-tone="error">{error}</p>}

      {tab === "docs" && (
        <section className="ui-surface mt-3 flex max-h-[calc(100vh-140px)] flex-col overflow-hidden">
          <div className="shrink-0 border-b border-border px-3 py-2">
            <h2 className="text-xs font-semibold text-muted">
              Presentations & calls · {bounds.label}
            </h2>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="desk-table earnings-blotter">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Date · time</th>
                  <th>Kind</th>
                  <th>Title</th>
                  <th>Links</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.nse_url} style={{ cursor: "default" }}>
                    <td>
                      <StockLink symbol={d.symbol} />
                    </td>
                    <td className="font-data text-muted">
                      {d.broadcast_at
                        ? fmtBroadcastAt(d.broadcast_at, d.broadcast_at.slice(0, 10), false)
                        : "—"}
                    </td>
                    <td className="text-[12px] text-muted">{d.kind}</td>
                    <td className="max-w-[360px] truncate text-[13px]" title={d.title}>
                      {d.title}
                    </td>
                    <td className="text-[12px]">
                      <a href={d.nse_url} target="_blank" rel="noreferrer" className="text-secondary hover:text-primary">
                        NSE
                      </a>
                      {d.join_url && (
                        <>
                          {" · "}
                          <a href={d.join_url} target="_blank" rel="noreferrer" className="text-secondary hover:text-primary">
                            Join
                          </a>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {!docs.length && (
                  <tr style={{ cursor: "default" }}>
                    <td colSpan={5} className="py-6 text-[13px] text-muted">
                      No presentations / calls this month. Pull filings to scan announcements.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "filed" && (
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3 ui-surface px-3 py-2">
            <div className="flex items-baseline gap-2">
              <span className="font-data text-[18px] font-semibold leading-none text-primary">
                {expandPct.toFixed(0)}%
              </span>
              <span className="text-xs text-muted" title="Share of filed results where sales grew and operating margin held or widened">expanding</span>
            </div>
            <div className="h-4 w-px bg-border" />
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-data text-xs">
              {QUALITY.map((k) => (
                <span key={k} className="text-primary">
                  <span className="capitalize text-muted">{k}</span> {counts[k] ?? 0}
                </span>
              ))}
              <span className="text-muted">no YoY {counts.unrated ?? 0}</span>
            </div>
            <div className="min-w-30 flex-1">
              <div className="h-1 overflow-hidden rounded-full bg-track">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${expandPct}%`, opacity: 0.6 }}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {FILTER_KEYS.map((k) => {
                const on = qFilter === k;
                const label =
                  k === "all"
                    ? "all"
                    : k === "unrated"
                      ? `no YoY ${counts.unrated ?? 0}`
                      : k === "upcoming"
                        ? `upcoming ${counts.upcoming ?? 0}`
                        : `${k} ${counts[k] ?? 0}`;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setQFilter(k)}
                    className={`rounded-md border px-2 py-0.5 font-data text-xs font-semibold capitalize ${
                      on ? "is-selected-slab" : ""
                    } ${k === "upcoming" && !on ? "border-dashed border-border" : "border-border"}`}
                    style={surfacePill(on)}
                  >
                    {label}
                  </button>
                );
              })}
              {selectedDay && (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="rounded-md border border-border px-2 py-0.5 font-data text-xs text-secondary hover:text-primary"
                >
                  Clear day ×
                </button>
              )}
            </div>
          </div>

          {/* Table filter bank — owns the blotter; calendar can follow */}
          <div className="flex flex-wrap items-end gap-2 ui-surface px-3 py-2">
            <FilterSelect
              label="Status"
              value={statusBand}
              onChange={(v) => setStatusBand(v as StatusBand)}
              options={[
                ["all", "All"],
                ["filed", "Filed"],
                ["upcoming", "Upcoming"],
              ]}
            />
            <FilterSelect
              label="Sales YoY"
              value={salesBand}
              onChange={(v) => setSalesBand(v as SalesBand)}
              options={[
                ["any", "Any"],
                ["up", "> 0"],
                ["strong", "≥ 10%"],
                ["weak", "≤ −5%"],
              ]}
            />
            <FilterSelect
              label="OPM Δ"
              value={opmBand}
              onChange={(v) => setOpmBand(v as OpmBand)}
              options={[
                ["any", "Any"],
                ["up", "> 0"],
                ["strong", "≥ +1pp"],
                ["weak", "≤ −1pp"],
              ]}
            />
            <FilterSelect
              label="Mcap ₹Cr"
              value={mcapBand}
              onChange={(v) => setMcapBand(v as McapBand)}
              options={[
                ["any", "Any"],
                ["500", "≥ 500"],
                ["1000", "≥ 1,000"],
                ["5000", "≥ 5,000"],
                ["10000", "≥ 10,000"],
              ]}
            />
            <label className="flex min-w-0 max-w-full flex-col gap-1">
              <span className="text-xs font-semibold text-muted">Sector</span>
              <select
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
                className="max-w-full rounded-md border border-border bg-page px-2 py-1 font-data text-xs"
              >
                <option value="all">All</option>
                {sectors.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="ml-auto flex items-center gap-2 pb-1 text-xs text-secondary">
              <input
                type="checkbox"
                checked={calFollowFilters}
                onChange={(e) => setCalFollowFilters(e.target.checked)}
              />
              Calendar follows table filters
            </label>
            {filtersActive && (
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs text-secondary hover:text-primary"
                onClick={() => {
                  setQFilter("all");
                  setSalesBand("any");
                  setOpmBand("any");
                  setSectorFilter("all");
                  setMcapBand("any");
                  setStatusBand("all");
                }}
              >
                Reset filters
              </button>
            )}
          </div>

          {loading ? (
            <DeskLoader label="Loading calendar" />
          ) : (
            <EarningsMonthCalendar
              label={bounds.label}
              from={bounds.from}
              grid={grid}
              byDay={byDay}
              selectedDay={selectedDay}
              onSelectDay={setSelectedDay}
              onShiftMonth={(d) => shiftMonth(d)}
              filed={filed}
              upcoming={upcoming}
            />
          )}

          <section className="flex min-h-0 flex-col overflow-hidden ui-surface lg:max-h-[min(560px,calc(100vh-380px))]">
            <div className="shrink-0 border-b border-border px-3 py-2">
              <h2 className="text-xs font-semibold text-muted">
                {selectedDay ? `${selectedDay} · ` : ""}
                Blotter · {tableRows.length}
                {filtersActive ? " · filtered" : ""}
              </h2>
              <p className="text-xs text-muted">
                Tag = sales YoY + OPM Δ · Why shows those two · click headers to sort · green/red only on signed %
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {!loading && (
                <table className="desk-table earnings-blotter">
                  <thead>
                    <tr>
                      <Th k="symbol" label="Symbol" />
                      <th>Name</th>
                      <Th k="when" label="Date · time" title="NSE broadcast IST" />
                      <th>Qtr</th>
                      <Th k="tag" label="Tag" title="print_quality(sales YoY, OPM Δ)" />
                      <th title="Sales YoY · OPM Δ that drove the tag">Why</th>
                      <Th k="sales_yoy" label="Sales YoY" num />
                      <Th k="pat_yoy" label="PAT YoY" num />
                      <Th k="eps_yoy" label="EPS YoY" num />
                      <Th k="opm_yoy" label="OPM Δ" num title="YoY change in OPM, percentage points" />
                      <Th k="sales_qoq" label="Sales QoQ" num />
                      <Th k="pat_qoq" label="PAT QoQ" num />
                      <Th k="opm_pct" label="OPM %" num />
                      <Th k="sales_cr" label="Sales ₹Cr" num />
                      <Th k="pat_cr" label="PAT ₹Cr" num />
                      <Th k="mcap" label="Mcap" num />
                      <Th k="rs" label="RS" num />
                      <Th k="vs52w" label="vs 52W" num />
                      <Th k="deliv" label="Deliv%" num />
                      <th title="Close the day after results vs the market (news engine)">Day 1 vs mkt</th>
                      <th title="20 sessions later vs the market">20d vs mkt</th>
                      <th title="What results graded like this have done in 20 days since 2020; for upcoming results: the last four day-1 moves">Usually / past</th>
                      <Th k="sector" label="Sector" />
                      <th>Industry</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.length === 0 && (
                      <tr style={{ cursor: "default" }}>
                        <td colSpan={24} className="py-6 text-muted">
                          {selectedDay
                            ? "No filings match these filters on the selected day."
                            : filtersActive
                              ? "No filings match these filters."
                              : "No NSE broadcasts in this month. Pull filings while results week is live."}
                        </td>
                      </tr>
                    )}
                    {tableRows.map((e, i) => {
                      const upcomingRow = e.status === "scheduled";
                      return (
                        <tr
                          key={`${e.symbol}-${e.broadcast_at ?? e.broadcast_date}-${e.period_end}-${e.source}-${i}`}
                          style={{ cursor: "default" }}
                          // Upcoming rows are marked with a badge, not dimmed: opacity pushed every cell below 4.5:1.
                        >
                          <td>
                            <StockLink symbol={e.symbol} />
                          </td>
                          <td className="max-w-40 truncate text-secondary" title={e.name}>
                            {e.name}
                          </td>
                          <td className="font-data text-muted whitespace-nowrap">
                            {upcomingRow ? (
                              <span>{fmtBroadcastAt(e.broadcast_at, e.broadcast_date, true)}</span>
                            ) : (
                              fmtBroadcastAt(e.broadcast_at, e.broadcast_date, false)
                            )}
                          </td>
                          <td className="font-data text-muted">
                            {upcomingRow ? "—" : (e.fiscal_quarter ?? e.period_end.slice(0, 7))}
                          </td>
                          <td className="font-data capitalize text-secondary">
                            {upcomingRow ? (
                              <Badge tone="accent">Upcoming</Badge>
                            ) : (
                              (e.quality ?? "—")
                            )}
                          </td>
                          <td className="whitespace-nowrap font-data text-xs text-muted">
                            {upcomingRow ? "—" : printWhy(e.sales_yoy, e.opm_yoy_pp)}
                          </td>
                          <td className={`num font-data ${e.sales_yoy ? changeClass(e.sales_yoy) : "text-muted"}`}>
                            {upcomingRow ? "—" : yoyPct(e.sales_yoy)}
                          </td>
                          <td className={`num font-data ${e.pat_yoy ? changeClass(e.pat_yoy) : "text-muted"}`}>
                            {upcomingRow ? "—" : yoyPct(e.pat_yoy)}
                          </td>
                          <td className={`num font-data ${e.eps_yoy ? changeClass(e.eps_yoy) : "text-muted"}`}>
                            {upcomingRow ? "—" : yoyPct(e.eps_yoy)}
                          </td>
                          <td className={`num font-data ${e.opm_yoy_pp ? changeClass(e.opm_yoy_pp) : "text-muted"}`}>
                            {upcomingRow ? "—" : pp(e.opm_yoy_pp)}
                          </td>
                          <td className={`num font-data ${e.sales_qoq ? changeClass(e.sales_qoq) : "text-muted"}`}>
                            {upcomingRow ? "—" : yoyPct(e.sales_qoq)}
                          </td>
                          <td className={`num font-data ${e.pat_qoq ? changeClass(e.pat_qoq) : "text-muted"}`}>
                            {upcomingRow ? "—" : yoyPct(e.pat_qoq)}
                          </td>
                          <td className="num font-data">
                            {upcomingRow || e.opm_pct == null ? "—" : `${parseFloat(e.opm_pct).toFixed(1)}%`}
                          </td>
                          <td className="num font-data">{upcomingRow ? "—" : fmtCr(e.sales_cr)}</td>
                          <td className="num font-data">{upcomingRow ? "—" : fmtCr(e.pat_cr)}</td>
                          <td className="num font-data">{fmtMcap(e.market_cap_cr)}</td>
                          <td className="num font-data">{e.rs_rating ?? "—"}</td>
                          <td
                            className={`num font-data ${
                              e.pct_from_52w_high ? changeClass(e.pct_from_52w_high) : "text-muted"
                            }`}
                          >
                            {e.pct_from_52w_high != null ? fmtPct(e.pct_from_52w_high) : "—"}
                          </td>
                          <td className="num font-data text-muted">
                            {e.delivery_pct != null ? `${parseFloat(e.delivery_pct).toFixed(0)}%` : "—"}
                          </td>
                          {(() => {
                            const list = reactions[e.symbol];
                            const rx = upcomingRow ? null : reactionFor(list, e.broadcast_date);
                            const pc = (v: number | null | undefined) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);
                            const tone = (v: number | null | undefined) => (v == null ? "text-muted" : v > 0 ? "text-up" : v < 0 ? "text-down" : "text-muted");
                            if (upcomingRow) {
                              const past = (list ?? []).slice(0, 4);
                              return (
                                <>
                                  <td className="num font-data text-muted">—</td>
                                  <td className="num font-data text-muted">—</td>
                                  <td className="whitespace-nowrap font-data text-xs" title="Day-1 move vs market after the last results">
                                    {past.length ? past.map((p, k) => <span key={k} className={`${tone(p.ar1)} mr-1`}>{pc(p.ar1)}</span>) : <span className="text-muted">—</span>}
                                  </td>
                                </>
                              );
                            }
                            return (
                              <>
                                <td className={`num font-data ${tone(rx?.ar1)}`}>{pc(rx?.ar1)}</td>
                                <td className={`num font-data ${tone(rx?.ar20)}`}>{pc(rx?.ar20)}</td>
                                <td className={`num font-data text-xs ${tone(rx?.usual_20d)}`} title={rx?.base_rate ?? undefined}>
                                  {rx?.usual_20d != null ? `usually ${pc(rx.usual_20d)}` : "—"}
                                </td>
                              </>
                            );
                          })()}
                          <td className="max-w-28 truncate text-muted">{e.sector ?? "—"}</td>
                          <td className="max-w-32 truncate text-muted">{e.industry ?? "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          {formula && (
            <div className="text-xs text-muted">
              <button
                type="button"
                className="font-medium text-accent hover:underline"
                aria-expanded={showFormula}
                onClick={() => setShowFormula((v) => !v)}
              >
                {showFormula ? "Hide" : "Show"} grade formula
              </button>
              {showFormula && <p className="mt-1 max-w-3xl leading-relaxed">{formula}</p>}
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <label className="flex min-w-0 max-w-full flex-col gap-1">
      <span className="text-xs font-semibold text-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-full rounded-md border border-border bg-page px-2 py-1 font-data text-xs"
      >
        {options.map(([v, lab]) => (
          <option key={v} value={v}>
            {lab}
          </option>
        ))}
      </select>
    </label>
  );
}
