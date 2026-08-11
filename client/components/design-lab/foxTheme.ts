export type ThemeMode = "light" | "dark";

export type FoxTheme = {
  mode: ThemeMode;
  pageOuter: string;
  page: string;
  surface: string;
  ink: string;
  muted: string;
  purple: string;
  purpleSoft: string;
  charcoal: string;
  up: string;
  down: string;
  mint: string;
  lilac: string;
  butter: string;
  lime: string;
  pink: string;
  border: string;
  navActive: string;
  navActiveText: string;
  softShadow: string;
};

export const foxLight: FoxTheme = {
  mode: "light",
  pageOuter: "#e9e1ff",
  page: "#f7f6f9",
  surface: "#ffffff",
  ink: "#2c2c2c",
  muted: "#838383",
  purple: "#6425fe",
  purpleSoft: "#b79bff",
  charcoal: "#2c2c2c",
  up: "#77b900",
  down: "#ff2f2f",
  mint: "#a6f7e2",
  lilac: "#b79bff",
  butter: "#ffe5a5",
  lime: "#c7ffa5",
  pink: "#f8a5ff",
  border: "#eceaf2",
  navActive: "#6425fe",
  navActiveText: "#ffffff",
  softShadow: "0px 10px 40px rgba(100,37,254,0.08)",
};

/** Dark keeps the same hue family — not neon terminal */
export const foxDark: FoxTheme = {
  mode: "dark",
  pageOuter: "#120c1f",
  page: "#1a1428",
  surface: "#221c33",
  ink: "#f3f0fa",
  muted: "#9b94ad",
  purple: "#8b5cff",
  purpleSoft: "#6b4fd8",
  charcoal: "#0e0a16",
  up: "#9ad42a",
  down: "#ff5c6a",
  mint: "#1f4f46",
  lilac: "#3d2f6b",
  butter: "#5c4a28",
  lime: "#3a4f2a",
  pink: "#5a2f55",
  border: "#322a45",
  navActive: "#8b5cff",
  navActiveText: "#ffffff",
  softShadow: "0px 10px 40px rgba(0,0,0,0.35)",
};

export type Tile = {
  name: string;
  ticker: string;
  value: string;
  change: number;
  bgKey: "mint" | "lilac" | "butter" | "lime" | "pink";
  lightInk?: boolean;
};

export type WatchRow = {
  name: string;
  ticker: string;
  price: string;
  change: number;
  initial: string;
  tintKey: "mint" | "lilac" | "butter" | "lime" | "pink";
};

export type PastelKey = "mint" | "lilac" | "butter" | "lime" | "pink";

export type IndustryGainer = {
  industry: string;
  sector: string;
  hotPct: number;
  median: number;
  dayRet: number;
  bgKey: PastelKey;
  lightInk?: boolean;
  top: { symbol: string; name: string; ret: number; price: string; tintKey: PastelKey }[];
  segments: { symbol: string; w: number; ret: number }[];
};

export type SectorBlock = {
  sector: string;
  dayRet: number;
  hotPct: number;
  industries: number;
  leaders: string[];
  bgKey: PastelKey;
  lightInk?: boolean;
};

export const STOCK_TILES: Tile[] = [
  { name: "HAL", ticker: "HAL", value: "₹4,812", change: 5.1, bgKey: "mint" },
  { name: "BEL", ticker: "BEL", value: "₹312.4", change: 4.2, bgKey: "lilac", lightInk: true },
  { name: "BDL", ticker: "BDL", value: "₹1,428", change: 6.8, bgKey: "butter" },
  { name: "CDSL", ticker: "CDSL", value: "₹1,654", change: 4.5, bgKey: "lime" },
  { name: "MCX", ticker: "MCX", value: "₹6,210", change: -2.1, bgKey: "pink" },
];

