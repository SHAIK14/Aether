import type { ReactNode } from "react";
import { DATA_BY_KEY } from "@/lib/dataDictionary";
import { StockLink } from "@/components/stock/StockLink";
import { changeClass, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";
import type { FuelState, ScanHit } from "@/lib/api";
import { STATUS_LABEL, STATUS_TONE, getShariahState, type ShariahCode } from "@/lib/shariah";

export type ColGroup = "Identity" | "Price & momentum" | "Liquidity" | "Fundamentals";

export type ScanColumn = {
  key: string;
  label: string;
  group: ColGroup;
  /** right-align + numeric aggregate */
  num?: boolean;
  /** key handed to the page's sort */
  sortKey: string;
  default: boolean;
  /** can't be hidden (Symbol) */
  locked?: boolean;
  /** default pixel width for the fixed-layout table (user can drag-resize) */
  w?: number;
  /** kind of column-footer aggregate */
  agg?: "median" | "pctUp" | "sum" | "none";
  cell: (r: ScanHit) => ReactNode;
};

const pct = (v: string | null | undefined, scale = 1): ReactNode => {
  if (v == null || v === "") return "—";
  const n = parseFloat(v) * scale;
  if (!Number.isFinite(n)) return "—";
  return <span className={changeClass(n)}>{fmtPct(n)}</span>;
};
const fx = (v: string | null | undefined, d = 2): string =>
  v == null || v === "" || !Number.isFinite(parseFloat(v)) ? "—" : parseFloat(v).toFixed(d);

export const FUEL_LABEL: Record<FuelState, string> = {
  broken: "Broken",
  base: "Basing",
  coiled: "Coiled",
  fresh: "Fresh move",
  resting: "Resting",
  running: "Running",
  extended: "Extended",
};

export const FUEL_TONE: Record<FuelState, string> = {
  broken: "text-down",
  base: "text-muted",
  coiled: "text-up",
  fresh: "text-up",
  resting: "text-secondary",
  running: "text-secondary",
  extended: "text-down",
};

export const SCAN_COLUMNS: ScanColumn[] = [
  { key: "symbol", label: "Symbol", group: "Identity", sortKey: "symbol", default: true, locked: true, agg: "none", cell: (r) => <StockLink symbol={r.symbol} /> },
  { key: "name", label: "Name", group: "Identity", sortKey: "name", default: false, w: 180, agg: "none", cell: (r) => <span className="text-secondary">{r.name}</span> },
  { key: "sector", label: "Sector", group: "Identity", sortKey: "sector", default: true, w: 150, agg: "none", cell: (r) => <span className="text-muted">{r.sector ?? "—"}</span> },
  { key: "industry", label: "Industry", group: "Identity", sortKey: "sector", default: false, w: 170, agg: "none", cell: (r) => <span className="text-muted">{r.industry ?? "—"}</span> },

  { key: "rs", label: "RS", group: "Price & momentum", num: true, sortKey: "rs", default: true, agg: "median", cell: (r) => <span className="font-semibold">{r.rs_rating ?? "—"}</span> },
  { key: "close", label: "Close", group: "Price & momentum", num: true, sortKey: "close", default: true, agg: "none", cell: (r) => (r.close != null ? fmtPrice(r.close) : "—") },
  { key: "chg", label: "1D", group: "Price & momentum", num: true, sortKey: "chg", default: true, agg: "pctUp", cell: (r) => pct(r.change_pct) },
  { key: "w", label: "1W", group: "Price & momentum", num: true, sortKey: "w", default: true, agg: "pctUp", cell: (r) => pct(r.chg_1w) },
  { key: "m", label: "1M", group: "Price & momentum", num: true, sortKey: "m", default: true, agg: "pctUp", cell: (r) => pct(r.chg_1m) },
  { key: "m3", label: "3M", group: "Price & momentum", num: true, sortKey: "m3", default: false, agg: "pctUp", cell: (r) => pct(r.chg_3m) },
  { key: "m6", label: "6M", group: "Price & momentum", num: true, sortKey: "m6", default: false, agg: "pctUp", cell: (r) => pct(r.chg_6m) },
  { key: "vs52", label: "vs 52W", group: "Price & momentum", num: true, sortKey: "vs52", default: true, agg: "median", cell: (r) => pct(r.pct_from_52w) },

  { key: "vol", label: "Vol", group: "Liquidity", num: true, sortKey: "vol", default: true, agg: "none", cell: (r) => (r.volume != null ? fmtVolume(r.volume) : "—") },
  { key: "rvol", label: "RVOL", group: "Liquidity", num: true, sortKey: "rvol", default: true, agg: "median", cell: (r) => fx(r.rvol) },
  { key: "adr", label: "ADR", group: "Liquidity", num: true, sortKey: "adr", default: true, agg: "median", cell: (r) => fx(r.adr, 1) },
  { key: "mcap", label: "Mcap", group: "Liquidity", num: true, sortKey: "mcap", default: true, agg: "sum", cell: (r) => (r.market_cap_cr != null ? Math.round(parseFloat(r.market_cap_cr)).toLocaleString("en-IN") : "—") },
  { key: "deliv", label: "Deliv%", group: "Liquidity", num: true, sortKey: "deliv", default: false, agg: "median", cell: (r) => fx(r.delivery_pct, 1) },
  { key: "delivAvg", label: "Deliv% ~1M", group: "Liquidity", num: true, sortKey: "delivAvg", default: false, agg: "median", cell: (r) => fx(r.deliv_avg_pct, 1) },
  { key: "delivRatio", label: "Deliv vs norm", group: "Liquidity", num: true, sortKey: "delivRatio", default: false, agg: "median", cell: (r) => (r.deliv_ratio == null || r.deliv_ratio === "" ? "—" : `${parseFloat(r.deliv_ratio).toFixed(2)}×`) },
  { key: "tv", label: "TV", group: "Liquidity", num: true, sortKey: "tv", default: false, agg: "sum", cell: (r) => fx(r.tv_cr, 1) },
  { key: "acc", label: "A/D", group: "Liquidity", sortKey: "acc", default: false, agg: "none", cell: (r) => r.acc_dis ?? "—" },
  {
    key: "fuel",
    label: "Fuel",
    group: "Price & momentum",
    sortKey: "ext",
    default: false,
    w: 110,
    agg: "none",
    cell: (r) => (r.fuel_state ? <span className={FUEL_TONE[r.fuel_state]}>{FUEL_LABEL[r.fuel_state]}</span> : "—"),
  },
  {
    key: "shariah",
    label: "Shariah",
    group: "Identity",
    sortKey: "shariah",
    default: false,
    w: 120,
    agg: "none",
    cell: (r) => {
      // Follows the standard picked in Settings.
      const status = getShariahState().settings.standard === "aaoifi" ? r.shariah_aaoifi : r.shariah_tasis;
      if (!status) return "—";
      const code = status[0] as ShariahCode;
      return <span className={STATUS_TONE[code]}>{STATUS_LABEL[code]}</span>;
    },
  },
  { key: "groupHot", label: "Group movers", group: "Price & momentum", num: true, sortKey: "groupHot", default: false, agg: "median", cell: (r) => (r.group_hot_pct == null || r.group_hot_pct === "" ? "—" : `${parseFloat(r.group_hot_pct).toFixed(0)}%`) },
  { key: "story", label: "Top story 30d", group: "Price & momentum", sortKey: "storyPri", default: true, w: 280, agg: "none", cell: (r) => (r.story ? <span title={r.story} className="block max-w-72 truncate text-secondary">{r.story}</span> : "—") },
  { key: "storyPri", label: "Story pri 7d", group: "Price & momentum", num: true, sortKey: "storyPri", default: false, agg: "median", cell: (r) => r.story_priority ?? "—" },
  { key: "orderPct", label: "Orders 30d", group: "Price & momentum", num: true, sortKey: "orderPct", default: false, agg: "median", cell: (r) => (r.order_pct == null || r.order_pct === "" ? "—" : `${parseFloat(r.order_pct).toFixed(1)}%`) },
  { key: "orderBook", label: "Order book yrs", group: "Price & momentum", num: true, sortKey: "orderBook", default: false, agg: "median", cell: (r) => (r.order_book_years == null || r.order_book_years === "" ? "—" : `${parseFloat(r.order_book_years).toFixed(1)}×`) },
  { key: "ext", label: "Ext ATR", group: "Price & momentum", num: true, sortKey: "ext", default: false, agg: "median", cell: (r) => fx(r.ext_atr, 1) },
  { key: "rs1m", label: "RS 1M", group: "Price & momentum", num: true, sortKey: "rs1m", default: false, agg: "median", cell: (r) => r.rs_1m ?? "—" },
  {
    key: "rsChg",
    label: "RS chg",
    group: "Price & momentum",
    num: true,
    sortKey: "rsChg",
    default: false,
    agg: "median",
    cell: (r) =>
      r.rs_chg_1m == null ? "—" : <span className={changeClass(r.rs_chg_1m)}>{r.rs_chg_1m > 0 ? "+" : ""}{r.rs_chg_1m}</span>,
  },
  { key: "bursts", label: "Bursts 3M", group: "Price & momentum", num: true, sortKey: "bursts", default: false, agg: "median", cell: (r) => r.bursts_3m ?? "—" },
  { key: "downCap", label: "Down-cap", group: "Price & momentum", num: true, sortKey: "downCap", default: false, agg: "median", cell: (r) => (r.down_capture == null || r.down_capture === "" ? "—" : `${parseFloat(r.down_capture).toFixed(2)}×`) },
  {
    key: "conv22",
    label: "Conviction",
    group: "Liquidity",
    num: true,
    sortKey: "conv22",
    default: false,
    agg: "sum",
    cell: (r) =>
      r.conviction_22d == null || r.conviction_22d === ""
        ? "—"
        : (
            <span className={r.conviction_accel ? "text-up" : undefined}>
              {Math.round(parseFloat(r.conviction_22d)).toLocaleString("en-IN")}
              {r.conviction_accel ? " ▲" : ""}
            </span>
          ),
  },
  { key: "conv5", label: "Conv 5D", group: "Liquidity", num: true, sortKey: "conv5", default: false, agg: "sum", cell: (r) => fx(r.conviction_5d, 0) },

  { key: "pe", label: "PE", group: "Fundamentals", num: true, sortKey: "pe", default: false, agg: "median", cell: (r) => fx(r.trailing_pe, 1) },
  { key: "beta", label: "Beta", group: "Fundamentals", num: true, sortKey: "beta", default: false, agg: "median", cell: (r) => fx(r.beta) },
  { key: "sales", label: "Sales YoY", group: "Fundamentals", num: true, sortKey: "sales", default: false, agg: "pctUp", cell: (r) => pct(r.sales_yoy, 100) },
  { key: "pat", label: "PAT YoY", group: "Fundamentals", num: true, sortKey: "pat", default: false, agg: "pctUp", cell: (r) => pct(r.pat_yoy, 100) },
  { key: "opm", label: "OPM", group: "Fundamentals", num: true, sortKey: "opm", default: false, agg: "median", cell: (r) => (r.opm_pct != null ? `${parseFloat(r.opm_pct).toFixed(1)}%` : "—") },
  { key: "roe", label: "ROE", group: "Fundamentals", num: true, sortKey: "roe", default: false, agg: "median", cell: (r) => (r.roe != null ? `${parseFloat(r.roe).toFixed(1)}%` : "—") },
  { key: "roce", label: "ROCE", group: "Fundamentals", num: true, sortKey: "roce", default: false, agg: "median", cell: (r) => (r.roce != null ? `${parseFloat(r.roce).toFixed(1)}%` : "—") },
];

export const COL_GROUPS: ColGroup[] = ["Identity", "Price & momentum", "Liquidity", "Fundamentals"];
export const ALL_KEYS = SCAN_COLUMNS.map((c) => c.key);
export const DEFAULT_KEYS = SCAN_COLUMNS.filter((c) => c.default).map((c) => c.key);
export const COL_BY_KEY: Record<string, ScanColumn> = Object.fromEntries(SCAN_COLUMNS.map((c) => [c.key, c]));

/* ---- persistence ---- */

const STORE_KEY = "aether.scan.cols.v2";
export type ColPrefs = { order: string[]; visible: string[] };

export function defaultColPrefs(): ColPrefs {
  return { order: [...ALL_KEYS], visible: [...DEFAULT_KEYS] };
}

export function loadColPrefs(): ColPrefs {
  if (typeof window === "undefined") return defaultColPrefs();
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return defaultColPrefs();
    const p = JSON.parse(raw) as ColPrefs;
    const known = new Set(ALL_KEYS);
    const order = [
      ...(p.order ?? []).filter((k) => known.has(k)),
      ...ALL_KEYS.filter((k) => !(p.order ?? []).includes(k)),
    ];
    const visible = (p.visible ?? []).filter((k) => known.has(k));
    if (!visible.includes("symbol")) visible.unshift("symbol");
    return { order, visible: visible.length ? visible : [...DEFAULT_KEYS] };
  } catch {
    return defaultColPrefs();
  }
}

