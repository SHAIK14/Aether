"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ChartGrid } from "@/components/charts/ChartGrid";
import { IconCandles, IconTable } from "@/components/charts/LayoutIcons";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type ScanHit, type ScanSlice } from "@/lib/api";
import { downloadCsv } from "@/lib/exportDesk";
import { changeClass, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";
import { ClauseChip } from "@/components/scan/ClauseChip";
import { FilterBank } from "@/components/scan/FilterBank";
import { FilterPalette } from "@/components/scan/FilterPalette";
import { ScanChrome, useFlash } from "@/components/scan/ScanChrome";
import { ScanOverview } from "@/components/scan/ScanOverview";
import { ScanPicker } from "@/components/scan/ScanPicker";
import { Tip } from "@/components/ui/Tip";
import {
  clauseCount,
  emptyGroup,
  parsePipe,
  stampWidget,
  type ScanClause,
  type ScanGroup,
} from "@/lib/scanAtoms";
import { PRESETS } from "@/lib/scanPresets";
import {
  deleteScan,
  listScans,
  loadDefaultGroups,
  saveScan,
  setDefaultScan,
  type SavedScan,
} from "@/lib/scanStore";

type ColTab = "overview" | "performance" | "technicals" | "valuation" | "custom";

const COL_SHOW: Record<Exclude<ColTab, "custom">, Set<string>> = {
  overview: new Set(["symbol", "name", "close", "chg", "vol", "mcap", "sector"]),
  performance: new Set(["symbol", "chg", "w", "m", "m3", "m6", "rs", "vs52"]),
  technicals: new Set(["symbol", "close", "rs", "rvol", "deliv", "adr", "acc", "tv"]),
  valuation: new Set(["symbol", "mcap", "pe", "beta", "sales", "pat", "opm", "roe", "roce"]),
};

function showCol(tab: ColTab, key: string) {
  if (tab === "custom") return true;
  return COL_SHOW[tab].has(key);
}

export default function ScanPage() {
  const [groups, setGroups] = useState<ScanGroup[]>([emptyGroup()]);
  const [focus, setFocus] = useState<string>("");
  const [saved, setSaved] = useState<SavedScan[]>([]);
  const [defaultId, setDefaultId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [name, setName] = useState("Untitled");
  const [palette, setPalette] = useState(false);
  const [rows, setRows] = useState<ScanHit[]>([]);
  const [hits, setHits] = useState(0);
  const [shown, setShown] = useState(0);
  const [universe, setUniverse] = useState(0);
  const [asof, setAsof] = useState<string | null>(null);
  const [windows, setWindows] = useState<Record<string, string | null>>({});
  const [sectors, setSectors] = useState<ScanSlice[]>([]);
  const [industries, setIndustries] = useState<ScanSlice[]>([]);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "rs", dir: "desc" });
  // Deliberately starts at the server-rendered default ("table") on every
  // render, client included -- reading window.location during the initial
  // render (even just client-side-only via typeof window) makes hydration
  // produce different markup than the server pass and React discards the
  // whole tree. The real URL-based restore happens in the mount effect below,
  // which only ever runs post-hydration.
  const [viewMode, setViewModeState] = useState<"table" | "charts">("table");
  const [colTab, setColTab] = useState<"overview" | "performance" | "technicals" | "valuation" | "custom">("overview");
  const [filtersOpen, setFiltersOpen] = useState(true);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "charts") {
      setViewModeState("charts");
      setFiltersOpen(false);
    }
  }, []);

  const setViewMode = useCallback((m: "table" | "charts") => {
    setViewModeState(m);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("view", m);
      window.history.replaceState(null, "", url.toString());
    }
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [snap, setSnap] = useState("");
  const [index, setIndex] = useState<string>("");
  const [universes, setUniverses] = useState<{ code: string; name: string; members: number }[]>([]);
  const { flash, show } = useFlash();

  useEffect(() => {
    const { scan, groups: g } = loadDefaultGroups();
    setGroups(hydrate(g));
    setFocus(g[0]?.id ?? "");
    setName(scan?.name ?? "Untitled");
    setActiveId(scan?.id ?? null);
    setSnap(fp(scan?.name ?? "Untitled", g));
    refreshList();
    setHydrated(true);
    void api.indexUniverses().then((r) => setUniverses(r.universes)).catch(() => setUniverses([]));
    const open = () => setPalette(true);
    document.addEventListener("aether-scan-palette", open);
    return () => document.removeEventListener("aether-scan-palette", open);
  }, []);

  const refreshList = () => {
    const s = listScans();
    setSaved(s.items);
    setDefaultId(s.defaultId);
  };

  const run = useCallback(async (next: ScanGroup[]) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.scanRun({
        groups: next.map((g) => ({ mode: g.mode, clauses: g.clauses })),
        limit: 500,
        index: index || null,
      });
      setRows(res.rows);
      setHits(res.hit_count);
      setShown(res.shown);
      setUniverse(res.universe);
      setAsof(res.asof);
      setWindows(res.windows ?? {});
      setSectors(res.sectors ?? []);
      setIndustries(res.industries ?? []);
    } catch {
      setError("Scan failed. Is the API up?");
      setRows([]);
      setHits(0);
      setShown(0);
      setSectors([]);
      setIndustries([]);
    } finally {
      setLoading(false);
    }
  }, [index]);

  useEffect(() => {
    if (!hydrated) return;
    const t = window.setTimeout(() => void run(groups), 220);
    return () => window.clearTimeout(t);
  }, [groups, run, hydrated, index]);

  const on = useMemo(() => {
    const s = new Set<string>();
    for (const g of groups) for (const c of g.clauses) s.add(c.id);
    return s;
  }, [groups]);

  const addClause = (clause: ScanClause) => {
    const flag = ["above_ema20", "above_ema50", "above_sma50", "above_sma200", "ma_stack", "new_52w", "no_circuit", "turnaround", "accel_sales", "accel_eps", "accel_opm", "year_eps_up", "latest_q", "fcf_pos"].includes(clause.id);
    setGroups((cur) => {
      if (flag && cur.some((g) => g.clauses.some((c) => c.id === clause.id))) {
        return cur.map((g) => ({ ...g, clauses: g.clauses.filter((c) => c.id !== clause.id) }));
      }
      if (clause.id === "ret") {
        const tf = parsePipe(clause.value)[0];
        const sortKey = tf === "1d" ? "chg" : tf === "1w" ? "w" : tf === "1m" ? "m" : tf === "3m" ? "m3" : tf === "6m" ? "m6" : "rs";
        setSort({ key: sortKey, dir: "desc" });
      }
      const target = focus && cur.some((g) => g.id === focus) ? focus : cur[cur.length - 1]?.id;
      if (!target) return [{ ...emptyGroup(), clauses: [clause] }];
      return cur.map((g) => (g.id === target ? { ...g, clauses: [...g.clauses, clause] } : g));
    });
  };

  const setVal = (gid: string, key: string, value: number | string) => {
    setGroups((cur) =>
      cur.map((g) =>
        g.id === gid
          ? {
              ...g,
              clauses: g.clauses.map((c) => ((c.uid ?? c.id) === key ? { ...c, value } : c)),
            }
          : g
      )
    );
  };

  const peel = (gid: string, key: string) => {
    setGroups((cur) =>
      cur.map((g) => (g.id === gid ? { ...g, clauses: g.clauses.filter((c) => (c.uid ?? c.id) !== key) } : g))
    );
  };

  const setMode = (gid: string, mode: "all" | "any") => {
    setGroups((cur) => cur.map((g) => (g.id === gid ? { ...g, mode } : g)));
  };

  const addGroup = () => {
    const g = emptyGroup();
    setGroups((cur) => [...cur, g]);
    setFocus(g.id);
  };

  const dropGroup = (gid: string) => {
    setGroups((cur) => {
      const next = cur.filter((g) => g.id !== gid);
      return next.length ? next : [emptyGroup()];
    });
  };

  const openPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    const g = hydrate(p.groups());
    setGroups(g);
    setFocus(g[0]?.id ?? "");
    setName(p.name);
    setActiveId(null);
    setSnap("");
    if (id === "preset:near52-liq") setSort({ key: "vs52", dir: "desc" });
  };

  const openScan = (id: string) => {
    if (id.startsWith("preset:")) {
      openPreset(id);
      return;
    }
    const item = saved.find((s) => s.id === id);
    if (!item) return;
    setGroups(hydrate(item.groups.length ? item.groups : [emptyGroup()]));
    setFocus(item.groups[0]?.id ?? "");
    setName(item.name);
    setActiveId(item.id);
    setSnap(fp(item.name, item.groups.length ? item.groups : [emptyGroup()]));
  };

  const persist = (asNew = false) => {
    const item = saveScan(name, groups, asNew ? undefined : activeId ?? undefined);
    setActiveId(item.id);
    setName(item.name);
    setSnap(fp(item.name, groups));
    refreshList();
    show(asNew ? "Saved as new" : "Saved");
  };

  const makeDefault = () => {
    let id = activeId;
    if (!id) {
      const item = saveScan(name, groups);
      id = item.id;
      setActiveId(item.id);
      setSnap(fp(item.name, groups));
    }
    setDefaultScan(id);
    refreshList();
    show("Default set");
  };

  const removeSaved = () => {
    if (!activeId) return;
    deleteScan(activeId);
    const { scan, groups: g } = loadDefaultGroups();
    setGroups(hydrate(g));
    setFocus(g[0]?.id ?? "");
    setName(scan?.name ?? "Untitled");
    setActiveId(scan?.id ?? null);
    setSnap(fp(scan?.name ?? "Untitled", g));
    refreshList();
    show("Deleted");
  };

  const printHits = rows.filter((r) => r.sales_yoy != null || r.roe != null).length;
  const dirty = fp(name, groups) !== snap;

  const view = useMemo(() => {
    const mul = sort.dir === "asc" ? 1 : -1;
    const num = (v: string | number | null | undefined) => {
      if (v == null || v === "") return null;
      const n = typeof v === "number" ? v : parseFloat(v);
      return Number.isFinite(n) ? n : null;
    };
    const pick = (r: ScanHit): number | string | null => {
      switch (sort.key) {
        case "symbol":
          return r.symbol;
        case "name":
          return r.name;
        case "rs":
          return r.rs_rating;
        case "close":
          return num(r.close);
        case "chg":
          return num(r.change_pct);
        case "w":
          return num(r.chg_1w);
        case "m":
          return num(r.chg_1m);
        case "m3":
          return num(r.chg_3m);
        case "m6":
          return num(r.chg_6m);
        case "vs52":
          return num(r.pct_from_52w);
        case "rvol":
          return num(r.rvol);
        case "deliv":
          return num(r.delivery_pct);
        case "acc":
          return r.acc_dis ?? null;
        case "vol":
          return r.volume;
        case "tv":
          return num(r.tv_cr);
        case "adr":
          return num(r.adr);
        case "mcap":
          return num(r.market_cap_cr);
        case "pe":
          return num(r.trailing_pe);
        case "beta":
          return num(r.beta);
        case "peer":
          return r.peer_rank;
        case "sales":
          return num(r.sales_yoy);
        case "pat":
          return num(r.pat_yoy);
        case "opm":
          return num(r.opm_pct);
        case "roe":
          return num(r.roe);
        case "roce":
          return num(r.roce);
        case "sector":
          return r.sector;
        default:
          return r.rs_rating;
      }
    };
    return [...rows].sort((a, b) => {
      const av = pick(a);
      const bv = pick(b);
      if (av == null && bv == null) return a.symbol.localeCompare(b.symbol);
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "string" || typeof bv === "string") {
        return mul * String(av).localeCompare(String(bv));
      }
      if (av === bv) return a.symbol.localeCompare(b.symbol);
      return mul * (av < bv ? -1 : 1);
    });
  }, [rows, sort]);

  const clickSort = (key: string) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
  };

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  useEffect(() => {
    setPage(0);
  }, [rows, sort]);
  const pageCount = Math.max(1, Math.ceil(view.length / pageSize));
  const pageClamped = Math.min(page, pageCount - 1);
  const pageRows = view.slice(pageClamped * pageSize, pageClamped * pageSize + pageSize);

  return (
    <AppShell dense>
      <FilterPalette
        open={palette}
        onClose={() => setPalette(false)}
        onPick={(w) => addClause(stampWidget(w))}
      />
      <div className="flex h-[calc(100vh-var(--header-h)-16px)] min-h-0 flex-col gap-1.5">
        {viewMode === "table" && (
        <header className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-w-[8rem] max-w-[16rem] truncate bg-transparent text-[15px] font-semibold tracking-tight outline-none"
              aria-label="Scan name"
            />
            <span className="font-data shrink-0 text-[12px] text-muted">
              <span className="font-semibold text-primary">{loading ? "…" : hits.toLocaleString("en-IN")}</span>
              <span> / {universe ? universe.toLocaleString("en-IN") : "—"}</span>
            </span>
            <ScanOverview hits={hits} universe={universe} sectors={sectors} industries={industries} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex overflow-hidden rounded-md border border-border">
              {PINNED_UNIVERSES.map((u) => {
                const on = (u.code || "") === index;
                const hit = u.code ? universes.find((x) => x.code === u.code) : null;
                if (u.code && universes.length && !hit) return null;
                return (
                  <button
                    key={u.code || "all"}
                    type="button"
                    title={hit ? `${hit.members} names` : u.label}
                    onClick={() => setIndex(u.code)}
                    className={`px-2 py-1 text-[11px] font-semibold ${on ? "is-selected-slab" : "text-secondary"}`}
                  >
                    {u.label}
                  </button>
                );
              })}
            </div>
            <ScanPicker
              name={PRESETS.find((p) => p.name === name)?.name ?? (activeId ? name : "Screens")}
              activeId={activeId}
              defaultId={defaultId}
              saved={saved}
              onPickPreset={(p) => openPreset(p.id)}
              onPickSaved={openScan}
            />
            <ScanChrome
              dirty={dirty}
              isDefault={!!activeId && activeId === defaultId}
              canDelete={!!activeId}
              flash={flash}
              onSave={() => persist(false)}
              onSaveAs={() => persist(true)}
              onDefault={makeDefault}
              onNew={() => {
                const g = [emptyGroup()];
                setGroups(g);
                setFocus(g[0].id);
                setName("Untitled");
                setActiveId(null);
                setSnap(fp("Untitled", g));
              }}
              onDelete={removeSaved}
            />
            <DeskActions
              symbols={rows.map((r) => r.symbol)}
              onExport={() =>
                downloadCsv(
                  `aether-scan-${name.replace(/\s+/g, "-").toLowerCase()}`,
                  ["symbol", "rs", "chg", "1w", "1m", "vs52w", "mcap", "pe", "rvol", "sales_yoy", "roe", "sector"],
                  rows.map((r) => [
                    r.symbol,
                    r.rs_rating,
                    r.change_pct,
                    r.chg_1w,
                    r.chg_1m,
                    r.pct_from_52w,
                    r.market_cap_cr,
                    r.trailing_pe,
                    r.rvol,
                    r.sales_yoy,
                    r.roe,
                    r.sector,
                  ])
                )
              }
              dense
            />
          </div>
        </header>
        )}

        {viewMode === "table" && !filtersOpen && (
          <div
            className="flex shrink-0 items-center justify-between rounded-lg px-3 py-2"
            style={{ background: "var(--charcoal)", color: "#f5f5f2" }}
          >
            <span className="text-[12px] text-white/60">
              {clauseCount(groups)} filter{clauseCount(groups) === 1 ? "" : "s"} applied · {hits.toLocaleString("en-IN")} hits
            </span>
            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              className="text-[12px] font-semibold"
              style={{ color: "var(--accent)" }}
            >
              Show filters
            </button>
          </div>
        )}
        {viewMode === "table" && filtersOpen && (
        <FilterBank onAdd={addClause} live={on} onOpenPalette={() => setPalette(true)}>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-[11px] text-white/40">
              <span>Groups AND together. ALL = every chip in the block. ANY = at least one.</span>
              <Tip tip="A group is a bucket of filters. The name must pass every group. Inside a group, ALL means pass every filter; ANY means pass one of them. Example: (RS≥80 AND near 52W) AND (Banks OR NBFCs)." />
            </div>
            {groups.map((g, i) => (
              <div key={g.id}>
                {i > 0 && (
                  <p className="mb-1 pl-1 font-data text-[10px] font-semibold uppercase tracking-wider text-white/30">and</p>
                )}
                <div className="flex items-start gap-2">
                  <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setFocus(g.id)}
                      className="font-data text-[12px] font-semibold uppercase tracking-wide text-white/70"
                      style={{ color: focus === g.id ? "var(--accent)" : undefined }}
                      title="Filters you add go into the focused group"
                    >
                      {i + 1}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode(g.id, g.mode === "all" ? "any" : "all")}
                      className="rounded-sm px-1.5 py-0.5 font-data text-[12px] font-semibold"
                      style={
                        focus === g.id
                          ? { background: "var(--accent)", color: "var(--accent-ink)" }
                          : { color: "rgba(255,255,255,0.35)" }
                      }
                      title={g.mode === "all" ? "Must pass every filter in this group" : "Must pass at least one filter in this group"}
                    >
                      {g.mode === "all" ? "ALL" : "ANY"}
                    </button>
                    {groups.length > 1 && (
                      <button type="button" onClick={() => dropGroup(g.id)} className="text-[12px] text-white/35 hover:text-white">
                        ×
                      </button>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1">
                    {!g.clauses.length && <span className="py-0.5 text-[13px] text-white/30">Empty — add from the row above</span>}
                    {g.clauses.map((c) => {
                      const key = c.uid ?? c.id;
                      return (
                        <ClauseChip key={key} clause={c} onVal={(v) => setVal(g.id, key, v)} onPeel={() => peel(g.id, key)} />
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
            <div className="flex items-center gap-3">
              <button type="button" onClick={addGroup} className="text-[11px] text-white/40 hover:text-white">
                + Group
              </button>
              <span className="ml-auto text-[10px] text-white/30">
                Print {printHits}/{rows.length || 0} · click headers to sort
              </span>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="text-[11px] font-semibold"
                style={{ color: "var(--accent)" }}
              >
                Hide filters
              </button>
            </div>
          </div>
        </FilterBank>
        )}

        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface">
              {error && <p className="px-3 py-2 text-sm text-down">{error}</p>}

              <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
                {viewMode === "charts" && (
                  <span className="mr-2 truncate font-data text-[12px] text-muted">
                    <span className="font-semibold text-primary">{name}</span>
                    <span className="ml-2">
                      {hits.toLocaleString("en-IN")} / {universe ? universe.toLocaleString("en-IN") : "—"}
                    </span>
                  </span>
                )}
                {viewMode === "table" &&
                  (["overview", "performance", "technicals", "valuation", "custom"] as ColTab[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setColTab(t)}
                      className={`rounded-md px-2.5 py-1.5 text-[12px] font-semibold capitalize ${colTab === t ? "is-selected-slab" : ""}`}
                      style={colTab === t ? undefined : { color: "var(--text-secondary)" }}
                    >
                      {t}
                    </button>
                  ))}
                <span className="ml-auto" />
                <button
                  type="button"
                  onClick={() => {
                    // Only force filters back open when actually arriving from
                    // Charts view — a Table click while already in Table view
                    // shouldn't undo a deliberate "Hide filters" collapse.
                    if (viewMode !== "table") setFiltersOpen(true);
                    setViewMode("table");
                  }}
                  className={`flex items-center justify-center rounded-md px-2.5 py-1.5 ${viewMode === "table" ? "is-selected-slab" : ""}`}
                  style={viewMode === "table" ? undefined : { color: "var(--text-secondary)" }}
                >
                  <IconTable />
                </button>
                <button
                  type="button"
                  title="Charts"
                  onClick={() => {
                    setViewMode("charts");
                    setFiltersOpen(false);
                  }}
                  className={`flex items-center justify-center rounded-md px-2.5 py-1.5 ${viewMode === "charts" ? "is-selected-slab" : ""}`}
                  style={viewMode === "charts" ? undefined : { color: "var(--text-secondary)" }}
                >
                  <IconCandles />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-hidden">
                {viewMode === "charts" ? (
                  loading && !view.length ? (
                    <DeskLoader variant="fill" label="Scanning" />
                  ) : (
                    <ChartGrid items={view.map((r) => ({ symbol: r.symbol, label: r.rs_rating != null ? `RS ${r.rs_rating}` : undefined }))} />
                  )
                ) : (
              <div className="h-full overflow-auto">
                <table className="desk-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <Th k="symbol" sort={sort} onSort={clickSort} pin>
                        Symbol
                      </Th>
                      {showCol(colTab, "name") && (
                        <Th k="name" sort={sort} onSort={clickSort}>
                          Name
                        </Th>
                      )}
                      {showCol(colTab, "rs") && (
                        <Th k="rs" sort={sort} onSort={clickSort} num>
                          RS
                        </Th>
                      )}
                      {showCol(colTab, "close") && (
                        <Th k="close" sort={sort} onSort={clickSort} num>
                          Close
                        </Th>
                      )}
                      {showCol(colTab, "chg") && (
                        <Th k="chg" sort={sort} onSort={clickSort} num>
                          1D
                        </Th>
                      )}
                      {showCol(colTab, "w") && (
                        <Th k="w" sort={sort} onSort={clickSort} num>
                          1W
                        </Th>
                      )}
                      {showCol(colTab, "m") && (
                        <Th k="m" sort={sort} onSort={clickSort} num>
                          1M
                        </Th>
                      )}
                      {showCol(colTab, "m3") && (
                        <Th k="m3" sort={sort} onSort={clickSort} num>
                          3M
                        </Th>
                      )}
                      {showCol(colTab, "m6") && (
                        <Th k="m6" sort={sort} onSort={clickSort} num>
                          6M
                        </Th>
                      )}
                      {showCol(colTab, "vs52") && (
                        <Th k="vs52" sort={sort} onSort={clickSort} num>
                          vs 52W
                        </Th>
                      )}
                      {showCol(colTab, "vol") && (
                        <Th k="vol" sort={sort} onSort={clickSort} num>
                          Vol
                        </Th>
                      )}
                      {showCol(colTab, "rvol") && (
                        <Th k="rvol" sort={sort} onSort={clickSort} num>
                          RVOL
                        </Th>
                      )}
                      {showCol(colTab, "deliv") && (
                        <Th k="deliv" sort={sort} onSort={clickSort} num>
                          Deliv%
                        </Th>
                      )}
                      {showCol(colTab, "acc") && (
                        <Th k="acc" sort={sort} onSort={clickSort}>
                          A/D
                        </Th>
                      )}
                      {showCol(colTab, "tv") && (
                        <Th k="tv" sort={sort} onSort={clickSort} num>
                          TV
                        </Th>
                      )}
                      {showCol(colTab, "adr") && (
                        <Th k="adr" sort={sort} onSort={clickSort} num>
                          ADR
                        </Th>
                      )}
                      {showCol(colTab, "mcap") && (
                        <Th k="mcap" sort={sort} onSort={clickSort} num>
                          Mcap
                        </Th>
                      )}
                      {showCol(colTab, "pe") && (
                        <Th k="pe" sort={sort} onSort={clickSort} num>
                          PE
                        </Th>
                      )}
                      {showCol(colTab, "beta") && (
                        <Th k="beta" sort={sort} onSort={clickSort} num>
                          Beta
                        </Th>
                      )}
                      {showCol(colTab, "sales") && (
                        <Th k="sales" sort={sort} onSort={clickSort} num>
                          Sales YoY
                        </Th>
                      )}
                      {showCol(colTab, "pat") && (
                        <Th k="pat" sort={sort} onSort={clickSort} num>
                          PAT YoY
                        </Th>
                      )}
                      {showCol(colTab, "opm") && (
                        <Th k="opm" sort={sort} onSort={clickSort} num>
                          OPM
                        </Th>
                      )}
                      {showCol(colTab, "roe") && (
                        <Th k="roe" sort={sort} onSort={clickSort} num>
                          ROE
                        </Th>
                      )}
                      {showCol(colTab, "roce") && (
                        <Th k="roce" sort={sort} onSort={clickSort} num>
                          ROCE
                        </Th>
                      )}
                      {showCol(colTab, "sector") && (
                        <Th k="sector" sort={sort} onSort={clickSort}>
                          Sector
                        </Th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((r, i) => (
                      <tr key={r.symbol}>
                        <td className="font-data text-muted">{pageClamped * pageSize + i + 1}</td>
                        <td data-pin="true">
                          <StockLink symbol={r.symbol} />
                        </td>
                        {showCol(colTab, "name") && (
                          <td className="max-w-[150px] truncate text-secondary">{r.name}</td>
                        )}
                        {showCol(colTab, "rs") && (
                          <td className="num font-data font-semibold">{r.rs_rating ?? "—"}</td>
                        )}
                        {showCol(colTab, "close") && (
                          <td className="num font-data">{r.close != null ? fmtPrice(r.close) : "—"}</td>
                        )}
                        {showCol(colTab, "chg") && (
                          <td className={`num font-data ${r.change_pct != null ? changeClass(r.change_pct) : ""}`}>
                            {r.change_pct != null ? fmtPct(r.change_pct) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "w") && (
                          <td className={`num font-data ${r.chg_1w != null ? changeClass(r.chg_1w) : ""}`}>
                            {r.chg_1w != null ? fmtPct(r.chg_1w) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "m") && (
                          <td className={`num font-data ${r.chg_1m != null ? changeClass(r.chg_1m) : ""}`}>
                            {r.chg_1m != null ? fmtPct(r.chg_1m) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "m3") && (
                          <td className={`num font-data ${r.chg_3m != null ? changeClass(r.chg_3m) : ""}`}>
                            {r.chg_3m != null ? fmtPct(r.chg_3m) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "m6") && (
                          <td className={`num font-data ${r.chg_6m != null ? changeClass(r.chg_6m) : ""}`}>
                            {r.chg_6m != null ? fmtPct(r.chg_6m) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "vs52") && (
                          <td className={`num font-data ${r.pct_from_52w != null ? changeClass(r.pct_from_52w) : ""}`}>
                            {r.pct_from_52w != null ? fmtPct(r.pct_from_52w) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "vol") && (
                          <td className="num font-data">{r.volume != null ? fmtVolume(r.volume) : "—"}</td>
                        )}
                        {showCol(colTab, "rvol") && (
                          <td className="num font-data">{r.rvol != null ? parseFloat(r.rvol).toFixed(2) : "—"}</td>
                        )}
                        {showCol(colTab, "deliv") && (
                          <td className="num font-data">
                            {r.delivery_pct != null ? parseFloat(r.delivery_pct).toFixed(1) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "acc") && <td className="font-data">{r.acc_dis ?? "—"}</td>}
                        {showCol(colTab, "tv") && (
                          <td className="num font-data">
                            {r.tv_cr != null ? parseFloat(r.tv_cr).toFixed(1) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "adr") && (
                          <td className="num font-data">{r.adr != null ? parseFloat(r.adr).toFixed(1) : "—"}</td>
                        )}
                        {showCol(colTab, "mcap") && (
                          <td className="num font-data text-secondary">
                            {r.market_cap_cr != null ? Math.round(parseFloat(r.market_cap_cr)).toLocaleString("en-IN") : "—"}
                          </td>
                        )}
                        {showCol(colTab, "pe") && (
                          <td className="num font-data">
                            {r.trailing_pe != null ? parseFloat(r.trailing_pe).toFixed(1) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "beta") && (
                          <td className="num font-data">{r.beta != null ? parseFloat(r.beta).toFixed(2) : "—"}</td>
                        )}
                        {showCol(colTab, "sales") && (
                          <td className={`num font-data ${r.sales_yoy != null ? changeClass(parseFloat(r.sales_yoy) * 100) : ""}`}>
                            {r.sales_yoy != null ? fmtPct(parseFloat(r.sales_yoy) * 100) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "pat") && (
                          <td className={`num font-data ${r.pat_yoy != null ? changeClass(parseFloat(r.pat_yoy) * 100) : ""}`}>
                            {r.pat_yoy != null ? fmtPct(parseFloat(r.pat_yoy) * 100) : "—"}
                          </td>
                        )}
                        {showCol(colTab, "opm") && (
                          <td className="num font-data">{r.opm_pct != null ? `${parseFloat(r.opm_pct).toFixed(1)}%` : "—"}</td>
                        )}
                        {showCol(colTab, "roe") && (
                          <td className="num font-data">{r.roe != null ? `${parseFloat(r.roe).toFixed(1)}%` : "—"}</td>
                        )}
                        {showCol(colTab, "roce") && (
                          <td className="num font-data">{r.roce != null ? `${parseFloat(r.roce).toFixed(1)}%` : "—"}</td>
                        )}
                        {showCol(colTab, "sector") && <td className="text-muted">{r.sector ?? "—"}</td>}
                      </tr>
                    ))}
                    {loading && !rows.length && (
                      <tr>
                        <td colSpan={24} className="py-8">
                          <DeskLoader variant="inline" label="Scanning" />
                        </td>
                      </tr>
                    )}
                    {!loading && !rows.length && (
                      <tr>
                        <td colSpan={24} className="py-8 text-center text-sm text-muted">
                          Zero hits. Drop a group or loosen a number.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              )}
              </div>

              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-2 py-1.5">
                <span className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={pageClamped <= 0}
                    className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 font-data text-[12px] font-semibold text-secondary hover:text-primary disabled:opacity-30 disabled:hover:text-secondary"
                  >
                    ‹ Prev
                  </button>
                  <span className="font-data text-[11px] text-muted">
                    {view.length === 0 ? 0 : pageClamped * pageSize + 1}-{Math.min((pageClamped + 1) * pageSize, view.length)} of{" "}
                    {view.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                    disabled={pageClamped >= pageCount - 1}
                    className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 font-data text-[12px] font-semibold text-secondary hover:text-primary disabled:opacity-30 disabled:hover:text-secondary"
                  >
                    Next ›
                  </button>
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-muted">Rows</span>
                  <div className="flex overflow-hidden rounded-md border border-border">
                    {[25, 50, 100, 200].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setPageSize(n);
                          setPage(0);
                        }}
                        className={`px-2 py-1 font-data text-[11px] font-semibold ${
                          pageSize === n ? "is-selected-slab" : "text-secondary"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
        </section>
      </div>
    </AppShell>
  );
}

function Th({
  k,
  sort,
  onSort,
  num,
  pin,
  children,
}: {
  k: string;
  sort: { key: string; dir: "asc" | "desc" };
  onSort: (k: string) => void;
  num?: boolean;
  pin?: boolean;
  children: ReactNode;
}) {
  const on = sort.key === k;
  return (
    <th className={num ? "num" : undefined} data-pin={pin ? "true" : undefined}>
      <button type="button" onClick={() => onSort(k)} className="group inline-flex items-center gap-1 hover:text-primary">
        {children}
        <span className="font-data text-[10px] text-muted">
          {on ? (
            sort.dir === "desc" ? "↓" : "↑"
          ) : (
            <span className="opacity-0 group-hover:opacity-60">↕</span>
          )}
        </span>
      </button>
    </th>
  );
}

function hydrate(groups: ScanGroup[]): ScanGroup[] {
  return groups.map((g) => ({
    ...g,
    clauses: g.clauses.map((c) => ({ ...c, uid: c.uid ?? crypto.randomUUID() })),
  }));
}

const PINNED_UNIVERSES = [
  { code: "", label: "All EQ" },
  { code: "NIFTY50", label: "Nifty 50" },
  { code: "NIFTY100", label: "100" },
  { code: "NIFTY500", label: "500" },
  { code: "NIFTYBANK", label: "Bank" },
];

function fp(name: string, groups: ScanGroup[]): string {
  return JSON.stringify({
    name,
    groups: groups.map((g) => ({
      mode: g.mode,
      clauses: g.clauses.map((c) => ({ id: c.id, value: c.value })),
    })),
  });
}