export const WATCHLIST: WatchRow[] = [
  { name: "Reliance", ticker: "RELIANCE", price: "₹2,948", change: 1.2, initial: "R", tintKey: "butter" },
  { name: "TCS", ticker: "TCS", price: "₹4,120", change: -0.8, initial: "T", tintKey: "lilac" },
  { name: "HDFC Bank", ticker: "HDFCBANK", price: "₹1,662", change: -0.4, initial: "H", tintKey: "mint" },
  { name: "Infosys", ticker: "INFY", price: "₹1,812", change: 0.9, initial: "I", tintKey: "lime" },
  { name: "BSE", ticker: "BSE", price: "₹2,540", change: 3.8, initial: "B", tintKey: "pink" },
  { name: "Mazagon", ticker: "MAZDOCK", price: "₹2,890", change: 3.1, initial: "M", tintKey: "lilac" },
];

export const INDUSTRY_GAINERS: IndustryGainer[] = [
  {
    industry: "Defence",
    sector: "Capital Goods",
    hotPct: 72,
    median: 4.8,
    dayRet: 3.2,
    bgKey: "mint",
    top: [
      { symbol: "BDL", name: "Bharat Dynamics", ret: 6.8, price: "₹1,428", tintKey: "butter" },
      { symbol: "HAL", name: "Hindustan Aeronautics", ret: 5.1, price: "₹4,812", tintKey: "mint" },
      { symbol: "BEL", name: "Bharat Electronics", ret: 4.2, price: "₹312", tintKey: "lilac" },
    ],
    segments: [
      { symbol: "HAL", w: 28, ret: 5.1 },
      { symbol: "BEL", w: 22, ret: 4.2 },
      { symbol: "BDL", w: 18, ret: 6.8 },
      { symbol: "MAZDOCK", w: 16, ret: 3.1 },
      { symbol: "OTHER", w: 16, ret: 2.4 },
    ],
  },
  {
    industry: "Capital Markets",
    sector: "Financials",
    hotPct: 64,
    median: 3.9,
    dayRet: 2.7,
    bgKey: "lilac",
    lightInk: true,
    top: [
      { symbol: "MCX", name: "Multi Commodity Exch.", ret: 5.2, price: "₹6,210", tintKey: "pink" },
      { symbol: "CDSL", name: "Central Depository", ret: 4.5, price: "₹1,654", tintKey: "lime" },
      { symbol: "BSE", name: "BSE Ltd", ret: 3.8, price: "₹2,540", tintKey: "butter" },
    ],
    segments: [
      { symbol: "CDSL", w: 24, ret: 4.5 },
      { symbol: "BSE", w: 22, ret: 3.8 },
      { symbol: "MCX", w: 20, ret: 5.2 },
      { symbol: "CAMS", w: 18, ret: 2.1 },
      { symbol: "OTHER", w: 16, ret: 1.9 },
    ],
  },
  {
    industry: "Ship Building",
    sector: "Capital Goods",
    hotPct: 58,
    median: 3.1,
    dayRet: 2.4,
    bgKey: "butter",
    top: [
      { symbol: "COCHINSHIP", name: "Cochin Shipyard", ret: 4.0, price: "₹1,890", tintKey: "mint" },
      { symbol: "GRSE", name: "Garden Reach", ret: 3.2, price: "₹1,420", tintKey: "lime" },
      { symbol: "MAZDOCK", name: "Mazagon Dock", ret: 3.1, price: "₹2,890", tintKey: "lilac" },
    ],
    segments: [
      { symbol: "COCHINSHIP", w: 35, ret: 4.0 },
      { symbol: "GRSE", w: 30, ret: 3.2 },
      { symbol: "GARDENREACH", w: 20, ret: 2.8 },
      { symbol: "OTHER", w: 15, ret: 1.5 },
    ],
  },
  {
    industry: "Electronics",
    sector: "Consumer Disc.",
    hotPct: 51,
    median: 2.2,
    dayRet: 1.8,
    bgKey: "lime",
    top: [
      { symbol: "DIXON", name: "Dixon Technologies", ret: 3.4, price: "₹12,840", tintKey: "butter" },
      { symbol: "AMBER", name: "Amber Enterprises", ret: 2.6, price: "₹6,120", tintKey: "pink" },
      { symbol: "PGEL", name: "PG Electroplast", ret: 2.0, price: "₹580", tintKey: "mint" },
    ],
    segments: [
      { symbol: "DIXON", w: 30, ret: 3.4 },
      { symbol: "AMBER", w: 25, ret: 2.6 },
      { symbol: "PGEL", w: 20, ret: 2.0 },
      { symbol: "OTHER", w: 25, ret: 1.1 },
    ],
  },
  {
    industry: "NBFC",
    sector: "Financials",
    hotPct: 41,
    median: 1.4,
    dayRet: 0.9,
    bgKey: "pink",
    top: [
      { symbol: "BAJFINANCE", name: "Bajaj Finance", ret: 2.1, price: "₹7,240", tintKey: "lilac" },
      { symbol: "CHOLAFIN", name: "Cholamandalam", ret: 1.8, price: "₹1,310", tintKey: "mint" },
      { symbol: "MFSL", name: "Max Financial", ret: 1.2, price: "₹1,050", tintKey: "butter" },
    ],
    segments: [
      { symbol: "BAJFINANCE", w: 34, ret: 2.1 },
      { symbol: "CHOLAFIN", w: 28, ret: 1.8 },
      { symbol: "MFSL", w: 22, ret: 1.2 },
      { symbol: "OTHER", w: 16, ret: 0.6 },
    ],
  },
];