export function saveColPrefs(p: ColPrefs) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

/* ---- column-footer aggregate ---- */

export function aggregate(col: ScanColumn, rows: ScanHit[]): string {
  const raw = (r: ScanHit): number | null => {
    const map: Record<string, unknown> = {
      rs: r.rs_rating, vs52: r.pct_from_52w, rvol: r.rvol, adr: r.adr, deliv: r.delivery_pct,
      delivAvg: r.deliv_avg_pct, delivRatio: r.deliv_ratio,
      mcap: r.market_cap_cr, tv: r.tv_cr, pe: r.trailing_pe, beta: r.beta, opm: r.opm_pct,
      roe: r.roe, roce: r.roce, chg: r.change_pct, w: r.chg_1w, m: r.chg_1m, m3: r.chg_3m,
      m6: r.chg_6m, sales: r.sales_yoy, pat: r.pat_yoy,
      conv22: r.conviction_22d, conv5: r.conviction_5d,
      groupHot: r.group_hot_pct, orderPct: r.order_pct, orderBook: r.order_book_years, storyPri: r.story_priority, ext: r.ext_atr, rs1m: r.rs_1m, rsChg: r.rs_chg_1m, bursts: r.bursts_3m, downCap: r.down_capture,
    };
    const v = map[col.key];
    if (v == null || v === "") return null;
    const n = typeof v === "number" ? v : parseFloat(String(v));
    return Number.isFinite(n) ? n : null;
  };
  const vals = rows.map(raw).filter((n): n is number => n != null);
  if (!vals.length) return "—";
  if (col.agg === "median") {
    const s = [...vals].sort((a, b) => a - b);
    const mid = s[Math.floor(s.length / 2)];
    return col.key === "rs" ? String(Math.round(mid)) : mid.toFixed(mid < 10 ? 2 : 1);
  }
  if (col.agg === "pctUp") {
    const up = vals.filter((n) => n > 0).length;
    return `${Math.round((up / vals.length) * 100)}% up`;
  }
  if (col.agg === "sum") {
    const total = vals.reduce((a, b) => a + b, 0);
    return `Σ ${Math.round(total).toLocaleString("en-IN")}`;
  }
  return "—";
}

