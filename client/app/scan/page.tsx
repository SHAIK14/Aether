"use client";

import { useScanSync, useScanWatch } from "@/lib/scanWatch";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { EngineGrid } from "@/components/charts/EngineGrid";
import { IconCandles, IconTable } from "@/components/charts/LayoutIcons";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type ScanHit, type ScanSlice } from "@/lib/api";
import { downloadCsv } from "@/lib/exportDesk";
import { openInChart } from "@/lib/chartEngine/handoff";
import { ScanChrome, useFlash } from "@/components/scan/ScanChrome";
import { ScanOverview } from "@/components/scan/ScanOverview";
import { ScreenSheet } from "@/components/scan/ScreenSheet";
import { ColumnPicker } from "@/components/scan/ColumnPicker";
import {
  clauseCaption,
  clauseCount,
  emptyGroup,
  parsePipe,
  type ScanClause,
  type ScanGroup,
} from "@/lib/scanAtoms";
import { PRESETS } from "@/lib/scanPresets";
import {
  aggregate,
  COL_BY_KEY,
  defaultColPrefs,
  loadColPrefs,
  saveColPrefs,
  type ColPrefs,
  columnHint,
} from "@/lib/scanColumns";
import {
  deleteScan,
  listScans,
  loadDefaultGroups,
  saveScan,
  setDefaultScan,
  type SavedScan,
} from "@/lib/scanStore";