export const SECTORS: SectorBlock[] = [
  { sector: "Capital Goods", dayRet: 2.4, hotPct: 61, industries: 8, leaders: ["Defence", "Ship Building"], bgKey: "mint" },
  { sector: "Financials", dayRet: 1.1, hotPct: 48, industries: 12, leaders: ["Capital Markets", "NBFC"], bgKey: "lilac", lightInk: true },
  { sector: "Consumer Disc.", dayRet: 1.6, hotPct: 44, industries: 9, leaders: ["Electronics", "Auto"], bgKey: "butter" },
  { sector: "Energy", dayRet: 0.8, hotPct: 35, industries: 5, leaders: ["Oil", "Power"], bgKey: "lime" },
  { sector: "Healthcare", dayRet: -0.2, hotPct: 28, industries: 7, leaders: ["Pharma", "Hospitals"], bgKey: "pink" },
  { sector: "IT", dayRet: -0.4, hotPct: 22, industries: 6, leaders: ["Software", "IT Services"], bgKey: "lilac" },
];

export const OVERALL_TOPS = [
  { symbol: "BDL", name: "Bharat Dynamics", ret: 6.8, industry: "Defence", tintKey: "butter" as PastelKey },
  { symbol: "MCX", name: "Multi Commodity", ret: 5.2, industry: "Capital Markets", tintKey: "pink" as PastelKey },
  { symbol: "HAL", name: "HAL", ret: 5.1, industry: "Defence", tintKey: "mint" as PastelKey },
  { symbol: "CDSL", name: "CDSL", ret: 4.5, industry: "Capital Markets", tintKey: "lime" as PastelKey },
  { symbol: "BEL", name: "BEL", ret: 4.2, industry: "Defence", tintKey: "lilac" as PastelKey },
  { symbol: "COCHINSHIP", name: "Cochin Shipyard", ret: 4.0, industry: "Ship Building", tintKey: "butter" as PastelKey },
];

export const CHART_POINTS = [62, 64, 63, 68, 71, 69, 74, 78, 76, 82, 85, 83, 88, 92, 90, 95, 98, 96, 100];
export const ANALYTICS_POINTS = [40, 42, 45, 44, 48, 52, 50, 55, 58, 56, 60, 64, 62, 68, 72, 70, 75, 78, 82, 80, 85, 88, 86, 90, 94];

export function tileBg(t: FoxTheme, key: PastelKey) {
  return t[key];
}
