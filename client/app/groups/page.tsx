"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { Select, OPT } from "@/components/ui/Select";
import { api, type GroupRotationRow, type IndustryDayStock } from "@/lib/api";
import { deskParam } from "@/lib/deskQuery";
import { exportPulseCsv } from "@/lib/exportDesk";
import {
  DEFAULT_GROUPS_FILTERS,
  loadGroupsFilters,
  saveGroupsFilters,
  type GroupsFilters,
} from "@/lib/groupsFilterStore";
import { changeClass, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";

/** Every industry routes here — the full sortable roster in the scanner. */
const industryHref = (name: string) => `/scan?industry=${encodeURIComponent(name)}`;
/** …and its sector's position on the RRG, the other half of "spot the leader". */
const sectorRotationHref = (sector: string) => `/rotation?sector=${encodeURIComponent(sector)}`;

/** 5D/22D conviction accelerating -- same "backed by volume, speeding up" read
 * as the scanner's Conviction column. */
function convictionAccel(row: GroupRotationRow): boolean {
  const s5 = row.conviction_score_5d != null ? parseFloat(row.conviction_score_5d) : null;
  const s22 = row.conviction_score_22d != null ? parseFloat(row.conviction_score_22d) : null;
  if (s5 == null || s22 == null) return false;
  const rate5 = s5 / 5;
  const rate22 = s22 / 22;
  return rate5 > rate22 && rate5 > 0;
}

const WINDOWS = [
  { id: "1d", label: "1D", field: "chg_1d_pct" as const },
  { id: "1w", label: "1W", field: "chg_1w_pct" as const },
  { id: "1m", label: "1M", field: "chg_1m_pct" as const },
  { id: "3m", label: "3M", field: "chg_3m_pct" as const },
  { id: "6m", label: "6M", field: "chg_6m_pct" as const },
  { id: "ytd", label: "YTD", field: "chg_ytd_pct" as const },
] as const;

const WINDOW_BY_FIELD = new Map(WINDOWS.map((w) => [w.field, w.id] as const));

type SortKey =
  | "chg_1d_pct"
  | "chg_1w_pct"
  | "chg_1m_pct"
  | "chg_3m_pct"
  | "chg_6m_pct"
  | "chg_ytd_pct"
  | "median_volume"
  | "median_avg_volume_20d"
  | "median_rvol"
  | "turnover_cr"
  | "conviction_score_5d"
  | "conviction_score_22d"
  | "member_count";

function n(v: string | number | null, d = 1): string {
  if (v == null) return "—";
  const f = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(f) ? f.toFixed(d) : "—";
}

export default function GroupsPage() {
  const [groups, setGroups] = useState<GroupRotationRow[]>([]);
  const [asof, setAsof] = useState<string | null>(null);
  const [formula, setFormula] = useState("");
  // Start from defaults so SSR and the first client render agree; the stored
  // filters are applied in an effect after mount (see below). Reading
  // localStorage in the initializer causes a hydration mismatch now that the
  // custom Select renders its label as text.
  const [filters, setFilters] = useState<GroupsFilters>(DEFAULT_GROUPS_FILTERS);
  const [hydrated, setHydrated] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("chg_6m_pct");
  const [sortDir, setSortDir] = useState<1 | -1>(-1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sectors, setSectors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { sortWindow, minStocks, minMcap, minAvgVolume, minRvol, sector } = filters;

  const setFilter = useCallback(<K extends keyof GroupsFilters>(key: K, value: GroupsFilters[K]) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      saveGroupsFilters(next);
      return next;
    });
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_GROUPS_FILTERS);
    saveGroupsFilters(DEFAULT_GROUPS_FILTERS);
  }, []);

  const filtersDirty = JSON.stringify(filters) !== JSON.stringify(DEFAULT_GROUPS_FILTERS);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.groupRotation({
        sortWindow,
        minStocks,
        minMarketCapCr: minMcap,
        minAvgVolume,
        minRvol,
        sector: sector || undefined,
        limit: 80,
        leaders: 10,
      });
      setGroups(res.groups);
      setFormula(res.formula);
      setAsof(res.asof);
      const want = deskParam("industry");
      setExpanded((prev) => {
        if (want && res.groups.some((g) => g.industry === want)) return want;
        return prev && res.groups.some((g) => g.industry === prev) ? prev : null;
      });
    } catch {
      setError("Could not load rotation groups.");
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, [sortWindow, minStocks, minMcap, minAvgVolume, minRvol, sector]);

  // Apply stored filters after mount (post-hydration), then let the load
  // effect below run once with the resolved values.
  useEffect(() => {
    const stored = loadGroupsFilters();
    if (JSON.stringify(stored) !== JSON.stringify(DEFAULT_GROUPS_FILTERS)) setFilters(stored);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void load();
  }, [load, hydrated]);

  useEffect(() => {
    let on = true;
    void api
      .taxonomy()
      .then((res) => {
        if (!on) return;
        setSectors(res.tree.flatMap((m) => m.sectors.map((s) => s.name)).sort());
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, []);

  const rows = useMemo(() => {
    const copy = [...groups];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const af = av == null ? -Infinity : typeof av === "number" ? av : parseFloat(av);
      const bf = bv == null ? -Infinity : typeof bv === "number" ? bv : parseFloat(bv);
      return (af - bf) * sortDir;
    });
    return copy;
  }, [groups, sortKey, sortDir]);

  function sortBy(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortKey(key);
      setSortDir(-1);
    }
    // % return columns double as the window selector -- clicking one both
    // sorts client-side and re-ranks server-side (which window's leaders get
    // computed), so there's no separate "Rank by" control to keep in sync.
    const w = WINDOW_BY_FIELD.get(key as (typeof WINDOWS)[number]["field"]);
    if (w) setFilter("sortWindow", w);
  }

  const th = (label: string, key: SortKey, title?: string) => (
    <th className="num cursor-pointer select-none" onClick={() => sortBy(key)} title={title}>
      {label}
      {sortKey === key ? (sortDir === 1 ? " ↑" : " ↓") : ""}
    </th>
  );

  return (
    <AppShell dense bleed>
      <div className="relative flex min-h-[calc(100vh-var(--header-h))] flex-col bg-surface">
        {loading && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-30 h-[3px] overflow-hidden bg-hover">
            <div className="h-full w-1/4 rounded-r bg-active-mark motion-safe:animate-[indeterminate_1.05s_ease-in-out_infinite]" />
          </div>
        )}

        {/* flush toolbar — sits directly under the global nav, no gap */}
        <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2.5">
          <div>
            <div className="font-data text-[10px] font-semibold uppercase tracking-wider text-muted">
              Rotation Groups
            </div>
            <div className="text-[12px] text-secondary">Median return · Vol/RVOL · Conviction score</div>
          </div>

          <FilterGroup label="Names">
          <Select
            label="Minimum names"
            className="w-16"
            value={String(minStocks)}
            onChange={(v) => setFilter("minStocks", Number(v))}
            options={OPT([3, 5, 8, 10].map((n2) => [String(n2), `${n2}+`]))}
          />
        </FilterGroup>

        <FilterGroup label="Mcap ₹Cr">
          <Select
            label="Minimum market cap"
            className="w-20"
            value={String(minMcap)}
            onChange={(v) => setFilter("minMcap", Number(v))}
            options={OPT([0, 500, 1000, 5000].map((n2) => [String(n2), n2 === 0 ? "Any" : `≥ ${n2}`]))}
          />
        </FilterGroup>

        <FilterGroup label="Avg vol">
          <Select
            label="Minimum average volume"
            className="w-20"
            value={String(minAvgVolume)}
            onChange={(v) => setFilter("minAvgVolume", Number(v))}
            options={OPT(
              [0, 100000, 500000, 1000000].map((n2) => [String(n2), n2 === 0 ? "Any" : `≥ ${n2 / 100000}L`])
            )}
          />
        </FilterGroup>

        <FilterGroup label="RVOL">
          <Select
            label="Minimum RVOL"
            className="w-16"
            value={String(minRvol)}
            onChange={(v) => setFilter("minRvol", Number(v))}
            options={OPT([0, 1, 1.5, 2].map((n2) => [String(n2), n2 === 0 ? "Any" : `≥ ${n2}`]))}
          />
        </FilterGroup>

        <FilterGroup label="Sector">
          <Select
            label="Sector"
            className="w-40"
            value={sector}
            onChange={(v) => setFilter("sector", v)}
            options={[{ value: "", label: "All sectors" }, ...OPT(sectors)]}
          />
        </FilterGroup>

        {filtersDirty && (
          <button
            type="button"
            onClick={resetFilters}
            className="self-end rounded-md border border-border px-2.5 py-1 font-data text-[11px] font-semibold text-secondary hover:border-active-mark hover:text-active-mark"
          >
            Reset filters
          </button>
        )}

          <MethodologyPopover formula={formula} />

          <span className="ml-auto font-data text-[11px] text-muted">
            {asof ? `As of ${asof}` : "—"} · {rows.length} groups
          </span>
        </header>

        {error && <p className="shrink-0 px-3 py-2 text-sm text-down">{error}</p>}

        {loading && !groups.length && (
          <div className="flex flex-1 items-center justify-center py-16">
            <DeskLoader label="Loading rotation groups" variant="inline" />
          </div>
        )}

        {rows.length > 0 && (
          <div
            className={`min-w-0 flex-1 overflow-x-auto transition-opacity duration-150 ${
              loading ? "pointer-events-none opacity-50" : ""
            }`}
          >
            <table className="desk-table">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Industry</th>
                  {th("Score 5D", "conviction_score_5d", "Volume-weighted conviction score, trailing 5 sessions")}
                  {th("Score 22D", "conviction_score_22d")}
                  {th("1D%", "chg_1d_pct")}
                  {th("1W%", "chg_1w_pct")}
                  {th("1M%", "chg_1m_pct")}
                  {th("3M%", "chg_3m_pct")}
                  {th("6M%", "chg_6m_pct")}
                  {th("YTD%", "chg_ytd_pct")}
                  {th("Vol", "median_volume", "Median today's volume across members")}
                  {th("Avg Vol 20d", "median_avg_volume_20d")}
                  {th("RVOL", "median_rvol", "Median vol / 20d avg vol")}
                  {th("Turn (Cr)", "turnover_cr")}
                  {th("n", "member_count")}
                  <th>Sector</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((g) => {
                  const on = expanded === g.industry;
                  const accel = convictionAccel(g);
                  return (
                    <Fragment key={g.industry}>
                      <tr className={on ? "selected" : ""} onClick={() => setExpanded(on ? null : g.industry)}>
                        <td className="num font-data text-secondary">{g.rank}</td>
                        <td className="max-w-40 font-medium">
                          <span className="flex items-center gap-1.5">
                            <Link
                              href={industryHref(g.industry)}
                              onClick={(e) => e.stopPropagation()}
                              className="truncate hover:text-active-mark hover:underline"
                              title={`Open the full ${g.industry} roster in the scanner`}
                            >
                              {g.industry}
                            </Link>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpanded(on ? null : g.industry);
                              }}
                              aria-expanded={on}
                              aria-label={`${on ? "Collapse" : "Expand"} ${g.industry} leaders`}
                              className="shrink-0 rounded p-0.5 text-muted transition-colors hover:text-primary"
                            >
                              {on ? "▴" : "▾"}
                            </button>
                          </span>
                        </td>
                        <td className="num font-data font-semibold text-primary">
                          {n(g.conviction_score_5d, 0)}
                          {accel && <span className="ml-0.5 text-up">▲</span>}
                        </td>
                        <td className="num font-data text-muted">{n(g.conviction_score_22d, 0)}</td>
                        <td className={`num font-data ${on ? "" : changeClass(g.chg_1d_pct)}`}>{fmtPct(g.chg_1d_pct)}</td>
                        <td className={`num font-data ${on ? "" : changeClass(g.chg_1w_pct)}`}>{fmtPct(g.chg_1w_pct)}</td>
                        <td className={`num font-data ${on ? "" : changeClass(g.chg_1m_pct)}`}>{fmtPct(g.chg_1m_pct)}</td>
                        <td className={`num font-data ${on ? "" : changeClass(g.chg_3m_pct)}`}>{fmtPct(g.chg_3m_pct)}</td>
                        <td className={`num font-data font-semibold ${on ? "" : changeClass(g.chg_6m_pct)}`}>
                          {fmtPct(g.chg_6m_pct)}
                        </td>
                        <td className={`num font-data ${on ? "" : changeClass(g.chg_ytd_pct)}`}>{fmtPct(g.chg_ytd_pct)}</td>
                        <td className="num font-data text-muted">
                          {g.median_volume != null ? fmtVolume(g.median_volume) : "—"}
                        </td>
                        <td className="num font-data text-muted">
                          {g.median_avg_volume_20d != null ? fmtVolume(g.median_avg_volume_20d) : "—"}
                        </td>
                        <td className="num font-data text-secondary">{n(g.median_rvol, 2)}</td>
                        <td className="num font-data text-muted">{n(g.turnover_cr, 0)}</td>
                        <td className="num font-data text-secondary">{g.member_count}</td>
                        <td className="max-w-[140px] truncate text-secondary">
                          {g.sector ? (
                            <Link
                              href={sectorRotationHref(g.sector)}
                              onClick={(e) => e.stopPropagation()}
                              className="hover:text-active-mark hover:underline"
                              title={`${g.sector} on the rotation graph`}
                            >
                              {g.sector}
                            </Link>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                      {on && (
                        <tr>
                          <td colSpan={16} className="bg-page/40 px-3 py-2.5">
                            <LeadersRow group={g} sortWindow={sortWindow} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}

/** Why this industry ranks where it does: the actual leader stocks, in the
 * same table language as the rest of the app -- not a pile of loose chips. */
function LeadersRow({ group, sortWindow }: { group: GroupRotationRow; sortWindow: string }) {
  const leaders = group.leaders;
  const windowLabel = WINDOWS.find((w) => w.id === sortWindow)?.label ?? sortWindow;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-data text-[10px] font-semibold uppercase tracking-wider text-muted">
          Leaders driving {group.industry} · top by {windowLabel} return
        </span>
        <DeskActions
          symbols={leaders.map((s) => s.symbol)}
          onExport={() => exportPulseCsv(`aether-group-leaders-${group.industry}.csv`, leaders, windowLabel)}
          dense
        />
      </div>
      {!leaders.length ? (
        <p className="py-3 text-center text-[12px] text-secondary">No leaders for this group.</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="desk-table">
            <thead>
              <tr>
                <th className="num">#</th>
                <th>Symbol</th>
                <th>Name</th>
                <th className="num">{windowLabel}</th>
                <th className="num">RS</th>
                <th className="num">Close</th>
                <th className="num">Vol</th>
              </tr>
            </thead>
            <tbody>
              {leaders.map((r: IndustryDayStock, i) => (
                <tr key={r.symbol} style={{ cursor: "default" }}>
                  <td className="num font-data text-muted">{i + 1}</td>
                  <td className="font-data text-[13px] font-bold">
                    <StockLink symbol={r.symbol} />
                  </td>
                  <td className="max-w-[160px] truncate text-[12px] text-secondary" title={r.name}>
                    {r.name}
                  </td>
                  <td className={`num font-data font-semibold ${changeClass(r.change_pct)}`}>{fmtPct(r.change_pct)}</td>
                  <td className="num font-data">{r.rs_rating ?? "—"}</td>
                  <td className="num font-data">{r.close != null ? fmtPrice(r.close) : "—"}</td>
                  <td className="num font-data text-secondary">{r.volume != null ? fmtVolume(r.volume) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-1.5">
      <span className="font-data text-[11px] text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Accessible replacement for the old hover-only, charcoal-styled tooltip --
 * click/focus to open, Escape or outside-click to close, portaled so it can't
 * clip inside the toolbar. */
function MethodologyPopover({ formula }: { formula: string }) {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const reposition = () => {
      if (!btnRef.current) return;
      const r = btnRef.current.getBoundingClientRect();
      setRect({ top: r.bottom + 6, right: window.innerWidth - r.right });
    };
    reposition();
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  if (!formula) return null;

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`rounded-md border px-2.5 py-1.5 font-data text-[11px] font-semibold transition-colors ${
          open ? "border-active-mark text-active-mark" : "border-border text-secondary hover:border-active-mark hover:text-active-mark"
        }`}
      >
        ? Methodology
      </button>
      {open &&
        rect &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popRef}
            role="dialog"
            aria-label="Rotation score methodology"
            style={{ position: "fixed", top: rect.top, right: rect.right }}
            className="z-[80] w-80 rounded-lg border border-border bg-surface p-3 text-[11px] leading-relaxed text-secondary shadow-xl"
          >
            {formula}
          </div>,
          document.body
        )}
    </div>
  );
}
