export const fox = {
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
  thoughts: "#a6f7e2",
} as const;

export type Tile = {
  name: string;
  ticker: string;
  value: string;
  change: number;
  bg: string;
  ink?: string;
};

export type WatchRow = {
  name: string;
  ticker: string;
  price: string;
  change: number;
  initial: string;
  tint: string;
};

export const STOCK_TILES: Tile[] = [
  { name: "HAL", ticker: "HAL", value: "₹4,812", change: 5.1, bg: fox.mint },
  { name: "BEL", ticker: "BEL", value: "₹312.4", change: 4.2, bg: fox.lilac, ink: "#fff" },
  { name: "BDL", ticker: "BDL", value: "₹1,428", change: 6.8, bg: fox.butter },
  { name: "CDSL", ticker: "CDSL", value: "₹1,654", change: 4.5, bg: fox.lime },
  { name: "MCX", ticker: "MCX", value: "₹6,210", change: -2.1, bg: fox.pink },
];

export const WATCHLIST: WatchRow[] = [
  { name: "Reliance", ticker: "RELIANCE", price: "₹2,948", change: 1.2, initial: "R", tint: "#ffe5a5" },
  { name: "TCS", ticker: "TCS", price: "₹4,120", change: -0.8, initial: "T", tint: "#b5d3ff" },
  { name: "HDFC Bank", ticker: "HDFCBANK", price: "₹1,662", change: -0.4, initial: "H", tint: "#a6f7e2" },
  { name: "Infosys", ticker: "INFY", price: "₹1,812", change: 0.9, initial: "I", tint: "#c7ffa5" },
  { name: "BSE", ticker: "BSE", price: "₹2,540", change: 3.8, initial: "B", tint: "#f8a5ff" },
  { name: "Mazagon", ticker: "MAZDOCK", price: "₹2,890", change: 3.1, initial: "M", tint: "#b79bff" },
];

export const INDUSTRY_HOT = [
  { name: "Defence", hot: 72, ret: 3.2 },
  { name: "Capital Markets", hot: 64, ret: 2.7 },
  { name: "Ship Building", hot: 58, ret: 2.4 },
  { name: "Electronics", hot: 51, ret: 1.8 },
];

/** Fake portfolio / Nifty-ish series for charts */
export const CHART_POINTS = [62, 64, 63, 68, 71, 69, 74, 78, 76, 82, 85, 83, 88, 92, 90, 95, 98, 96, 100];
export const ANALYTICS_POINTS = [40, 42, 45, 44, 48, 52, 50, 55, 58, 56, 60, 64, 62, 68, 72, 70, 75, 78, 82, 80, 85, 88, 86, 90, 94];
