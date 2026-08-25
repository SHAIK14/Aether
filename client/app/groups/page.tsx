"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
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
  const [methodHover, setMethodHover] = useState(false);
  const [formula, setFormula] = useState("");
  const [filters, setFilters] = useState<GroupsFilters>(() => loadGroupsFilters());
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

  useEffect(() => {
    void load();
  }, [load]);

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
    <AppShell dense>
      <div
        className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2.5"
        style={{ background: "var(--charcoal)", color: "#fff" }}
      >
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">
            Rotation Groups
          </div>
          <div className="font-data text-[12px] text-accent">Median return · Vol/RVOL · Score</div>
        </div>

        <label className="flex flex-col gap-0.5">
          <span className="text-[9px] font-semibold uppercase tracking-wide text-white/45">Names</span>
          <select
            value={minStocks}
            onChange={(e) => setFilter("minStocks", Number(e.target.value))}
            className="rounded-md border border-white/15 bg-transparent px-2 py-1 font-data text-[11px]"
            style={{ color: "#fff" }}
          >
            {[3, 5, 8, 10].map((v) => (
              <option key={v} value={v} style={{ color: "#000" }}>
                {v}+
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[9px] font-semibold uppercase tracking-wide text-white/45">Mcap ₹Cr</span>
          <select
            value={minMcap}
            onChange={(e) => setFilter("minMcap", Number(e.target.value))}
            className="rounded-md border border-white/15 bg-transparent px-2 py-1 font-data text-[11px]"
            style={{ color: "#fff" }}
          >
            {[0, 500, 1000, 5000].map((v) => (
              <option key={v} value={v} style={{ color: "#000" }}>
                {v === 0 ? "Any" : `≥ ${v}`}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[9px] font-semibold uppercase tracking-wide text-white/45">Avg Vol</span>
          <select
            value={minAvgVolume}
            onChange={(e) => setFilter("minAvgVolume", Number(e.target.value))}
            className="rounded-md border border-white/15 bg-transparent px-2 py-1 font-data text-[11px]"
            style={{ color: "#fff" }}
          >
            {[0, 100000, 500000, 1000000].map((v) => (
              <option key={v} value={v} style={{ color: "#000" }}>
                {v === 0 ? "Any" : `≥ ${v / 100000}L`}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[9px] font-semibold uppercase tracking-wide text-white/45">RVOL</span>
          <select
            value={minRvol}
            onChange={(e) => setFilter("minRvol", Number(e.target.value))}
            className="rounded-md border border-white/15 bg-transparent px-2 py-1 font-data text-[11px]"
            style={{ color: "#fff" }}
          >
            {[0, 1, 1.5, 2].map((v) => (
              <option key={v} value={v} style={{ color: "#000" }}>
                {v === 0 ? "Any" : `≥ ${v}`}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[9px] font-semibold uppercase tracking-wide text-white/45">Sector</span>
          <select
            value={sector}
            onChange={(e) => setFilter("sector", e.target.value)}
            className="max-w-[160px] rounded-md border border-white/15 bg-transparent px-2 py-1 font-data text-[11px]"
            style={{ color: "#fff" }}
          >
            <option value="" style={{ color: "#000" }}>
              All sectors
            </option>
            {sectors.map((s) => (
              <option key={s} value={s} style={{ color: "#000" }}>
                {s}
              </option>
            ))}
          </select>
        </label>

        {filtersDirty && (
          <button
            type="button"
            onClick={resetFilters}
            className="self-end rounded-md border border-white/15 px-2.5 py-1 font-data text-[11px] font-semibold text-white/72 hover:text-white"
          >
            Reset filters
          </button>
        )}

        <div
          className="relative ml-auto"
          onMouseEnter={() => setMethodHover(true)}
          onMouseLeave={() => setMethodHover(false)}
        >
          <span className="cursor-help rounded-md border border-white/15 px-2.5 py-1.5 font-data text-[11px] font-semibold text-white/72">
            ? Methodology
          </span>
          {methodHover && formula && (
            <div
              className="absolute right-0 top-[calc(100%+6px)] z-10 w-80 rounded-lg border border-white/15 p-3 text-[11px] leading-relaxed shadow-lg"
              style={{ background: "var(--charcoal)", color: "rgba(255,255,255,0.85)" }}
            >
              {formula}
            </div>
          )}
        </div>

        <span className="font-data text-[11px] text-white/45">
          {asof ? `As of ${asof}` : "—"} · {rows.length} groups
        </span>
      </div>

      {error && <p className="mt-2 text-sm text-down">{error}</p>}

      {loading && !groups.length && (
        <div className="mt-3 rounded-xl border border-border bg-surface py-16">
          <DeskLoader label="Loading rotation groups" variant="inline" className="justify-center" />
        </div>
      )}

      {!loading && rows.length > 0 && (
        <section className="mt-3 overflow-hidden rounded-xl border border-border bg-surface">
          <div className="overflow-x-auto">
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
                  return (
                    <Fragment key={g.industry}>
                      <tr
                        className={on ? "selected" : ""}
                        onClick={() => setExpanded(on ? null : g.industry)}
                      >
                        <td className="num font-data text-secondary">{g.rank}</td>
                        <td className="max-w-40 truncate font-medium">
                          {g.industry}
                          <span className="ml-1.5 text-[10px] text-secondary">{on ? "▴" : "▾"}</span>
                        </td>
                        <td className="num font-data font-semibold text-primary">{n(g.conviction_score_5d, 0)}</td>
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
                        <td className="max-w-[140px] truncate text-secondary">{g.sector ?? "—"}</td>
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
        </section>
      )}
    </AppShell>
  );
}

function LeadersRow({ group, sortWindow }: { group: GroupRotationRow; sortWindow: string }) {
  const leaders = group.leaders;
  const windowLabel = WINDOWS.find((w) => w.id === sortWindow)?.label ?? sortWindow;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-secondary">
          Leaders · top by {windowLabel} return
        </span>
        <DeskActions
          symbols={leaders.map((s) => s.symbol)}
          onExport={() => exportPulseCsv(`aether-group-leaders-${group.industry}.csv`, leaders, windowLabel)}
          dense
        />
      </div>
      {!leaders.length ? (
        <p className="text-[12px] text-secondary">No leaders for this group.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {leaders.map((r: IndustryDayStock) => (
            <div
              key={r.symbol}
              className="flex items-baseline gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5"
            >
              <span className="font-data text-[13px] font-bold">
                <StockLink symbol={r.symbol} />
              </span>
              <span className={`font-data text-[11px] ${changeClass(r.change_pct)}`}>{fmtPct(r.change_pct)}</span>
              <span className="font-data text-[10px] text-secondary">RS {r.rs_rating ?? "—"}</span>
              <span className="font-data text-[10px] text-secondary">
                {r.close != null ? fmtPrice(r.close) : "—"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