/** Scanner column → data-dictionary key, so every header carries the same meaning as
 * the chart's data panel and /glossary. */
const FIELD: Record<string, string> = {
  rs: "rs_rating",
  close: "close",
  chg: "change_pct",
  w: "chg_1w",
  m: "chg_1m",
  m3: "chg_3m",
  m6: "chg_6m",
  vs52: "pct_from_52w",
  vol: "volume",
  rvol: "rvol",
  adr: "adr",
  mcap: "market_cap_cr",
  deliv: "delivery_pct",
  delivAvg: "deliv_avg_pct",
  delivRatio: "deliv_ratio",
  tv: "tv_cr",
  acc: "acc_dis",
  groupHot: "group_hot_pct",
  story: "story",
  storyPri: "story_priority",
  orderPct: "order_pct",
  orderBook: "order_book_years",
  ext: "ext_atr",
  rs1m: "rs_1m",
  bursts: "bursts_3m",
  downCap: "down_capture",
  conv5: "conviction_5d",
  pe: "trailing_pe",
  beta: "beta",
  sales: "sales_yoy",
  pat: "pat_yoy",
  opm: "opm_pct",
  roe: "roe",
  roce: "roce",
  fuel: "fuel_state",
};

/** "Label: meaning" for a column header tooltip, or undefined when not defined. */
export function columnHint(key: string): string | undefined {
  const d = DATA_BY_KEY[FIELD[key] ?? key];
  return d ? `${d.label}: ${d.def}` : undefined;
}
