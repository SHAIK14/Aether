export type RxMode = "light" | "dark";

export type RxTheme = {
  mode: RxMode;
  /** page wash */
  page: string;
  surface: string;
  ink: string;
  muted: string;
  /** Ruvex-style single accent */
  accent: string;
  accentInk: string;
  charcoal: string;
  up: string;
  down: string;
  border: string;
  track: string;
  softShadow: string;
};

/** Ruvex / BayFi contrast language — one accent, high contrast, no pastel rainbow */
export const rxLight: RxTheme = {
  mode: "light",
  page: "#f3f3f1",
  surface: "#ffffff",
  ink: "#121212",
  muted: "#6b6b6b",
  accent: "#d6ff00",
  accentInk: "#121212",
  charcoal: "#1a1a1a",
  up: "#12a35a",
  down: "#e11d48",
  border: "#e6e6e2",
  track: "#ecece8",
  softShadow: "0 12px 40px rgba(0,0,0,0.06)",
};

export const rxDark: RxTheme = {
  mode: "dark",
  page: "#0a0a0a",
  surface: "#161616",
  ink: "#f5f5f2",
  muted: "#9a9a96",
  accent: "#d6ff00",
  accentInk: "#121212",
  charcoal: "#000000",
  up: "#3dd68c",
  down: "#ff5a6a",
  border: "#2a2a2a",
  track: "#222222",
  softShadow: "0 12px 40px rgba(0,0,0,0.45)",
};

export const RX_SECTORS = [
  { name: "Capital Goods", ret: 2.4, hot: 61 },
  { name: "Financials", ret: 1.1, hot: 48 },
  { name: "Consumer Disc.", ret: 1.6, hot: 44 },
  { name: "Energy", ret: 0.8, hot: 35 },
  { name: "Healthcare", ret: -0.2, hot: 28 },
  { name: "IT", ret: -0.4, hot: 22 },
];

export const RX_INDUSTRIES = [
  {
    name: "Defence",
    sector: "Capital Goods",
    hot: 72,
    median: 4.8,
    drivers: [
      { sym: "BDL", price: "₹1,428", ret: 6.8 },
      { sym: "HAL", price: "₹4,812", ret: 5.1 },
      { sym: "BEL", price: "₹312", ret: 4.2 },
    ],
  },
  {
    name: "Capital Markets",
    sector: "Financials",
    hot: 64,
    median: 3.9,
    drivers: [
      { sym: "MCX", price: "₹6,210", ret: 5.2 },
      { sym: "CDSL", price: "₹1,654", ret: 4.5 },
      { sym: "BSE", price: "₹2,540", ret: 3.8 },
    ],
  },
  {
    name: "Ship Building",
    sector: "Capital Goods",
    hot: 58,
    median: 3.1,
    drivers: [
      { sym: "COCHINSHIP", price: "₹1,890", ret: 4.0 },
      { sym: "GRSE", price: "₹1,420", ret: 3.2 },
      { sym: "MAZDOCK", price: "₹2,890", ret: 3.1 },
    ],
  },
  {
    name: "Electronics",
    sector: "Consumer Disc.",
    hot: 51,
    median: 2.2,
    drivers: [
      { sym: "DIXON", price: "₹12,840", ret: 3.4 },
      { sym: "AMBER", price: "₹6,120", ret: 2.6 },
      { sym: "PGEL", price: "₹580", ret: 2.0 },
    ],
  },
  {
    name: "NBFC",
    sector: "Financials",
    hot: 41,
    median: 1.4,
    drivers: [
      { sym: "BAJFINANCE", price: "₹7,240", ret: 2.1 },
      { sym: "CHOLAFIN", price: "₹1,310", ret: 1.8 },
      { sym: "MFSL", price: "₹1,050", ret: 1.2 },
    ],
  },
];

export const SERIES_A = [42, 48, 45, 55, 62, 58, 70, 74, 68, 80, 88, 92];
export const SERIES_B = [38, 40, 44, 42, 50, 52, 55, 60, 58, 64, 70, 72];

export function fmt(n: number) {
  const s = n > 0 ? "+" : "";
  return `${s}${n.toFixed(1)}%`;
}