import { STANDARD_LABEL, shariahClauseValue, useShariah } from "@/lib/shariah";
export default function ScanPage() {
  const shariah = useShariah();
  // Stable string so the scan re-runs only when the filter actually changes.
  const shariahClause = shariah.settings.enabled ? shariahClauseValue(shariah.settings) : "";
  const [groups, setGroups] = useState<ScanGroup[]>([emptyGroup()]);
  const [focus, setFocus] = useState<string>("");
  const [saved, setSaved] = useState<SavedScan[]>([]);
  const [defaultId, setDefaultId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [name, setName] = useState("All stocks");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [rows, setRows] = useState<ScanHit[]>([]);
  const [hits, setHits] = useState(0);
  const [universe, setUniverse] = useState(0);
  const [sectors, setSectors] = useState<ScanSlice[]>([]);
  const [industries, setIndustries] = useState<ScanSlice[]>([]);
  // "NEW entrants" lens: 0 = off, else trading sessions back (1 = 1D, 5 = 1W).
  // When on, the results table is filtered to only the stocks that newly
  // entered this screen since `compareAsof`.
  const [newBack, setNewBack] = useState(0);
  const [compareAsof, setCompareAsof] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "rs", dir: "desc" });
  // Deliberately starts at the server-rendered default ("table") on every
  // render, client included -- reading window.location during the initial
  // render (even just client-side-only via typeof window) makes hydration
  // produce different markup than the server pass and React discards the
  // whole tree. The real URL-based restore happens in the mount effect below,
  // which only ever runs post-hydration.
  const [viewMode, setViewModeState] = useState<"table" | "charts">("table");
  const [colPrefs, setColPrefsState] = useState<ColPrefs>(defaultColPrefs);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const setColPrefs = useCallback((p: ColPrefs) => {
    setColPrefsState(p);
    saveColPrefs(p);
  }, []);
  const cols = useMemo(
    () => colPrefs.order.filter((k) => colPrefs.visible.includes(k)).map((k) => COL_BY_KEY[k]).filter(Boolean),
    [colPrefs],
  );
  const dataCols = useMemo(() => cols.filter((c) => c.key !== "symbol"), [cols]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "charts") {
      setViewModeState("charts");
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
  const scanWatch = useScanWatch();
  useScanSync(() => refreshList());
  const [universes, setUniverses] = useState<{ code: string; name: string; members: number }[]>([]);
  const { flash, show } = useFlash();

  useEffect(() => {
    const { scan, groups: g0 } = loadDefaultGroups();
    // Deep-link from Industry Pulse etc.: /scan?industry=… or ?sector=… opens
    // the scanner pre-filtered to that group so you can hunt the full roster.
    const wantInd = new URLSearchParams(window.location.search).get("industry");
    const wantSec = new URLSearchParams(window.location.search).get("sector");
    const g =
      wantInd || wantSec
        ? [{ ...emptyGroup(), clauses: [{ id: wantInd ? "industry_eq" : "sector_eq", value: (wantInd || wantSec) as string }] }]
        : g0;
    setGroups(hydrate(g));
    setFocus(g[0]?.id ?? "");
    setName(wantInd || wantSec || scan?.name || "All stocks");
    setActiveId(wantInd || wantSec ? null : scan?.id ?? null);
    setSnap(fp(wantInd || wantSec || scan?.name || "All stocks", g));
    // Deep-link from Track record: /scan?preset=preset:early-leaders.
    const wantPreset = PRESETS.find((x) => x.id === new URLSearchParams(window.location.search).get("preset"));
    if (wantPreset) {
      const pg = hydrate(wantPreset.groups());
      setGroups(pg);
      setFocus(pg[0]?.id ?? "");
      setName(wantPreset.name);
      setActiveId(null);
      setSnap("");
    }
    refreshList();
    setColPrefsState(loadColPrefs());
    setHydrated(true);
    void api.indexUniverses().then((r) => setUniverses(r.universes)).catch(() => setUniverses([]));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSheetOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const refreshList = () => {
    const s = listScans();
    setSaved(s.items);
    setDefaultId(s.defaultId);
  };

  // Only the newest in-flight scan may write state — rapid filter / NEW-lens
  // toggles otherwise let a slow earlier response (or its error) clobber the
  // latest result.
  const runSeq = useRef(0);
  const run = useCallback(async (next: ScanGroup[]) => {
    const seq = ++runSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.scanRun({
        groups: [
          ...next.map((g) => ({ mode: g.mode, clauses: g.clauses })),
          // Global Shariah filter (Settings) rides along as one more AND group.
          ...(shariahClause
            ? [{ mode: "all" as const, clauses: [{ id: "shariah", value: shariahClause }] }]
            : []),
        ],
        limit: 500,
        index: index || null,
        compare_sessions_back: newBack || undefined,
      });
      if (seq !== runSeq.current) return;
      // "NEW" lens on -> the table IS the list of fresh entrants; off -> full screen.
      setRows(newBack ? res.entered ?? [] : res.rows);
      setHits(res.hit_count);
      setUniverse(res.universe);
      setSectors(res.sectors ?? []);
      setIndustries(res.industries ?? []);
      setCompareAsof(res.compare_asof ?? null);
    } catch {
      if (seq !== runSeq.current) return;
      setError("Scan failed. Is the API up?");
      setRows([]);
      setHits(0);
      setSectors([]);
      setIndustries([]);
    } finally {
      if (seq === runSeq.current) setLoading(false);
    }
  }, [index, newBack, shariahClause]);

  useEffect(() => {
    if (!hydrated) return;
    const t = window.setTimeout(() => void run(groups), 220);
    return () => window.clearTimeout(t);
  }, [groups, run, hydrated, index]);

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
    if (!asNew) void scanWatch.update({ id: item.id, name: item.name, groups, index: index || null });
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
    setName(scan?.name ?? "All stocks");
    setActiveId(scan?.id ?? null);
    setSnap(fp(scan?.name ?? "All stocks", g));
    refreshList();
    show("Deleted");
  };

  const dirty = fp(name, groups) !== snap;

  const [find, setFind] = useState("");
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
        case "delivAvg":
          return num(r.deliv_avg_pct);
        case "delivRatio":
          return num(r.deliv_ratio);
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
        case "conv22":
          return num(r.conviction_22d);
        case "conv5":
          return num(r.conviction_5d);
        case "shariah":
          return (shariah.settings.standard === "aaoifi" ? r.shariah_aaoifi : r.shariah_tasis) ?? null;
        case "groupHot":
          return num(r.group_hot_pct);
        case "orderPct":
          return num(r.order_pct);
        case "storyPri":
          return r.story_priority ?? null;
        case "orderBook":
          return num(r.order_book_years);
        case "ext":
          return num(r.ext_atr);
        case "rs1m":
          return r.rs_1m ?? null;
        case "rsChg":
          return r.rs_chg_1m ?? null;
        case "bursts":
          return r.bursts_3m ?? null;
        case "downCap":
          return num(r.down_capture);
        case "sector":
          return r.sector;
        default:
          return r.rs_rating;
      }
    };
    const t = find.trim().toUpperCase();
    const base = t ? rows.filter((r) => r.symbol.includes(t) || (r.name ?? "").toUpperCase().includes(t)) : rows;
    return [...base].sort((a, b) => {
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
  }, [rows, sort, shariah.settings.standard, find]);

  const clickSort = (key: string) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
  };
  const sortChanged = sort.key !== "rs" || sort.dir !== "desc";

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [rows, sort]);

  const filterSummary = useMemo(
    () => groups.flatMap((g) => g.clauses).map(clauseCaption).join(" · "),
    [groups],
  );
  const toggleRow = useCallback((sym: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(sym)) n.delete(sym);
      else n.add(sym);
      return n;
    });
  }, []);

  const [dragCol, setDragCol] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);

  // Per-column width overrides for the fixed-layout results table. Persisted;
  // double-click a resize handle to clear one back to its default.
  const [colw, setColw] = useState<Record<string, number>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem("aether.scan.colw.v1");
      if (raw) setColw(JSON.parse(raw) as Record<string, number>);
    } catch {
      /* ignore */
    }
  }, []);
  const persistColw = (next: Record<string, number>) => {
    try {
      localStorage.setItem("aether.scan.colw.v1", JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };
  const colWidth = useCallback(
    (key: string) => {
      if (colw[key] != null) return colw[key];
      if (key === "symbol") return 176;
      const c = COL_BY_KEY[key];
      return c?.w ?? (c?.num ? 92 : 128);
    },
    [colw],
  );
  const startResize = (key: string, e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const th = (e.currentTarget as HTMLElement).closest("th");
    const startW = th?.getBoundingClientRect().width ?? colWidth(key);
    const move = (ev: PointerEvent) => {
      const w = Math.max(48, Math.round(startW + (ev.clientX - startX)));
      setColw((c) => ({ ...c, [key]: w }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setColw((c) => {
        persistColw(c);
        return c;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const resetWidth = (key: string) =>
    setColw((c) => {
      const n = { ...c };
      delete n[key];
      persistColw(n);
      return n;
    });
  const reorderCol = useCallback(
    (from: string, to: string) => {
      if (from === to) return;
      setColPrefs((() => {
        const order = [...colPrefs.order];
        const fi = order.indexOf(from);
        const ti = order.indexOf(to);
        if (fi < 0 || ti < 0) return colPrefs;
        order.splice(fi, 1);
        order.splice(order.indexOf(to) + (fi < ti ? 1 : 0), 0, from);
        return { order, visible: order.filter((k) => colPrefs.visible.includes(k)) };
      })());
    },
    [colPrefs, setColPrefs],
  );
  const pageCount = Math.max(1, Math.ceil(view.length / pageSize));
  const pageClamped = Math.min(page, pageCount - 1);
  const pageRows = view.slice(pageClamped * pageSize, pageClamped * pageSize + pageSize);

  return (
    <AppShell dense bleed>
      <h1 className="sr-only">Stock screener</h1>
      <ScreenSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        name={name}
        groups={groups}
        hits={hits}
        universe={universe}
        loading={loading}
        saved={saved}
        activeId={activeId}
        defaultId={defaultId}
        onAdd={addClause}
        onSetVal={setVal}
        onPeel={peel}
        onReset={() => {
          const g = [emptyGroup()];
          setGroups(g);
          setFocus(g[0].id);
        }}
        onOpenPreset={(p) => openPreset(p.id)}
        onOpenSaved={openScan}
        universeCode={index}
        onUniverseChange={setIndex}
        universeOptions={PINNED_UNIVERSES.filter((u) => u.code)
          .map((u) => {
            const hit = universes.find((x) => x.code === u.code);
            return { code: u.code, name: u.label, members: hit?.members ?? 0 };
          })
          .filter((u) => !universes.length || universes.some((x) => x.code === u.code))}
        chrome={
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
              setName("All stocks");
              setActiveId(null);
              setSnap(fp("All stocks", g));
            }}
            onDelete={removeSaved}
            watch={{
              on: scanWatch.watched(activeId),
              can: scanWatch.signedIn && !!activeId,
              onToggle: () => {
                if (!activeId || !scanWatch.signedIn) return show(scanWatch.signedIn ? "Save the scan first" : "Sign in for alerts");
                void scanWatch.toggle({ id: activeId, name, groups, index: index || null }).then((r) => show(r == null ? "Could not save" : r ? "Alerts on" : "Alerts off"));
              },
            }}
          />
        }
      />
      <div data-own-cmdk="" className="flex h-[calc(100vh-var(--header-h))] min-h-0 flex-col overflow-hidden bg-page">
        {/* ── one strip, one surface ── */}
        <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-page px-3 py-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-8 min-w-[6rem] max-w-[13rem] shrink truncate rounded-lg border border-transparent bg-transparent px-2 text-[15px] font-semibold tracking-tight outline-none transition-colors hover:border-border focus:border-accent focus:bg-surface"
            aria-label="Scan name"
          />
          <span className="shrink-0 font-data text-[13px]">
            <span className="font-semibold tabular-nums text-primary">{loading ? "…" : hits.toLocaleString("en-IN")}</span>
            <span className="text-muted"> / {universe ? universe.toLocaleString("en-IN") : "—"}</span>
          </span>
          <label className="shrink-0">
            <span className="sr-only">Find a symbol or name in the results</span>
            <input
              value={find}
              onChange={(e) => {
                setFind(e.target.value);
                setPage(0);
              }}
              placeholder="Find in results"
              className="h-8 w-40 rounded-lg bg-hover px-3 text-[13px] text-primary outline-none placeholder:text-muted focus:shadow-[0_0_0_2px_var(--active-mark)]"
            />
          </label>
          {newBack > 0 && (
            <span
              className="ui-badge shrink-0 font-data motion-safe:animate-[fadeIn_140ms_ease-out]"
              data-tone="up"
              title={compareAsof ? `Compared against the ${compareAsof} close` : undefined}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-up" />
              {loading ? "…" : view.length.toLocaleString("en-IN")} new
              <span className="font-normal text-up/70">since {newBack === 1 ? "1D" : "1W"}</span>
              {compareAsof && <span className="font-normal text-muted">· {compareAsof}</span>}
            </span>
          )}
          {shariahClause && (
            <Link
              href="/settings"
              className="ui-badge shrink-0"
              data-tone="up"
              title={`Only Shariah-compliant stocks${shariah.settings.includeDoubtful ? " and doubtful ones" : ""} · ${STANDARD_LABEL[shariah.settings.standard]}`}
            >
              Shariah only
            </Link>
          )}
          <span role="status" aria-live="polite" className="sr-only">
            {loading ? "Scanning…" : `${hits.toLocaleString("en-IN")} of ${universe.toLocaleString("en-IN")} stocks match`}
          </span>
          <ScanOverview hits={hits} universe={universe} sectors={sectors} industries={industries} />
          {filterSummary && (
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="min-w-0 flex-1 truncate text-left text-xs text-muted hover:text-secondary max-sm:order-last max-sm:basis-full"
              title="Edit filters"
            >
              {filterSummary}
            </button>
          )}
          <span className="ml-auto" />
          <div
            className="flex shrink-0 items-center gap-1.5"
            title="Filter the table to only the stocks that newly entered this screen since 1 day / 1 week ago"
          >
            <span className="text-xs font-medium text-secondary">Newly entered</span>
            <div className="ui-segmented">
              {([
                [0, "Off"],
                [1, "1D"],
                [5, "1W"],
              ] as const).map(([n, lbl]) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setNewBack(n)}
                  className={`font-data ${
                    newBack === n ? "is-selected-slab" : "text-secondary hover:text-primary"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className={`ui-button shrink-0 ${
              clauseCount(groups) > 0 || index
                ? ""
                : ""
            }`}
            data-variant={clauseCount(groups) > 0 || index ? "primary" : "secondary"}
            title="Edit filters (⌘K)"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M2 3h12l-4.5 5.5V13L6.5 11V8.5L2 3z" />
            </svg>
            Filters
            {clauseCount(groups) > 0 && (
              <span className="rounded-full bg-hover px-1.5 py-0.5 font-data text-xs text-secondary">{clauseCount(groups)}</span>
            )}
          </button>
          {viewMode === "table" && <ColumnPicker prefs={colPrefs} onChange={setColPrefs} />}
          <DeskActions
            symbols={rows.map((r) => r.symbol)}
            onExport={() =>
              downloadCsv(
                `aether-scan-${name.replace(/\s+/g, "-").toLowerCase()}`,
                ["symbol", "rs", "chg", "1w", "1m", "vs52w", "mcap", "pe", "rvol", "sales_yoy", "roe", "sector"],
                rows.map((r) => [
                  r.symbol, r.rs_rating, r.change_pct, r.chg_1w, r.chg_1m, r.pct_from_52w,
                  r.market_cap_cr, r.trailing_pe, r.rvol, r.sales_yoy, r.roe, r.sector,
                ])
              )
            }
            selectedSymbols={view.filter((r) => selected.has(r.symbol)).map((r) => r.symbol)}
            onExportSelected={() =>
              downloadCsv(
                `aether-scan-selected`,
                ["symbol", "rs", "chg", "1w", "1m", "vs52w", "mcap", "sector"],
                view
                  .filter((r) => selected.has(r.symbol))
                  .map((r) => [r.symbol, r.rs_rating, r.change_pct, r.chg_1w, r.chg_1m, r.pct_from_52w, r.market_cap_cr, r.sector])
              )
            }
            onClearSelection={() => setSelected(new Set())}
            dense
          />
          <div className="ui-segmented shrink-0">
            <button
              type="button"
              aria-label="Table view"
              onClick={() => setViewMode("table")}
              className={`flex items-center justify-center px-2.5 py-1.5 ${viewMode === "table" ? "is-selected-slab" : "text-secondary"}`}
            >
              <IconTable />
            </button>
            <button
              type="button"
              aria-label="Charts view"
              onClick={() => setViewMode("charts")}
              className={`flex items-center justify-center px-2.5 py-1.5 ${viewMode === "charts" ? "is-selected-slab" : "text-secondary"}`}
            >
              <IconCandles />
            </button>
          </div>
          <button
            type="button"
            className="ui-button shrink-0"
            data-variant="secondary"
            disabled={!view.length}
            title="Open these results in the chart workspace (new tab). Selected rows only, when some are selected."
            onClick={() => {
              const picked = view.filter((r) => selected.has(r.symbol)).map((r) => r.symbol);
              openInChart(picked.length ? `${name} · selected` : name, picked.length ? picked : view.map((r) => r.symbol));
            }}
          >
            Open in chart ↗
          </button>
        </header>

        {error && <p className="ui-feedback m-2 shrink-0 text-down" data-tone="error">{error}</p>}

        <div className="relative min-h-0 flex-1 overflow-hidden" aria-busy={loading}>
          {loading && (
            <>
              <div className="pointer-events-none absolute inset-x-0 top-0 z-30 h-[3px] overflow-hidden bg-hover">
                <div className="h-full w-1/4 rounded-r bg-active-mark motion-safe:animate-[indeterminate_1.05s_ease-in-out_infinite]" />
              </div>
              {rows.length > 0 && (
                <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full border border-border bg-surface px-3 py-1 font-data text-xs font-semibold text-secondary shadow-[var(--shadow-card)] motion-safe:animate-[fadeIn_140ms_ease-out]">
                  {newBack > 0 ? `Finding new entrants…` : "Scanning…"}
                </div>
              )}
            </>
          )}
          <div className={`h-full transition-opacity duration-150 ${loading && rows.length > 0 ? "pointer-events-none opacity-40" : ""}`}>
                {viewMode === "charts" ? (
                  loading && !view.length ? (
                    <DeskLoader variant="fill" label="Scanning" />
                  ) : (
                    <EngineGrid
                      items={view.map((r) => ({ symbol: r.symbol, label: r.rs_rating != null ? `RS ${r.rs_rating}` : undefined }))}
                      selected={selected}
                      onToggleSelect={toggleRow}
                      listName={name}
                      hideOpenAll
                    />
                  )
                ) : loading && !rows.length ? (
                  <div className="flex h-full items-center justify-center">
                    <DeskLoader variant="fill" label="Scanning" />
                  </div>
                ) : !rows.length ? (
                  <div className="flex h-full items-center justify-center text-sm text-muted">
                    {newBack > 0
                      ? `No new entrants since ${newBack === 1 ? "1 day" : "1 week"} ago.`
                      : "Zero hits. Loosen a filter in the Screen panel."}
                  </div>
                ) : (
                  <div className="h-full overflow-auto">
                    <table
                      className="desk-table"
                      style={{
                        tableLayout: "fixed",
                        width: colWidth("symbol") + dataCols.reduce((s, c) => s + colWidth(c.key), 0),
                        minWidth: "100%",
                      }}
                    >
                      <colgroup>
                        <col style={{ width: colWidth("symbol") }} />
                        {dataCols.map((c) => (
                          <col key={c.key} style={{ width: colWidth(c.key) }} />
                        ))}
                      </colgroup>
                      <thead>
                        <tr>
                          <th data-pin="true" className="whitespace-nowrap">
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                aria-label="Select all on page"
                                checked={pageRows.length > 0 && pageRows.every((r) => selected.has(r.symbol))}
                                onChange={(e) =>
                                  setSelected((s) => {
                                    const n = new Set(s);
                                    pageRows.forEach((r) => (e.target.checked ? n.add(r.symbol) : n.delete(r.symbol)));
                                    return n;
                                  })
                                }
                              />
                              <button
                                type="button"
                                onClick={() => clickSort("symbol")}
                                className="inline-flex items-center gap-1 hover:text-primary"
                              >
                                Symbol
                                <span className="font-data text-xs text-muted">
                                  {sort.key === "symbol" ? (sort.dir === "desc" ? "↓" : "↑") : ""}
                                </span>
                              </button>
                              {sortChanged && (
                                <button
                                  type="button"
                                  onClick={() => setSort({ key: "rs", dir: "desc" })}
                                  title="Reset sort (RS, high → low)"
                                  aria-label="Reset sort"
                                  className="ml-0.5 rounded p-0.5 text-muted transition-colors hover:text-primary"
                                >
                                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                                    <path d="M13.6 8a5.6 5.6 0 1 1-1.7-4" />
                                    <path d="M12.5 1.5v3h-3" />
                                  </svg>
                                </button>
                              )}
                            </span>
                            <span
                              className="col-resize"
                              draggable={false}
                              role="separator"
                              aria-orientation="vertical"
                              aria-label="Resize Symbol column"
                              title="Drag to resize · double-click to reset"
                              onPointerDown={(e) => startResize("symbol", e)}
                              onDoubleClick={() => resetWidth("symbol")}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </th>
                          {dataCols.map((c) => (
                            <Th
                              key={c.key}
                              k={c.sortKey}
                              sort={sort}
                              onSort={clickSort}
                              num={c.num}
                              colKey={c.key}
                              hint={columnHint(c.key)}
                              over={overCol === c.key && dragCol !== c.key}
                              onDragStart={() => setDragCol(c.key)}
                              onDragEnter={() => setOverCol(c.key)}
                              onDrop={() => {
                                if (dragCol) reorderCol(dragCol, c.key);
                                setDragCol(null);
                                setOverCol(null);
                              }}
                              onDragEnd={() => {
                                setDragCol(null);
                                setOverCol(null);
                              }}
                              onResizeStart={(e) => startResize(c.key, e)}
                              onResizeReset={() => resetWidth(c.key)}
                            >
                              {c.label}
                            </Th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {pageRows.map((r, i) => (
                          <tr key={r.symbol} className={selected.has(r.symbol) ? "selected" : undefined}>
                            <td data-pin="true">
                              <span className="flex items-center gap-2">
                                <span className="w-6 shrink-0 text-right font-data text-xs text-muted">
                                  {pageClamped * pageSize + i + 1}
                                </span>
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${r.symbol}`}
                                  checked={selected.has(r.symbol)}
                                  onChange={() => toggleRow(r.symbol)}
                                />
                                <span className="min-w-0">
                                  <StockLink symbol={r.symbol} className="text-[13px] font-semibold text-primary hover:underline" />
                                  {r.name && (
                                    <span className="block truncate text-[12px] font-normal text-muted" title={r.name}>
                                      {r.name}
                                    </span>
                                  )}
                                </span>
                              </span>
                            </td>
                            {dataCols.map((c) => (
                              <td key={c.key} className={`${c.num ? "num " : ""}tabular-nums`}>
                                {c.cell(r)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ cursor: "default" }}>
                          <td data-pin="true" className="font-data text-xs font-semibold text-secondary">
                            {view.length.toLocaleString("en-IN")} hits
                          </td>
                          {dataCols.map((c) => (
                            <td
                              key={c.key}
                              className={`${c.num ? "num " : ""}font-data text-xs font-semibold text-secondary`}
                            >
                              {aggregate(c, view)}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
              )}
              </div>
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
                  <span className="font-data text-xs text-muted">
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
                  <span className="text-xs text-muted">Rows</span>
                  <div className="flex overflow-hidden rounded-md border border-border">
                    {[25, 50, 100, 200].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setPageSize(n);
                          setPage(0);
                        }}
                        className={`px-2 py-1 font-data text-xs font-semibold ${
                          pageSize === n ? "is-selected-slab" : "text-secondary"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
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
  colKey,
  over,
  onDragStart,
  onDragEnter,
  onDrop,
  onDragEnd,
  onResizeStart,
  onResizeReset,
  hint,
  children,
}: {
  hint?: string;
  k: string;
  sort: { key: string; dir: "asc" | "desc" };
  onSort: (k: string) => void;
  num?: boolean;
  pin?: boolean;
  colKey?: string;
  over?: boolean;
  onDragStart?: () => void;
  onDragEnter?: () => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
  onResizeStart?: (e: ReactPointerEvent) => void;
  onResizeReset?: () => void;
  children: ReactNode;
}) {
  const on = sort.key === k;
  const drag = !!colKey;
  return (
    <th
      className={`${num ? "num" : ""} ${over ? "col-dropzone" : ""}`.trim() || undefined}
      data-pin={pin ? "true" : undefined}
      draggable={drag || undefined}
      onDragStart={drag ? onDragStart : undefined}
      onDragOver={drag ? (e) => e.preventDefault() : undefined}
      onDragEnter={drag ? onDragEnter : undefined}
      onDrop={drag ? (e) => { e.preventDefault(); onDrop?.(); } : undefined}
      onDragEnd={drag ? onDragEnd : undefined}
      title={hint}
    >
      <button type="button" onClick={() => onSort(k)} className="group inline-flex items-center gap-1 hover:text-primary">
        {children}
        <span className="font-data text-xs text-muted">
          {on ? (
            sort.dir === "desc" ? "↓" : "↑"
          ) : (
            <span className="opacity-0 group-hover:opacity-60">↕</span>
          )}
        </span>
      </button>
      {onResizeStart && (
        <span
          className="col-resize"
          draggable={false}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize column"
          title="Drag to resize · double-click to reset"
          onPointerDown={onResizeStart}
          onDoubleClick={onResizeReset}
          onClick={(e) => e.stopPropagation()}
        />
      )}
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
