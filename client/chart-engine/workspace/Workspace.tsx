"use client";

/** The TradingView-style workspace. Everything it knows arrives through the plugs
 * (DataFeed, ContextFeed, Storage) and the theme.
 *
 * Layout: top toolbar · left drawing rail · chart grid (1–8) with a bottom bar ·
 * right icon strip opening watchlist+details, alerts, object tree, notes, host tabs. */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { getScriptEvents, setScriptEvents } from "../script/events";
import type {
  ContextFeed,
  DataFeed,
  EventCategory,
  NotesFeed,
  Storage,
  SymbolNote,
} from "../connectors";
import type { InsightFeed, LayerInfo } from "../insight/types";
import { InsightPanel } from "./InsightPanel";
import type { ChartEngine, EngineState } from "../engine";
import type { ChartType, EngineTheme, Quote } from "../types";
import { formatInterval } from "../util/interval";
import { AlertsPanel } from "./AlertsPanel";
import { BottomBar } from "./BottomBar";
import { ChartPane } from "./ChartPane";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { DetailsPanel, type PanelPrefs } from "./DetailsPanel";
import { DrawingRail } from "./DrawingRail";
import { Icon, type IconName } from "./Icon";
import { IndicatorPicker, IndicatorSettings } from "./IndicatorDialogs";
import { Menu } from "./Menu";
import {
  alertHit,
  alertText,
  lineValue,
  EVENT_LABELS,
  GRID_SIZES,
  isSection,
  KEYS,
  newId,
  upgradeLayout,
  type ChartConfig,
  type ChartTemplate,
  type GridSize,
  type LayoutState,
  type AlertLogEntry,
  type PriceAlert,
  type SavedLayout,
  type ScriptAlert,
  type Watchlist,
} from "./model";
import { NotesPanel } from "./NotesPanel";
import { ObjectTree } from "./ObjectTree";
import { QuickInterval, QuickSymbol } from "./QuickDialogs";
import {
  registerScript,
  scriptIndicatorId,
  unregisterScript,
  type SavedScript,
} from "../script/register";
import { ScriptPanel } from "./ScriptPanel";
import type { MarketScriptFeed } from "../script/market";
import { runScript } from "../script/run";
import { SettingsDialog } from "./SettingsDialog";
import { SymbolSearch } from "./SymbolSearch";
import { themeVars } from "./themeVars";
import { CommandPalette, type Command } from "./CommandPalette";
import { PaneBoundary } from "./PaneBoundary";
import { WatchlistPanel } from "./WatchlistPanel";
import { AddSymbolsDialog, type AddSource } from "./AddSymbolsDialog";
import { StockDrawer, type DrawerTab } from "./StockDrawer";
import { ListSources, type ListSourceGroup } from "./ListSources";
import s from "./workspace.module.css";

export interface WorkspaceProps {
  dataFeed: DataFeed;
  contextFeed?: ContextFeed;
  /** Notes next to watchlist symbols (e.g. today's news). Optional. */
  notesFeed?: NotesFeed;
  /** Host data drawn as chart layers (techno-funda, connect the dots). Optional. */
  insightFeed?: InsightFeed;
  /** Host runs scripts over the whole market (portfolio backtest). Optional. */
  marketFeed?: MarketScriptFeed;
  storage: Storage;
  theme: EngineTheme;
  initialSymbol?: string;
  /** A list handed over by the host, e.g. the results of a scan. */
  handoffList?: { name: string; symbols: string[] } | null;
  /** How often to refresh list quotes when no live feed is connected. */
  quoteRefreshMs?: number;
  /** Host buttons at the right end of the toolbar. */
  toolbarEnd?: ReactNode;
  /** Host controls at the bottom of the Alerts tab (e.g. enable push notifications). */
  alertsFooter?: ReactNode;
  /** A panel under the charts for the active symbol (e.g. an earnings stats table).
   * It can be collapsed; the choice is remembered. */
  bottomPanel?: { title: string; render(symbol: string): ReactNode };
  /** Extra ⌘K palette actions from the host (e.g. its pages). */
  commands?: Command[];
  /** The host pushes alert notifications itself; don't also show browser notifications. */
  serverPush?: boolean;
  /** Extra tabs in the right panel, supplied by the host. `content` may be a function
   * that receives workspace actions (open a symbol, show a list). */
  sideTabs?: {
    id: string;
    label: string;
    icon?: IconName;
    content: ReactNode | ((ctx: WorkspaceTabContext) => ReactNode);
  }[];
  /** Tabs in the stock drawer, about the active symbol (story, triggers, news…). Shown
   * before the built-in Numbers and Notes tabs. */
  stockTabs?: { id: string; label: string; content(ctx: WorkspaceTabContext): ReactNode }[];
  /** Quick sources in the "Add symbols" dialog (e.g. today's shortlist, an index). */
  addSources?: AddSource[];
  /** Tabs over the list column after Watchlists (hotlists, scans, indices, groups…).
   * Picking one shows its symbols in the list, ready to flip through. */
  listSources?: ListSourceGroup[];
  className?: string;
  style?: CSSProperties;
}

/** What a host side tab can do in the workspace. */
export interface WorkspaceTabContext {
  activeSymbol: string | null;
  openSymbol(symbol: string): void;
  /** Show symbols as a temporary list in the watchlist tab (like a scan handoff). */
  showList(name: string, symbols: string[]): void;
  /** Scroll the active chart to a time (unix seconds) and mark it: a fact links to its bar. */
  goTo(time: number): void;
}

const CHART_TYPES: { value: ChartType; label: string }[] = [
  { value: "candle", label: "Candles" },
  { value: "hollow", label: "Hollow candles" },
  { value: "heikin", label: "Heikin Ashi" },
  { value: "bar", label: "Bars" },
  { value: "line", label: "Line" },
  { value: "area", label: "Area" },
  { value: "renko", label: "Renko" },
  { value: "range", label: "Range bars" },
  { value: "linebreak", label: "Line break (3)" },
  { value: "baseline", label: "Baseline" },
  { value: "columns", label: "Columns" },
  { value: "stepline", label: "Step line" },
  { value: "footprint", label: "Footprint (live order flow)" },
];
const GRID_TEMPLATE: Record<GridSize, CSSProperties> = {
  1: { gridTemplateColumns: "1fr" },
  2: { gridTemplateColumns: "1fr 1fr" },
  3: { gridTemplateColumns: "1fr 1fr 1fr" },
  4: { gridTemplateColumns: "1fr 1fr", gridTemplateRows: "1fr 1fr" },
  6: { gridTemplateColumns: "1fr 1fr 1fr", gridTemplateRows: "1fr 1fr" },
  8: { gridTemplateColumns: "1fr 1fr 1fr 1fr", gridTemplateRows: "1fr 1fr" },
};
const GRID_ICON: Record<GridSize, string> = {
  1: "M4 4 H20 V20 H4 Z",
  2: "M4 4 H20 V20 H4 Z M12 4 V20",
  3: "M3 4 H21 V20 H3 Z M9 4 V20 M15 4 V20",
  4: "M4 4 H20 V20 H4 Z M12 4 V20 M4 12 H20",
  6: "M3 4 H21 V20 H3 Z M9 4 V20 M15 4 V20 M3 12 H21",
  8: "M2 4 H22 V20 H2 Z M7 4 V20 M12 4 V20 M17 4 V20 M2 12 H22",
};
const SPEEDS = [1, 3, 10];
const TEMP_LIST_ID = "__handoff";
const fmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

type SideTab = string;

