import { uid, type ScanClause, type ScanGroup } from "@/lib/scanAtoms";

export type ScanPreset = {
  id: string;
  name: string;
  note: string;
  groups: () => ScanGroup[];
};

function cl(id: string, value: ScanClause["value"]): ScanClause {
  return { id, value, uid: uid() };
}

function all(clauses: ScanClause[]): ScanGroup {
  return { id: uid(), mode: "all", clauses };
}

/** Famous desks, mapped only to metrics we store. No fake SMA150 / FII / Nifty basket. */
export const PRESETS: ScanPreset[] = [
  {
    id: "preset:near52-liq",
    name: "Near 52W · Liquid",
    note: "Within 8% of 52W high, 20d turnover ≥ ₹10 Cr, mcap ≥ 1,000 Cr, vol ≥ 1L. Hard check vs warehouse.",
    groups: () => [
      all([
        cl("band", "from_high|0|8"),
        cl("tv20_min", 10),
        cl("mcap_min", 1000),
        cl("vol_min", 100000),
      ]),
    ],
  },
  {
    id: "preset:minervini",
    name: "Minervini Trend",
    note: "Stage-2 subset: MA stack, above 50/200, 30%+ off low, within 25% of high, RS ≥ 70, turnover ≥ ₹5 Cr. No SMA150 (we don’t compute it).",
    groups: () => [
      all([
        cl("ma_stack", true),
        cl("above_sma50", true),
        cl("above_sma200", true),
        cl("band", "from_high|0|25"),
        cl("band", "from_low|30|400"),
        cl("band", "rs|70|99"),
        cl("tv20_min", 5),
      ]),
    ],
  },
  {
    id: "preset:canslim",
    name: "CANSLIM-lite",
    note: "O’Neil C/A/N we can back: EPS YoY ≥ 25, sales YoY ≥ 20, EPS last year up, within 15% of 52W, above SMA50/200. No I (institutions).",
    groups: () => [
      all([
        cl("growth", "eps|yoy|ge|25"),
        cl("growth", "sales|yoy|ge|20"),
        cl("year_eps_up", true),
        cl("band", "from_high|0|15"),
        cl("above_sma50", true),
        cl("above_sma200", true),
        cl("mcap_min", 500),
      ]),
    ],
  },
  {
    id: "preset:quality",
    name: "Quality compounder",
    note: "Screener-style: ROCE ≥ 20, ROE ≥ 15, D/E ≤ 1, sales CAGR ≥ 12, FCF+.",
    groups: () => [
      all([
        cl("roce_min", 20),
        cl("roe_min", 15),
        cl("de_max", 1),
        cl("sales_cagr_min", 12),
        cl("fcf_pos", true),
      ]),
    ],
  },
  {
    id: "preset:rs-leaders",
    name: "RS leaders",
    note: "RS 80–99, above SMA200, within 15% of 52W, turnover ≥ ₹5 Cr.",
    groups: () => [
      all([
        cl("band", "rs|80|99"),
        cl("above_sma200", true),
        cl("band", "from_high|0|15"),
        cl("tv20_min", 5),
      ]),
    ],
  },
];