export function Workspace(props: WorkspaceProps) {
  const { dataFeed, contextFeed, insightFeed, storage, theme } = props;
  const [layerInfos, setLayerInfos] = useState<LayerInfo[]>([]);
  useEffect(() => {
    if (!insightFeed) return setLayerInfos([]);
    let live = true;
    void insightFeed
      .listLayers()
      .then((l) => live && setLayerInfos(l))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [insightFeed]);
  const [layout, setLayout] = useState<LayoutState | null>(null);
  const [lists, setLists] = useState<Watchlist[]>([]);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [scriptAlerts, setScriptAlerts] = useState<ScriptAlert[]>([]);
  const [alertLog, setAlertLog] = useState<AlertLogEntry[]>([]);
  const [flags, setFlags] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<SavedLayout[]>([]);
  const [currentSaved, setCurrentSaved] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<Map<string, Quote>>(new Map());
  const [states, setStates] = useState<(EngineState | null)[]>(() =>
    Array(8).fill(null),
  );
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState<{ chart: number; uid: string } | null>(
    null,
  );
  const [settings, setSettings] = useState(false);
  const [ctx, setCtx] = useState<{
    x: number;
    y: number;
    price: number | null;
    chart: number;
  } | null>(null);
  const [quick, setQuick] = useState<{
    kind: "symbol" | "interval";
    initial: string;
  } | null>(null);
  const [palette, setPalette] = useState(false);
  // Simple mode keeps only the everyday buttons; the rest live in ⌘K.
  const [simple, setSimple] = useState(true);
  useEffect(() => setSimple(localStorage.getItem("ce-pro") !== "1"), []);
  const toggleSimple = () =>
    setSimple((v) => {
      localStorage.setItem("ce-pro", v ? "1" : "0");
      return !v;
    });
  const [templates, setTemplates] = useState<ChartTemplate[]>([]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [toast, setToast] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  // Left list column (watchlists, scans); remembered.
  const [listOpen, setListOpen] = useState(true);
  useEffect(() => setListOpen(localStorage.getItem("ce-list-open") !== "0"), []);
  const toggleList = () =>
    setListOpen((v) => {
      localStorage.setItem("ce-list-open", v ? "0" : "1");
      return !v;
    });
  const [adding, setAdding] = useState(false);
  const [srcTab, setSrcTab] = useState("watchlists");
  const [srcPicked, setSrcPicked] = useState<string | null>(null);
  const [layoutName, setLayoutName] = useState("");
  const [customInterval, setCustomInterval] = useState("");
  const [scripts, setScripts] = useState<SavedScript[]>([]);
  const [scriptOpen, setScriptOpen] = useState(false);
  const engines = useRef<(ChartEngine | null)[]>(Array(8).fill(null));
  const rootRef = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);

  const [shownList, setShownList] = useState<{
    name: string;
    symbols: string[];
  } | null>(null);
  const tempSource = shownList ?? props.handoffList ?? null;
  const tempList: Watchlist | null = useMemo(
    () =>
      tempSource?.symbols.length
        ? {
            id: TEMP_LIST_ID,
            name: tempSource.name,
            symbols: tempSource.symbols,
          }
        : null,
    [tempSource],
  );

  // ---- load saved state once ---------------------------------------------
  useEffect(() => {
    let live = true;
    void Promise.all([
      storage.load<LayoutState>(KEYS.layout).catch(() => null),
      storage.load<Watchlist[]>(KEYS.watchlists).catch(() => null),
      storage.load<PriceAlert[]>(KEYS.alerts).catch(() => null),
      storage.load<Record<string, string>>(KEYS.flags).catch(() => null),
      storage.load<SavedLayout[]>(KEYS.layouts).catch(() => null),
      storage.load<SavedScript[]>(KEYS.scripts).catch(() => null),
      storage.load<ScriptAlert[]>(KEYS.scriptAlerts).catch(() => null),
      storage.load<AlertLogEntry[]>(KEYS.alertsLog).catch(() => null),
    ]).then(
      ([
        savedLayout,
        savedLists,
        savedAlerts,
        savedFlags,
        savedLayouts,
        savedScripts,
        savedScriptAlerts,
        savedLog,
      ]) => {
        if (!live) return;
        setScriptAlerts(savedScriptAlerts ?? []);
        setAlertLog(savedLog ?? []);
        // Scripts first: charts restore their script indicators by id.
        for (const sc of savedScripts ?? []) registerScript(sc);
        setScripts(savedScripts ?? []);
        const first =
          props.initialSymbol ??
          tempList?.symbols[0] ??
          savedLayout?.charts?.[savedLayout.active ?? 0]?.symbol ??
          "RELIANCE";
        const base = upgradeLayout(savedLayout, first);
        const charts = base.charts.map((c) => ({ ...c }));
        if (props.initialSymbol || tempList)
          charts[base.active] = { ...charts[base.active], symbol: first };
        const watchlists = savedLists?.length
          ? savedLists
          : [{ id: newId("w"), name: "My watchlist", symbols: [first] }];
        setLists(watchlists);
        setAlerts(savedAlerts ?? []);
        setFlags(savedFlags ?? {});
        setSaved(savedLayouts ?? []);
        setLayout({
          ...base,
          charts,
          listId: tempList
            ? TEMP_LIST_ID
            : base.listId && watchlists.some((w) => w.id === base.listId)
              ? base.listId
              : watchlists[0].id,
        });
        if (!savedLists?.length) void storage.save(KEYS.watchlists, watchlists);
      },
    );
    return () => {
      live = false;
    };
    // Load once per storage; later prop changes don't reset the user's workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage]);

  useEffect(() => {
    if (!layout) return;
    const t = setTimeout(
      () =>
        void storage.save(KEYS.layout, {
          ...layout,
          listId: layout.listId === TEMP_LIST_ID ? null : layout.listId,
        }),
      500,
    );
    return () => clearTimeout(t);
  }, [layout, storage]);

  const saveLists = useCallback(
    (next: Watchlist[]) => {
      setLists(next);
      void storage.save(KEYS.watchlists, next);
    },
    [storage],
  );
  const saveAlerts = useCallback(
    (next: PriceAlert[]) => {
      setAlerts(next);
      void storage.save(KEYS.alerts, next);
      if (
        next.some((a) => a.active) &&
        typeof Notification !== "undefined" &&
        Notification.permission === "default"
      )
        void Notification.requestPermission();
    },
    [storage],
  );
  const saveScriptAlerts = useCallback(
    (next: ScriptAlert[]) => {
      setScriptAlerts(next);
      void storage.save(KEYS.scriptAlerts, next);
    },
    [storage],
  );
  const addLog = useCallback(
    (entries: AlertLogEntry[]) => {
      if (!entries.length) return;
      setAlertLog((old) => {
        const next = [...entries, ...old].slice(0, 300);
        void storage.save(KEYS.alertsLog, next);
        return next;
      });
    },
    [storage],
  );
  const reloadLog = useCallback(() => {
    void storage
      .load<AlertLogEntry[]>(KEYS.alertsLog)
      .then((l) => l && setAlertLog(l))
      .catch(() => undefined);
    void storage
      .load<ScriptAlert[]>(KEYS.scriptAlerts)
      .then((l) => l && setScriptAlerts(l))
      .catch(() => undefined);
  }, [storage]);
  const saveFlags = useCallback(
    (next: Record<string, string>) => {
      setFlags(next);
      void storage.save(KEYS.flags, next);
    },
    [storage],
  );
  const saveScripts = useCallback(
    (next: SavedScript[]) => {
      setScripts(next);
      void storage.save(KEYS.scripts, next);
    },
    [storage],
  );
  const saveSaved = useCallback(
    (next: SavedLayout[]) => {
      setSaved(next);
      void storage.save(KEYS.layouts, next);
    },
    [storage],
  );

  const active = layout?.active ?? 0;
  const activeChart = layout?.charts[active];
  const activeState = states[active];
  const activeSymbol = activeChart?.symbol ?? null;
  const currentList =
    layout?.listId === TEMP_LIST_ID
      ? tempList
      : (lists.find((l) => l.id === layout?.listId) ?? lists[0] ?? null);
  const listRef = useRef<string[]>([]);
  listRef.current = (currentList?.symbols ?? []).filter((x) => !isSection(x));
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;

  // ---- layout helpers ------------------------------------------------------
  const patchLayout = useCallback(
    (patch: Partial<LayoutState>) =>
      setLayout((l) => (l ? { ...l, ...patch } : l)),
    [],
  );
  const updateChart = useCallback((i: number, patch: Partial<ChartConfig>) => {
    setLayout((l) => {
      if (!l) return l;
      // "Same timeframe in every chart": an interval change goes to all charts on screen.
      const all = patch.interval != null && l.linkInterval;
      return {
        ...l,
        charts: l.charts.map((c, n) =>
          n === i
            ? { ...c, ...patch }
            : all && n < l.cols
              ? { ...c, interval: patch.interval! }
              : c,
        ),
      };
    });
  }, []);
  const toggleLayer = useCallback((i: number, id: string, on: boolean) => {
    setLayout((l) => {
      if (!l) return l;
      const cur = l.charts[i].layers ?? [];
      const layers = on
        ? cur.includes(id)
          ? cur
          : [...cur, id]
        : cur.filter((x) => x !== id);
      return {
        ...l,
        charts: l.charts.map((c, n) => (n === i ? { ...c, layers } : c)),
      };
    });
  }, []);
  const openSymbol = useCallback((symbol: string) => {
    setLayout((l) =>
      l
        ? {
            ...l,
            charts: l.charts.map((c, n) =>
              n === l.active || (l.linkSymbol && n < l.cols)
                ? { ...c, symbol }
                : c,
            ),
          }
        : l,
    );
  }, []);
  const openSymbolRef = useRef(openSymbol);
  openSymbolRef.current = openSymbol;

  const onEngineState = useCallback((i: number, st: EngineState) => {
    setStates((prev) => {
      if (prev[i] === st) return prev;
      const next = [...prev];
      next[i] = st;
      return next;
    });
    const engine = engines.current[i];
    if (!engine) return;
    const indicators = engine.getIndicators();
    const compare = st.compare.map((c) => c.symbol);
    setLayout((l) => {
      if (!l) return l;
      const c = l.charts[i];
      if (c.indicators === indicators && c.compare.join() === compare.join())
        return l;
      return {
        ...l,
        charts: l.charts.map((x, n) =>
          n === i ? { ...x, indicators, compare } : x,
        ),
      };
    });
  }, []);

  const onCrosshair = useCallback((from: number, time: number | null) => {
    const l = layoutRef.current;
    if (syncing.current || !l?.linkCrosshair || l.cols === 1) return;
    syncing.current = true;
    try {
      engines.current.forEach(
        (e, i) => i !== from && i < l.cols && e?.setCrosshairTime(time),
      );
    } finally {
      syncing.current = false;
    }
  }, []);

  const badgesKey = layout?.badges.join(",");
  useEffect(() => {
    const badges = layoutRef.current?.badges;
    if (badges) engines.current.forEach((e) => e?.setEventCategories(badges));
  }, [badgesKey]);

  // ---- news events for scripts (optional: marketFeed.events) ------------------------
  const chartSymbols = (layout?.charts ?? [])
    .slice(0, layout?.cols ?? 1)
    .map((c) => c.symbol)
    .filter(Boolean)
    .join(",");
  useEffect(() => {
    const feed = props.marketFeed;
    if (!feed?.events || !chartSymbols) return;
    let live = true;
    for (const sym of chartSymbols.split(",")) {
      void feed
        .events(sym)
        .then((evs) => {
          if (!live) return;
          setScriptEvents(sym, evs);
          engines.current.forEach(
            (e) => e?.getState().symbol === sym && e.refreshIndicators(),
          );
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [props.marketFeed, chartSymbols]);

  const [bottomOpen, setBottomOpen] = useState(() => {
    try {
      return (
        typeof window === "undefined" ||
        window.localStorage.getItem("ce-bottom-open") !== "0"
      );
    } catch {
      return true;
    }
  });

  useEffect(() => {
    void storage
      .load<ChartTemplate[]>(KEYS.templates)
      .then((t) => setTemplates(t ?? []));
  }, [storage]);
  const saveTemplates = useCallback(
    (next: ChartTemplate[]) => {
      setTemplates(next);
      void storage.save(KEYS.templates, next);
    },
    [storage],
  );

  // ---- data panel choice (which rows, in what order) --------------------------------
  const [panelPrefs, setPanelPrefs] = useState<PanelPrefs>(null);
  useEffect(() => {
    void storage
      .load<PanelPrefs>(KEYS.dataPanel)
      .then((p) => setPanelPrefs(p ?? null));
  }, [storage]);

  // ---- watchlist notes (optional NotesFeed plug) ----------------------------------
  const [notes, setNotes] = useState<Record<string, SymbolNote>>({});
  const noteKey = (currentList?.symbols ?? [])
    .filter((x) => !isSection(x))
    .join(",");
  useEffect(() => {
    const feed = props.notesFeed;
    if (!feed || !noteKey) return setNotes({});
    let live = true;
    const load = () =>
      void feed
        .notes(noteKey.split(","))
        .then((n) => live && setNotes(n))
        .catch(() => undefined);
    load();
    const t = setInterval(load, feed.refreshMs ?? 120_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [props.notesFeed, noteKey]);

  // ---- quotes ----------------------------------------------------------------
  const quoteKey = useMemo(() => {
    const set = new Set<string>(
      (currentList?.symbols ?? []).filter((x) => !isSection(x)),
    );
    layout?.charts.slice(0, layout.cols).forEach((c) => set.add(c.symbol));
    alerts.filter((a) => a.active).forEach((a) => set.add(a.symbol));
    return [...set].sort().join(",");
  }, [currentList, layout, alerts]);

  const applyQuotes = useCallback((list: Quote[]) => {
    if (!list.length) return;
    setQuotes((prev) => {
      const next = new Map(prev);
      for (const q of list) next.set(q.symbol, q);
      return next;
    });
  }, []);

  useEffect(() => {
    const quoteSymbols = quoteKey ? quoteKey.split(",") : [];
    if (!dataFeed.getQuotes || !quoteSymbols.length) return;
    let live = true;
    const load = async () => {
      for (let i = 0; i < quoteSymbols.length; i += 200) {
        const got = await dataFeed.getQuotes!(
          quoteSymbols.slice(i, i + 200),
        ).catch(() => []);
        if (live) applyQuotes(got);
      }
    };
    void load();
    const timer = setInterval(() => {
      void load();
      // Alerts may have fired on the server (page closed, other device): take its copy.
      void storage.load<PriceAlert[]>(KEYS.alerts).then((fresh) => {
        if (
          live &&
          fresh &&
          JSON.stringify(fresh) !== JSON.stringify(alertsRef.current)
        )
          setAlerts(fresh);
      });
    }, props.quoteRefreshMs ?? 60_000);
    const unsub = dataFeed.subscribeQuotes?.(quoteSymbols, (q) =>
      applyQuotes([q]),
    );
    return () => {
      live = false;
      clearInterval(timer);
      unsub?.();
    };
  }, [dataFeed, quoteKey, applyQuotes, props.quoteRefreshMs, storage]);

  // ---- alerts ------------------------------------------------------------------
  useEffect(() => {
    const hits: PriceAlert[] = [];
    const next = alertsRef.current.map((a) => {
      const q = quotes.get(a.symbol);
      if (
        !a.active ||
        !q ||
        q.time * 1000 < a.createdAt - 86_400_000 ||
        !alertHit(a, q.last, q.changePct, q.time)
      )
        return a;
      const fired = {
        ...a,
        active: false,
        triggeredAt: Date.now(),
        triggeredPrice: q.last,
      };
      hits.push(fired);
      return fired;
    });
    if (!hits.length) return;
    saveAlerts(next);
    if (!props.serverPush)
      addLog(
        hits.map((h) => ({
          time: Date.now(),
          symbol: h.symbol,
          text: `${alertText(h)} (now ${h.triggeredPrice})`,
          source: "price",
          note: h.note,
        })),
      );
    setToast(
      hits.map((h) => alertText(h) + (h.note ? ` — ${h.note}` : "")).join("\n"),
    );
    if (
      !props.serverPush &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      for (const h of hits)
        new Notification("Price alert", {
          body: `${alertText(h)} (now ${h.triggeredPrice})`,
        });
    }
  }, [quotes, saveAlerts, props.serverPush, addLog]);

  // Script alerts on open daily charts: alert() true on the latest bar (and not the bar
  // before) fires once per bar. The host's server checks the same scripts after the close.
  const scriptFired = useRef(new Map<string, number>());
  const scriptChecked = useRef(0);
  useEffect(() => {
    if (
      !scriptAlerts.some((a) => a.active) ||
      Date.now() - scriptChecked.current < 15_000
    )
      return;
    scriptChecked.current = Date.now();
    const out: AlertLogEntry[] = [];
    engines.current.forEach((e) => {
      const st = e?.getState();
      if (!e || !st || st.interval !== "1D" || !st.symbol) return;
      const sym = st.symbol;
      const bars = e.getBars();
      if (bars.length < 3) return;
      const last = bars[bars.length - 1];
      for (const a of scriptAlerts) {
        if (!a.active || !a.symbols?.includes(sym)) continue;
        const key = `${a.id}:${sym}`;
        if (scriptFired.current.get(key) === last.time) continue;
        try {
          const r = runScript(
            a.code,
            bars,
            {},
            { events: getScriptEvents(sym) },
          );
          const n = bars.length - 1;
          for (const al of r.alerts) {
            const now = al.when[n] && !Number.isNaN(al.when[n]);
            const before = al.when[n - 1] && !Number.isNaN(al.when[n - 1]);
            if (now && !before) {
              scriptFired.current.set(key, last.time);
              out.push({
                time: Date.now(),
                symbol: sym,
                text: `${sym}: ${al.message} (now ${last.close})`,
                source: "script",
                name: a.name,
              });
            }
          }
        } catch {
          /* a broken script never stops the chart; the server records its error */
        }
      }
    });
    if (!out.length) return;
    addLog(out);
    setToast(out.map((o) => o.text).join("\n"));
    if (
      !props.serverPush &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    )
      for (const o of out) new Notification("Script alert", { body: o.text });
  }, [quotes, scriptAlerts, addLog, props.serverPush]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  // ---- replay playback -----------------------------------------------------
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      if (!engines.current[active]?.stepReplay(1)) setPlaying(false);
    }, 1000 / speed);
    return () => clearInterval(t);
  }, [playing, speed, active]);

  useEffect(() => {
    if (!activeState?.replay.active) setPlaying(false);
  }, [activeState?.replay.active]);

  // ---- keyboard (TradingView habits) -----------------------------------------
  const blocking = picker || settings || quick != null || editing != null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        blocking ||
        (t &&
          (t.tagName === "INPUT" ||
            t.tagName === "TEXTAREA" ||
            t.tagName === "SELECT" ||
            t.isContentEditable))
      )
        return;
      const engine = engines.current[layoutRef.current?.active ?? 0];
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.code === "KeyZ") {
        e.preventDefault();
        if (e.shiftKey) engine?.redo();
        else engine?.undo();
        return;
      }
      if (mod && e.code === "KeyY") {
        e.preventDefault();
        engine?.redo();
        return;
      }
      if (mod && e.code === "KeyK") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (!mod && !e.altKey && e.key === "/") {
        e.preventDefault();
        setPicker(true);
        return;
      }
      // Flip-through: ↓ / ↑ step the active chart through the watchlist or scan list;
      // PageDown / PageUp fill every chart on screen with the next / previous stocks.
      if (
        !mod &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === "ArrowDown" ||
          e.key === "ArrowUp" ||
          e.key === "PageDown" ||
          e.key === "PageUp")
      ) {
        // The watchlist panel already stepped (on-screen order) when it is showing.
        if (e.defaultPrevented) return;
        const list = listRef.current;
        const l = layoutRef.current;
        if (!list.length || !l) return;
        e.preventDefault();
        const cur = l.charts[l.active]?.symbol;
        const at = Math.max(0, list.indexOf(cur));
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          const next =
            list[
              (at + (e.key === "ArrowDown" ? 1 : -1) + list.length) %
                list.length
            ];
          openSymbolRef.current?.(next);
        } else {
          const first = l.charts[0]?.symbol;
          const start0 = Math.max(0, list.indexOf(first));
          const step = l.cols * (e.key === "PageDown" ? 1 : -1);
          const start =
            (((start0 + step) % list.length) + list.length) % list.length;
          setLayout((x) =>
            x
              ? {
                  ...x,
                  charts: x.charts.map((c, n) =>
                    n < x.cols
                      ? { ...c, symbol: list[(start + n) % list.length] }
                      : c,
                  ),
                }
              : x,
          );
        }
        return;
      }
      if (e.altKey && !mod) {
        const tool = {
          KeyT: "trendline",
          KeyF: "fib",
          KeyV: "vline",
          KeyJ: "hray",
          KeyC: "crossline",
        }[e.code];
        if (e.code === "KeyH") {
          const price = engine?.pointerPrice();
          if (price != null) engine?.addHorizontalLine(price);
        } else if (e.code === "KeyR") {
          engine?.fit();
          engine?.autoScale();
        } else if (tool) engine?.setTool(tool);
        else return;
        e.preventDefault();
        return;
      }
      if (mod || e.altKey) return;
      if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        setQuick({ kind: "symbol", initial: e.key.toUpperCase() });
      } else if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setQuick({ kind: "interval", initial: e.key });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [blocking]);

  // ---- watchlist actions -------------------------------------------------------
  const addSymbols = useCallback(
    async (listId: string, symbols: string[]) => {
      const list = lists.find((l) => l.id === listId);
      if (!list) return { added: [], unknown: [] };
      const fresh = symbols.filter((x) => !list.symbols.includes(x));
      let known = fresh;
      let unknown: string[] = [];
      if (fresh.length && dataFeed.getQuotes) {
        const got: Quote[] = [];
        for (let i = 0; i < fresh.length; i += 200)
          got.push(
            ...(await dataFeed
              .getQuotes(fresh.slice(i, i + 200))
              .catch(() => [])),
          );
        const ok = new Set(got.map((q) => q.symbol));
        known = fresh.filter((x) => ok.has(x));
        unknown = fresh.filter((x) => !ok.has(x));
        applyQuotes(got);
      }
      saveLists(
        lists.map((l) =>
          l.id === listId ? { ...l, symbols: [...l.symbols, ...known] } : l,
        ),
      );
      return { added: known, unknown };
    },
    [lists, dataFeed, applyQuotes, saveLists],
  );

  // ---- chart right-click menu ----------------------------------------------
  const LINE_TOOLS = new Set(["trendline", "ray", "extended", "hline", "hray"]);
  const chartMenu = (c: {
    price: number | null;
    chart: number;
  }): MenuItem[] => {
    const engine = engines.current[c.chart];
    const sym = layout?.charts[c.chart].symbol ?? "";
    const last =
      states[c.chart]?.focusBar?.close ?? quotes.get(sym)?.last ?? null;
    const price = c.price != null ? Math.round(c.price * 100) / 100 : null;
    const items: MenuItem[] = [];
    if (price != null) {
      const kind = last != null && price < last ? "below" : "above";
      items.push(
        {
          label: `Add alert on ${sym} at ${fmt.format(price)}`,
          hint: kind === "above" ? "crosses up" : "crosses down",
          onClick: () =>
            saveAlerts([
              {
                id: newId("a"),
                symbol: sym,
                kind,
                value: price,
                active: true,
                createdAt: Date.now(),
              },
              ...alerts,
            ]),
        },
        {
          label: `Horizontal line at ${fmt.format(price)}`,
          hint: "Alt+H",
          onClick: () => engine?.addHorizontalLine(price),
        },
        {
          label: `Copy price ${fmt.format(price)}`,
          onClick: () => void navigator.clipboard?.writeText(String(price)),
        },
        { kind: "separator" },
      );
    }
    // A selected straight line (trendline, ray, horizontal line): alert when price crosses it.
    const d = engine?.getState().selectedDrawing;
    if (d && d.points.length >= 1 && LINE_TOOLS.has(d.tool) && last != null) {
      const p1 = d.points[0];
      const p2 = d.points[1] ?? d.points[0];
      const line = { t1: p1.time, p1: p1.price, t2: p2.time, p2: p2.price };
      const now = lineValue(line, Date.now() / 1000);
      const side: "above" | "below" = last < now ? "above" : "below";
      items.push(
        {
          label: `Alert when ${sym} crosses this line (${side})`,
          hint: `≈ ${fmt.format(Math.round(now * 100) / 100)} now`,
          onClick: () =>
            saveAlerts([
              {
                id: newId("a"),
                symbol: sym,
                kind: "lineCross",
                value: Math.round(now * 100) / 100,
                line,
                side,
                active: true,
                createdAt: Date.now(),
              },
              ...alerts,
            ]),
        },
        { kind: "separator" },
      );
    }
    items.push(
      {
        label: "Reset chart view",
        hint: "Alt+R",
        onClick: () => (engine?.fit(), engine?.autoScale()),
      },
      { label: "Undo", hint: "⌘Z", onClick: () => engine?.undo() },
      { kind: "separator" },
      {
        label: "Remove all drawings",
        danger: true,
        onClick: () => engine?.clearDrawings(),
      },
      {
        label: "Remove all indicators",
        danger: true,
        onClick: () => engine?.setIndicators([]),
      },
      { kind: "separator" },
      { label: "Chart settings…", onClick: () => setSettings(true) },
    );
    return items;
  };

  if (!layout)
    return (
      <div className={s.root} style={{ ...themeVars(theme), ...props.style }} />
    );

  const engine = engines.current[active];
  const intervals = engine?.availableIntervals() ?? ["1D", "1W", "1M"];
  const favIntervals = layout.favoriteIntervals.filter(
    (i) => engine?.supportsInterval(i) ?? intervals.includes(i),
  );
  const editingInst = editing
    ? engines.current[editing.chart]
        ?.getIndicators()
        .find((x) => x.uid === editing.uid)
    : undefined;
  const activeAlerts = alerts.filter((a) => a.active).length;
  const tabs: { id: SideTab; label: string; icon: IconName; badge?: number }[] =
    [
      { id: "list", label: "This stock", icon: "info" },
      {
        id: "alerts",
        label: "Alerts",
        icon: "bell",
        badge: activeAlerts || undefined,
      },
      { id: "objects", label: "Object tree", icon: "layers" },
      ...(insightFeed
        ? [
            {
              id: "insight",
              label: "Insights: techno-funda and connect the dots",
              icon: "spark" as IconName,
              badge: activeChart?.layers?.length || undefined,
            },
          ]
        : []),
      ...(props.sideTabs ?? []).map((t) => ({
        id: t.id,
        label: t.label,
        icon: t.icon ?? ("flash" as IconName),
      })),
    ];
  const sideTab = tabs.some((t) => t.id === layout.sideTab)
    ? layout.sideTab
    : "list";

  // What host tabs (drawer and side) can do here.
  const tabCtx: WorkspaceTabContext = {
    activeSymbol,
    openSymbol,
    showList: (name, symbols) => {
      setShownList({ name, symbols });
      patchLayout({ listId: TEMP_LIST_ID });
      setListOpen(true);
    },
    goTo: (t) => engine?.goToTime(t),
  };

  // ---- ⌘K palette actions -------------------------------------------------------
  const applyTemplate = (t: ChartTemplate) => {
    const e = engines.current[active];
    const fresh = t.indicators.map((x) => ({ ...x, uid: newId("i") }));
    e?.setIndicators(fresh);
    updateChart(active, {
      indicators: fresh,
      layers: t.layers,
      ...(t.chartType ? { chartType: t.chartType } : {}),
    });
    setToast(`Template applied: ${t.name}`);
  };
  const commands: Command[] = [
    {
      id: "sym",
      group: "Symbol",
      label: "Open symbol {q}",
      needsQuery: true,
      run: (q) => q && openSymbol(q.toUpperCase()),
    },
    {
      id: "ind",
      group: "Chart",
      label: "Add indicator…",
      hint: "/",
      run: () => setPicker(true),
    },
    {
      id: "script",
      group: "Chart",
      label: "Script editor and strategy tester",
      run: () => setScriptOpen(true),
    },
    {
      id: "cmp",
      group: "Chart",
      label: "Compare with {q}",
      needsQuery: true,
      run: (q) => q && void engine?.addCompare(q.toUpperCase()),
    },
    {
      id: "replay",
      group: "Chart",
      label: "Bar replay",
      run: () => engine?.armReplay(),
    },
    {
      id: "snap",
      group: "Chart",
      label: "Take a snapshot (PNG)",
      run: () => snapshot(),
    },
    {
      id: "undo",
      group: "Chart",
      label: "Undo",
      hint: "⌘Z",
      run: () => engine?.undo(),
    },
    {
      id: "redo",
      group: "Chart",
      label: "Redo",
      hint: "⇧⌘Z",
      run: () => engine?.redo(),
    },
    {
      id: "settings",
      group: "Chart",
      label: "Chart settings",
      run: () => setSettings(true),
    },
    {
      id: "mode",
      group: "Layout",
      label: simple ? "Pro toolbar (show every button)" : "Simple toolbar",
      run: toggleSimple,
    },
    ...(Object.keys(EVENT_LABELS) as EventCategory[]).map((c) => ({
      id: `badge:${c}`,
      group: "Badges",
      label: `${layout.badges.includes(c) ? "Hide" : "Show"} ${EVENT_LABELS[c]} badges`,
      run: () =>
        patchLayout({
          badges: layout.badges.includes(c)
            ? layout.badges.filter((x) => x !== c)
            : [...layout.badges, c],
        }),
    })),
    {
      id: "reset",
      group: "Chart",
      label: "Reset chart view",
      hint: "Alt+R",
      run: () => (engine?.fit(), engine?.autoScale()),
    },
    ...CHART_TYPES.map((c) => ({
      id: `type:${c.value}`,
      group: "Chart type",
      label: `Chart type: ${c.label}`,
      run: () => updateChart(active, { chartType: c.value }),
    })),
    ...intervals.map((iv) => ({
      id: `iv:${iv}`,
      group: "Timeframe",
      label: `Timeframe ${iv}`,
      run: () => updateChart(active, { interval: iv }),
    })),
    ...GRID_SIZES.map((n) => ({
      id: `grid:${n}`,
      group: "Layout",
      label: `${n} chart${n > 1 ? "s" : ""} on screen`,
      run: () =>
        patchLayout({ cols: n, active: Math.min(layout.active, n - 1) }),
    })),
    {
      id: "link:sym",
      group: "Layout",
      label: `${layout.linkSymbol ? "Unlink" : "Link"} symbol across charts`,
      run: () => patchLayout({ linkSymbol: !layout.linkSymbol }),
    },
    {
      id: "link:iv",
      group: "Layout",
      label: `${layout.linkInterval ? "Unlink" : "Link"} timeframe across charts`,
      run: () => patchLayout({ linkInterval: !layout.linkInterval }),
    },
    {
      id: "link:x",
      group: "Layout",
      label: `${layout.linkCrosshair ? "Unlink" : "Link"} crosshair across charts`,
      run: () => patchLayout({ linkCrosshair: !layout.linkCrosshair }),
    },
    {
      id: "grid:list",
      group: "Layout",
      label: "Show this list in a grid (PageDown for the next page)",
      run: () => {
        const list = listRef.current;
        if (!list.length) return;
        const cols: GridSize = layout.cols > 1 ? layout.cols : 8;
        setLayout((x) =>
          x
            ? {
                ...x,
                cols,
                active: 0,
                charts: x.charts.map((c, n) =>
                  n < cols ? { ...c, symbol: list[n % list.length] } : c,
                ),
              }
            : x,
        );
      },
    },
    ...tabs.map((t) => ({
      id: `tab:${t.id}`,
      group: "Panels",
      label: `Open ${t.label}`,
      run: () => (setPanelOpen(true), patchLayout({ sideTab: t.id })),
    })),
    ...templates.map((t) => ({
      id: `tpl:${t.id}`,
      group: "Templates",
      label: `Apply template: ${t.name}`,
      hint: `${t.indicators.length} indicators`,
      run: () => applyTemplate(t),
    })),
    {
      id: "tpl:save",
      group: "Templates",
      label: "Save this chart's indicators as template “{q}”",
      needsQuery: true,
      run: (q) => {
        if (!q || !activeChart) return;
        const t: ChartTemplate = {
          id: newId("t"),
          name: q,
          indicators: engine?.getIndicators() ?? activeChart.indicators,
          layers: activeChart.layers ?? [],
          chartType: activeChart.chartType,
        };
        saveTemplates([t, ...templates.filter((x) => x.name !== q)]);
        setToast(`Template saved: ${q}`);
      },
    },
    ...templates.map((t) => ({
      id: `tpldel:${t.id}`,
      group: "Templates",
      label: `Delete template: ${t.name}`,
      run: () => saveTemplates(templates.filter((x) => x.id !== t.id)),
    })),
    ...(props.commands ?? []),
  ];
  const linesFor = (symbol: string) =>
    alerts
      .filter(
        (a) =>
          a.active &&
          a.symbol === symbol &&
          (a.kind === "above" || a.kind === "below"),
      )
      .map((a) => ({
        id: a.id,
        price: a.value,
        color: theme.accent ?? "#2962ff",
        title: `Alert ${a.kind === "above" ? "↑" : "↓"}`,
      }));

  function snapshot() {
    const url = engine?.snapshot();
    if (!url || !activeChart) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeChart.symbol}-${activeChart.interval}-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  }

  return (
    <div
      ref={rootRef}
      data-own-cmdk=""
      className={`${s.root} ${props.className ?? ""}`}
      style={{ ...themeVars(theme), ...props.style }}
    >
      {/* ---- toolbar ---- */}
      <div className={s.toolbar}>
        <button
          type="button"
          className={`${s.btn} ${s.iconBtn} ${listOpen ? s.btnOn : ""}`}
          onClick={toggleList}
          title={listOpen ? "Hide the lists" : "Show the lists"}
          aria-pressed={listOpen}
        >
          <Icon name="list" />
        </button>
        <SymbolSearch
          dataFeed={dataFeed}
          value={activeSymbol ?? ""}
          onPick={openSymbol}
        />
        <span className={s.sep} />
        {favIntervals.map((iv) => (
          <button
            key={iv}
            type="button"
            className={`${s.btn} ${activeChart?.interval === iv ? s.btnOn : ""}`}
            onClick={() => updateChart(active, { interval: iv })}
          >
            {formatInterval(iv)}
          </button>
        ))}
        {activeChart && !favIntervals.includes(activeChart.interval) && (
          <button type="button" className={`${s.btn} ${s.btnOn}`}>
            {formatInterval(activeChart.interval)}
          </button>
        )}
        <Menu
          label={<Icon name="chevron" size={14} />}
          title="All intervals"
          className={`${s.btn} ${s.iconBtn}`}
        >
          {(close) => (
            <>
              <div className={s.menuTitle}>
                Intervals · ★ shows it on the toolbar
              </div>
              {intervals.map((iv) => (
                <div
                  key={iv}
                  className={`${s.menuItem} ${activeChart?.interval === iv ? s.menuItemActive : ""}`}
                >
                  <span
                    style={{ flex: 1, cursor: "pointer" }}
                    onClick={() => (
                      updateChart(active, { interval: iv }),
                      close()
                    )}
                  >
                    {formatInterval(iv)}
                  </span>
                  <button
                    type="button"
                    className={`${s.star} ${layout.favoriteIntervals.includes(iv) ? s.starOn : ""}`}
                    onClick={() =>
                      patchLayout({
                        favoriteIntervals: layout.favoriteIntervals.includes(iv)
                          ? layout.favoriteIntervals.filter((x) => x !== iv)
                          : [...layout.favoriteIntervals, iv],
                      })
                    }
                  >
                    ★
                  </button>
                </div>
              ))}
              <form
                style={{ display: "flex", gap: 4, padding: 4 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  setQuick({ kind: "interval", initial: customInterval });
                  setCustomInterval("");
                  close();
                }}
              >
                <input
                  className={s.input}
                  style={{ flex: 1, height: 26 }}
                  placeholder="Custom, e.g. 45 or 4h"
                  value={customInterval}
                  onChange={(e) => setCustomInterval(e.target.value)}
                />
              </form>
            </>
          )}
        </Menu>
        <span className={s.sep} />
        <Menu
          label={
            <>
              <Icon name="candles" />{" "}
              {CHART_TYPES.find((c) => c.value === activeChart?.chartType)
                ?.label ?? "Candles"}
            </>
          }
          title="Chart type"
        >
          {(close) =>
            CHART_TYPES.map((c) => (
              <button
                key={c.value}
                type="button"
                className={`${s.menuItem} ${activeChart?.chartType === c.value ? s.menuItemActive : ""}`}
                onClick={() => (
                  updateChart(active, { chartType: c.value }),
                  close()
                )}
              >
                {c.label}
              </button>
            ))
          }
        </Menu>
        <button
          type="button"
          className={s.btn}
          onClick={() => setPicker(true)}
          title="Indicators and scripts"
        >
          <Icon name="chart" /> Indicators
        </button>
        {!simple && (
          <>
            <button
              type="button"
              className={`${s.btn} ${scriptOpen ? s.btnOn : ""}`}
              onClick={() => setScriptOpen((o) => !o)}
              title="Script editor and strategy tester"
            >
              <Icon name="code" /> Script
            </button>
            <Menu
              label={
                <>
                  <Icon name="compare" /> Compare
                </>
              }
              title="Compare with another symbol"
            >
              {(close) => (
                <div style={{ padding: 4, display: "grid", gap: 6 }}>
                  <SymbolSearch
                    dataFeed={dataFeed}
                    value=""
                    placeholder="Add symbol"
                    width={200}
                    onPick={(sym) => (void engine?.addCompare(sym), close())}
                  />
                  {activeState?.compare.map((c) => (
                    <button
                      key={c.symbol}
                      type="button"
                      className={s.menuItem}
                      onClick={() => engine?.removeCompare(c.symbol)}
                    >
                      <span style={{ color: c.color }}>● {c.symbol}</span>
                      <span className={s.menuHint}>remove</span>
                    </button>
                  ))}
                </div>
              )}
            </Menu>
            <Menu
              label={
                <>
                  <Icon name="flash" /> Events
                </>
              }
              title="Why-it-moved badges on the chart"
            >
              {() => (
                <>
                  <div className={s.menuTitle}>Badges on the chart</div>
                  {(Object.keys(EVENT_LABELS) as EventCategory[]).map((c) => (
                    <label key={c} className={s.menuItem}>
                      <span>{EVENT_LABELS[c]}</span>
                      <input
                        type="checkbox"
                        checked={layout.badges.includes(c)}
                        onChange={(e) =>
                          patchLayout({
                            badges: e.target.checked
                              ? [...layout.badges, c]
                              : layout.badges.filter((x) => x !== c),
                          })
                        }
                      />
                    </label>
                  ))}
                  <div className={s.menuHint} style={{ padding: "4px 8px" }}>
                    Hover a bar to see every event on it.
                  </div>
                </>
              )}
            </Menu>
          </>
        )}
        {insightFeed && layerInfos.length > 0 && (
          <Menu
            label={
              <>
                <Icon name="spark" /> Insights
                {activeChart?.layers?.length ? (
                  <span className={s.countPill}>
                    {activeChart.layers.length}
                  </span>
                ) : null}
              </>
            }
            title="Insight layers: fundamentals and connected events on the chart"
          >
            {() => (
              <div style={{ width: 340 }}>
                {[...new Set(layerInfos.map((x) => x.group))].map((g) => (
                  <div key={g}>
                    <div className={s.menuTitle}>{g}</div>
                    {layerInfos
                      .filter((x) => x.group === g)
                      .map((x) => {
                        const on = activeChart?.layers?.includes(x.id) ?? false;
                        return (
                          <label
                            key={x.id}
                            className={s.menuItem}
                            style={{ alignItems: "flex-start" }}
                          >
                            <span style={{ display: "grid", gap: 1 }}>
                              <span style={{ fontWeight: 600 }}>{x.name}</span>
                              <span
                                className={s.menuHint}
                                style={{ whiteSpace: "normal" }}
                              >
                                {x.description}
                              </span>
                            </span>
                            <input
                              type="checkbox"
                              checked={on}
                              onChange={(e) =>
                                toggleLayer(active, x.id, e.target.checked)
                              }
                              style={{ marginTop: 3 }}
                            />
                          </label>
                        );
                      })}
                  </div>
                ))}
                <div className={s.menuHint} style={{ padding: "6px 8px" }}>
                  Daily, weekly and monthly charts. Every number sits on the day
                  it became public.
                </div>
              </div>
            )}
          </Menu>
        )}
        <span className={s.sep} />
        <Menu
          label={<Icon path={GRID_ICON[layout.cols]} />}
          title="Layout: charts on screen"
          className={`${s.btn} ${s.iconBtn}`}
        >
          {(close) => (
            <>
              <div className={s.menuTitle}>Charts on screen</div>
              <div style={{ display: "flex", gap: 2, padding: 4 }}>
                {GRID_SIZES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    title={`${n} chart${n > 1 ? "s" : ""}`}
                    className={`${s.btn} ${s.iconBtn} ${layout.cols === n ? s.btnOn : ""}`}
                    onClick={() => (
                      patchLayout({
                        cols: n,
                        active: Math.min(layout.active, n - 1),
                      }),
                      close()
                    )}
                  >
                    <Icon path={GRID_ICON[n]} />
                  </button>
                ))}
              </div>
              <label className={s.menuItem}>
                Same symbol in every chart
                <input
                  type="checkbox"
                  checked={layout.linkSymbol}
                  onChange={(e) =>
                    patchLayout({ linkSymbol: e.target.checked })
                  }
                />
              </label>
              <label className={s.menuItem}>
                Same timeframe in every chart
                <input
                  type="checkbox"
                  checked={!!layout.linkInterval}
                  onChange={(e) =>
                    patchLayout({ linkInterval: e.target.checked })
                  }
                />
              </label>
              <label className={s.menuItem}>
                Crosshair linked
                <input
                  type="checkbox"
                  checked={layout.linkCrosshair}
                  onChange={(e) =>
                    patchLayout({ linkCrosshair: e.target.checked })
                  }
                />
              </label>
            </>
          )}
        </Menu>
        {!simple && (
          <>
            <button
              type="button"
              title="Bar replay"
              className={`${s.btn} ${activeState?.replay.active || activeState?.replay.selecting ? s.btnOn : ""}`}
              onClick={() =>
                activeState?.replay.active || activeState?.replay.selecting
                  ? engine?.stopReplay()
                  : engine?.armReplay()
              }
            >
              <Icon name="replay" /> Replay
            </button>
            <span className={s.sep} />
            <button
              type="button"
              title="Undo (⌘Z)"
              className={`${s.btn} ${s.iconBtn}`}
              onClick={() => engine?.undo()}
            >
              <Icon name="undo" />
            </button>
            <button
              type="button"
              title="Redo (⇧⌘Z)"
              className={`${s.btn} ${s.iconBtn}`}
              onClick={() => engine?.redo()}
            >
              <Icon name="redo" />
            </button>
          </>
        )}
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className={s.btn}
          onClick={() => setPalette(true)}
          title="Every action, template and page (⌘K)"
        >
          <Icon name="search" /> ⌘K
        </button>
        <button
          type="button"
          className={s.btn}
          onClick={toggleSimple}
          title={
            simple
              ? "Show every button (Pro)"
              : "Keep only the everyday buttons; the rest are in ⌘K"
          }
        >
          {simple ? "Simple" : "Pro"}
        </button>
        {dataFeed.isLive?.() ? (
          <span className={s.up} style={{ fontSize: 12 }}>
            ● Live
          </span>
        ) : (
          <span className={s.muted} style={{ fontSize: 12 }}>
            End of day
          </span>
        )}
        <Menu
          label={
            <>
              <Icon name="save" />{" "}
              {saved.find((x) => x.id === currentSaved)?.name ?? "Layouts"}
            </>
          }
          title="Saved layouts"
          align="right"
        >
          {(close) => (
            <>
              {currentSaved && (
                <button
                  type="button"
                  className={s.menuItem}
                  onClick={() => {
                    saveSaved(
                      saved.map((x) =>
                        x.id === currentSaved
                          ? { ...x, layout, savedAt: Date.now() }
                          : x,
                      ),
                    );
                    close();
                  }}
                >
                  Save “{saved.find((x) => x.id === currentSaved)?.name}”
                </button>
              )}
              <form
                style={{ display: "flex", gap: 4, padding: 4 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = layoutName.trim();
                  if (!name) return;
                  const entry: SavedLayout = {
                    id: newId("l"),
                    name,
                    savedAt: Date.now(),
                    layout,
                  };
                  saveSaved([...saved, entry]);
                  setCurrentSaved(entry.id);
                  setLayoutName("");
                  close();
                }}
              >
                <input
                  className={s.input}
                  style={{ flex: 1, height: 26 }}
                  placeholder="Save layout as…"
                  value={layoutName}
                  onChange={(e) => setLayoutName(e.target.value)}
                />
              </form>
              {saved.length > 0 && <div className={s.menuTitle}>Saved</div>}
              {saved.map((x) => (
                <div
                  key={x.id}
                  className={`${s.menuItem} ${x.id === currentSaved ? s.menuItemActive : ""}`}
                >
                  <span
                    style={{ flex: 1, cursor: "pointer" }}
                    onClick={() => {
                      setLayout({
                        ...upgradeLayout(x.layout, activeSymbol ?? "RELIANCE"),
                        listId: layout.listId,
                      });
                      setCurrentSaved(x.id);
                      close();
                    }}
                  >
                    {x.name}
                    <span className={s.menuHint}>
                      {" "}
                      · {x.layout.cols} chart{x.layout.cols > 1 ? "s" : ""}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={s.star}
                    title="Delete"
                    onClick={() =>
                      saveSaved(saved.filter((y) => y.id !== x.id))
                    }
                  >
                    ✕
                  </button>
                </div>
              ))}
            </>
          )}
        </Menu>
        {!simple && (
          <button
            type="button"
            title="Take a snapshot (PNG)"
            className={`${s.btn} ${s.iconBtn}`}
            onClick={snapshot}
          >
            <Icon name="camera" />
          </button>
        )}
        <button
          type="button"
          title="Chart settings"
          className={`${s.btn} ${s.iconBtn}`}
          onClick={() => setSettings(true)}
        >
          <Icon name="gear" />
        </button>
        <button
          type="button"
          title="Full screen"
          className={`${s.btn} ${s.iconBtn}`}
          onClick={() =>
            document.fullscreenElement
              ? void document.exitFullscreen()
              : void rootRef.current?.requestFullscreen?.()
          }
        >
          <Icon name="fit" />
        </button>
        {props.toolbarEnd}
      </div>

      {/* ---- left: lists ---- */}
      <div className={s.listWrap}>
        {listOpen && (
          <div className={s.listCol}>
            {props.listSources && props.listSources.length > 0 && (
              <ListSources
                groups={props.listSources}
                tab={srcTab}
                picked={srcPicked}
                onTab={(id) => {
                  setSrcTab(id);
                  if (id === "watchlists" && layout.listId === TEMP_LIST_ID && lists[0]) patchLayout({ listId: lists[0].id });
                }}
                onPick={(name, symbols, itemId) => {
                  setSrcPicked(itemId);
                  setShownList({ name, symbols });
                  patchLayout({ listId: TEMP_LIST_ID });
                }}
              />
            )}
            <WatchlistPanel
                    lists={lists}
                    tempList={tempList}
                    currentId={layout.listId}
                    notes={notes}
                    quotes={quotes}
                    activeSymbol={activeSymbol}
                    flags={flags}
                    columns={layout.watchColumns}
                    onColumns={(watchColumns) => patchLayout({ watchColumns })}
                    onFlag={(syms, color) => {
                      const next = { ...flags };
                      for (const x of syms) {
                        if (color) next[x] = color;
                        else delete next[x];
                      }
                      saveFlags(next);
                    }}
                    onSelectList={(id) => patchLayout({ listId: id })}
                    onCreateList={(name, entries) => {
                      const w = { id: newId("w"), name, symbols: entries };
                      saveLists([...lists, w]);
                      patchLayout({ listId: w.id });
                    }}
                    onRenameList={(id, name) =>
                      saveLists(
                        lists.map((l) => (l.id === id ? { ...l, name } : l)),
                      )
                    }
                    onDeleteList={(id) => {
                      const rest = lists.filter((l) => l.id !== id);
                      saveLists(rest);
                      patchLayout({
                        listId: rest[0]?.id ?? (tempList ? TEMP_LIST_ID : null),
                      });
                    }}
                    onAddSymbols={addSymbols}
                    onRemoveSymbols={(id, syms) =>
                      saveLists(
                        lists.map((l) =>
                          l.id === id
                            ? {
                                ...l,
                                symbols: l.symbols.filter(
                                  (x) => !syms.includes(x),
                                ),
                              }
                            : l,
                        ),
                      )
                    }
                    onSetEntries={(id, entries) =>
                      saveLists(
                        lists.map((l) =>
                          l.id === id ? { ...l, symbols: entries } : l,
                        ),
                      )
                    }
                    onOpenSymbol={openSymbol}
                onRequestAdd={() => setAdding(true)}
              />
          </div>
        )}
      </div>

      {/* ---- drawing rail ---- */}
      <DrawingRail
        activeTool={activeState?.activeTool ?? null}
        onTool={(id) => engine?.setTool(id)}
        favorites={layout.favoriteTools}
        onToggleFavorite={(id) =>
          patchLayout({
            favoriteTools: layout.favoriteTools.includes(id)
              ? layout.favoriteTools.filter((x) => x !== id)
              : [...layout.favoriteTools, id],
          })
        }
        groupTool={layout.groupTool}
        onGroupTool={(group, tool) =>
          patchLayout({ groupTool: { ...layout.groupTool, [group]: tool } })
        }
        magnet={layout.magnet}
        onMagnet={(magnet) => patchLayout({ magnet })}
        allHidden={
          (activeState?.drawings.length ?? 0) > 0 &&
          activeState!.drawings.every((d) => d.hidden)
        }
        onHideAll={(hidden) => engine?.setAllDrawingsHidden(hidden)}
        onClearAll={() => engine?.clearDrawings()}
      />

      {/* ---- charts ---- */}
      <div className={s.center}>
        <div className={s.grid} style={GRID_TEMPLATE[layout.cols]}>
          {layout.charts.slice(0, layout.cols).map((cfg, i) => (
            <PaneBoundary key={`pb${i}`} label={cfg.symbol}>
              <ChartPane
                key={i}
                dataFeed={dataFeed}
                contextFeed={contextFeed}
                insightFeed={insightFeed}
                storage={storage}
                theme={theme}
                config={cfg}
                onRemoveLayer={(id) => toggleLayer(i, id, false)}
                onAlertMove={(id, price) => {
                  const last =
                    quotes.get(cfg.symbol)?.last ??
                    states[i]?.focusBar?.close ??
                    price;
                  saveAlerts(
                    alerts.map((a) =>
                      a.id === id
                        ? {
                            ...a,
                            value: price,
                            kind: price >= last ? "above" : "below",
                          }
                        : a,
                    ),
                  );
                  setToast(`Alert moved to ${fmt.format(price)}`);
                }}
                style={layout.style}
                showVolume={layout.showVolume}
                priceLines={linesFor(cfg.symbol)}
                active={i === active && layout.cols > 1}
                magnet={layout.magnet}
                onActivate={() =>
                  layout.active !== i && patchLayout({ active: i })
                }
                onEngine={(e) => {
                  engines.current[i] = e;
                  e?.setEventCategories(layoutRef.current?.badges ?? []);
                }}
                onState={(st) => onEngineState(i, st)}
                onCrosshair={(t) => onCrosshair(i, t)}
                onEditIndicator={(uid) => setEditing({ chart: i, uid })}
                onContextMenu={(x, y, price) => {
                  if (layout.active !== i) patchLayout({ active: i });
                  setCtx({ x, y, price, chart: i });
                }}
              />
            </PaneBoundary>
          ))}
        </div>
        {props.bottomPanel && activeSymbol && (
          <div
            style={{
              flexShrink: 0,
              borderTop: "1px solid var(--ce-border)",
              background: "var(--ce-panel)",
              maxHeight: bottomOpen ? 260 : 26,
              overflow: "auto",
            }}
          >
            <button
              type="button"
              onClick={() => {
                setBottomOpen((x) => !x);
                try {
                  window.localStorage.setItem(
                    "ce-bottom-open",
                    bottomOpen ? "0" : "1",
                  );
                } catch {
                  /* storage blocked: not remembered */
                }
              }}
              style={{
                display: "flex",
                width: "100%",
                gap: 6,
                alignItems: "center",
                height: 26,
                padding: "0 10px",
                border: 0,
                background: "transparent",
                color: "var(--ce-muted)",
                fontSize: 11.5,
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              {bottomOpen ? "▾" : "▸"} {props.bottomPanel.title} ·{" "}
              {activeSymbol}
            </button>
            {bottomOpen && props.bottomPanel.render(activeSymbol)}
          </div>
        )}
        {activeState?.replay.active && (
          <div className={s.replayBar}>
            <b>Replay</b>
            <span className={s.muted}>
              bar {activeState.replay.index} of {activeState.replay.total}
              {activeState.focusBar
                ? ` · ${new Date(activeState.focusBar.time * 1000).toISOString().slice(0, 10)}`
                : ""}
            </span>
            <span style={{ flex: 1 }} />
            <button
              type="button"
              className={`${s.btn} ${s.iconBtn}`}
              title="Back one bar"
              onClick={() => engine?.stepReplay(-1)}
            >
              <Icon name="stepBack" />
            </button>
            <button
              type="button"
              className={`${s.btn} ${s.iconBtn}`}
              title={playing ? "Pause" : "Play"}
              onClick={() => setPlaying((p) => !p)}
            >
              <Icon name={playing ? "pause" : "play"} />
            </button>
            <button
              type="button"
              className={`${s.btn} ${s.iconBtn}`}
              title="Forward one bar"
              onClick={() => engine?.stepReplay(1)}
            >
              <Icon name="stepFwd" />
            </button>
            <button
              type="button"
              className={`${s.btn} ${s.btnSmall} ${activeState.replay.forming ? s.btnOn : ""}`}
              title="Build each candle in steps: open, first extreme, second extreme, close (simulated from the bar's own prices)"
              onClick={() =>
                engine?.setReplayForming(!activeState.replay.forming)
              }
            >
              Form candles
              {activeState.replay.forming
                ? ` · step ${(activeState.replay.sub ?? 0) + 1}/4 · simulated`
                : ""}
            </button>
            {SPEEDS.map((v) => (
              <button
                key={v}
                type="button"
                className={`${s.btn} ${s.btnSmall} ${speed === v ? s.btnOn : ""}`}
                onClick={() => setSpeed(v)}
              >
                {v}×
              </button>
            ))}
            <button
              type="button"
              className={s.btn}
              onClick={() => engine?.stopReplay()}
            >
              <Icon name="stop" /> Exit
            </button>
          </div>
        )}
        {scriptOpen && (
          <ScriptPanel
            scripts={scripts}
            engine={engine}
            symbol={activeSymbol}
            marketFeed={props.marketFeed}
            onOpenSymbol={openSymbol}
            onCreateAlert={(sc, symbols) => {
              const a: ScriptAlert = {
                id: newId("sa"),
                scriptId: sc.id,
                name: sc.name,
                code: sc.code,
                symbols,
                active: true,
                createdAt: Date.now(),
              };
              saveScriptAlerts([
                a,
                ...scriptAlerts.filter(
                  (x) =>
                    !(
                      x.scriptId === sc.id &&
                      JSON.stringify(x.symbols) === JSON.stringify(symbols)
                    ),
                ),
              ]);
              setToast(
                `Alert saved: ${sc.name} on ${symbols ? symbols.join(", ") : "all stocks"}. ${symbols ? "Checked on the open chart and after the close." : "Checked after the close."}`,
              );
              if (
                typeof Notification !== "undefined" &&
                Notification.permission === "default"
              )
                void Notification.requestPermission();
            }}
            onClose={() => setScriptOpen(false)}
            onSave={(sc) => {
              const err = registerScript(sc);
              if (err) return setToast(`Script not saved: ${err}`);
              saveScripts(
                scripts.some((x) => x.id === sc.id)
                  ? scripts.map((x) => (x.id === sc.id ? sc : x))
                  : [...scripts, sc],
              );
              engines.current.forEach((e) => e?.refreshIndicators());
            }}
            onDelete={(id) => {
              unregisterScript(id);
              saveScripts(scripts.filter((x) => x.id !== id));
              engines.current.forEach((e) =>
                e?.setIndicators(
                  e
                    .getIndicators()
                    .filter((i) => i.id !== scriptIndicatorId(id)),
                ),
              );
            }}
            onAddToChart={(id) => engine?.addIndicator(scriptIndicatorId(id))}
          />
        )}
        <BottomBar
          scaleMode={activeChart?.scaleMode ?? "linear"}
          onScaleMode={(scaleMode) => updateChart(active, { scaleMode })}
          onAutoScale={() => engine?.autoScale()}
          onGoTo={(date) =>
            engine?.goToTime(Date.parse(`${date}T00:00:00Z`) / 1000)
          }
          onRange={(r) => {
            const interval = engine?.supportsInterval(r.interval)
              ? r.interval
              : r.fallback;
            engine?.showDays(r.days, interval);
            updateChart(active, { interval });
          }}
        />
      </div>

      {/* ---- right side: icon strip + panel ---- */}
      <div className={s.sideWrap}>
        {panelOpen && (
          <div className={s.side}>
            {sideTab !== "list" && (
              <div className={s.sideTitle}>
                {tabs.find((t) => t.id === sideTab)?.label}
              </div>
            )}
            <div className={s.sideBody}>
              {sideTab === "list" && (
                <StockDrawer
                  tabs={[
                    ...(props.stockTabs ?? []).map(
                      (t): DrawerTab => ({
                        id: t.id,
                        label: t.label,
                        render: () => t.content(tabCtx),
                      }),
                    ),
                    {
                      id: "numbers",
                      label: "Numbers",
                      render: () => (
                        <DetailsPanel
                          contextFeed={contextFeed}
                          symbol={activeSymbol}
                          prefs={panelPrefs}
                          onPrefs={(p) => {
                            setPanelPrefs(p);
                            void storage.save(KEYS.dataPanel, p);
                          }}
                        />
                      ),
                    },
                    {
                      id: "notes",
                      label: "Notes",
                      render: () => (
                        <NotesPanel storage={storage} symbol={activeSymbol} />
                      ),
                    },
                  ]}
                />
              )}
              {sideTab === "alerts" && (
                <AlertsPanel
                  alerts={alerts}
                  symbol={activeSymbol}
                  quote={activeSymbol ? quotes.get(activeSymbol) : undefined}
                  onChange={saveAlerts}
                  scriptAlerts={scriptAlerts}
                  onScriptAlertsChange={saveScriptAlerts}
                  log={alertLog}
                  onClearLog={() => {
                    setAlertLog([]);
                    void storage.save(KEYS.alertsLog, []);
                  }}
                  onReload={reloadLog}
                  onOpenSymbol={openSymbol}
                  footer={props.alertsFooter}
                />
              )}
              {sideTab === "objects" && (
                <div style={{ flex: 1, overflow: "auto" }}>
                  <ObjectTree
                    engine={engine}
                    state={activeState}
                    onEditIndicator={(uid) =>
                      setEditing({ chart: active, uid })
                    }
                  />
                </div>
              )}
              {sideTab === "insight" && (
                <InsightPanel
                  state={activeState}
                  infos={layerInfos}
                  theme={theme}
                  onToggle={(id, on) => toggleLayer(active, id, on)}
                  onGoTo={(t) => engine?.goToTime(t)}
                  onOpenSymbol={openSymbol}
                />
              )}
              {props.sideTabs?.map((t) =>
                t.id === sideTab ? (
                  <div
                    key={t.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      overflow: "auto",
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    {typeof t.content === "function"
                      ? t.content(tabCtx)
                      : t.content}
                  </div>
                ) : null,
              )}
            </div>
          </div>
        )}
        <div className={s.iconStrip}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.label}
              className={`${s.btn} ${panelOpen && sideTab === t.id ? s.btnOn : ""}`}
              onClick={() => {
                if (panelOpen && sideTab === t.id) setPanelOpen(false);
                else {
                  setPanelOpen(true);
                  patchLayout({ sideTab: t.id });
                }
              }}
            >
              <Icon name={t.icon} />
              {t.badge ? <span className={s.stripBadge}>{t.badge}</span> : null}
            </button>
          ))}
        </div>
      </div>

      {picker && (
        <IndicatorPicker
          onAdd={(id) => {
            engine?.addIndicator(id);
            setPicker(false);
          }}
          onClose={() => setPicker(false)}
        />
      )}
      {editing && editingInst && (
        <IndicatorSettings
          id={editingInst.id}
          params={editingInst.params}
          onChange={(params) =>
            engines.current[editing.chart]?.updateIndicator(editing.uid, {
              params,
            })
          }
          onClose={() => setEditing(null)}
        />
      )}
      {settings && activeChart && (
        <SettingsDialog
          theme={theme}
          value={{
            style: layout.style,
            chartType: activeChart.chartType,
            scaleMode: activeChart.scaleMode,
            showVolume: layout.showVolume,
          }}
          onChange={(v) => {
            setLayout((l) =>
              l
                ? {
                    ...l,
                    style: v.style,
                    showVolume: v.showVolume,
                    charts: l.charts.map((c, n) =>
                      n === l.active
                        ? {
                            ...c,
                            chartType: v.chartType,
                            scaleMode: v.scaleMode,
                          }
                        : c,
                    ),
                  }
                : l,
            );
          }}
          onClose={() => setSettings(false)}
        />
      )}
      {ctx && (
        <ContextMenu
          x={ctx.x}
          y={ctx.y}
          items={chartMenu(ctx)}
          onClose={() => setCtx(null)}
        />
      )}
      {adding && currentList && currentList.id !== TEMP_LIST_ID && (
        <AddSymbolsDialog
          listName={currentList.name}
          inList={new Set(currentList.symbols)}
          dataFeed={dataFeed}
          sources={props.addSources}
          onAdd={(syms) => addSymbols(currentList.id, syms)}
          onClose={() => setAdding(false)}
        />
      )}
      {palette && (
        <CommandPalette commands={commands} onClose={() => setPalette(false)} />
      )}
      {quick?.kind === "symbol" && (
        <QuickSymbol
          dataFeed={dataFeed}
          initial={quick.initial}
          onPick={openSymbol}
          onClose={() => setQuick(null)}
        />
      )}
      {quick?.kind === "interval" && (
        <QuickInterval
          initial={quick.initial}
          supports={(i) => engine?.supportsInterval(i) ?? false}
          onPick={(interval) => updateChart(active, { interval })}
          onClose={() => setQuick(null)}
        />
      )}
      {toast && (
        <div className={s.toast} role="status" onClick={() => setToast(null)}>
          <b>Alert</b>
          <div style={{ whiteSpace: "pre-line" }}>{toast}</div>
        </div>
      )}
    </div>
  );
}
