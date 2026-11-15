import { uid, type ScanClause, type ScanGroup } from "@/lib/scanAtoms";

export type ScanPreset = {
  id: string;
  name: string;
  folder: string;
  note: string;
  groups: () => ScanGroup[];
};

export const PRESET_FOLDERS = ["Tested Setups", "Momentum", "Price Action", "Smart Money", "Techno-Funda"] as const;

function cl(id: string, value: ScanClause["value"]): ScanClause {
  return { id, value, uid: uid() };
}

function all(clauses: ScanClause[]): ScanGroup {
  return { id: uid(), mode: "all", clauses };
}

function any_(clauses: ScanClause[]): ScanGroup {
  return { id: uid(), mode: "any", clauses };
}

/** Famous desks, mapped only to metrics we actually store and compute — no
 * invented fields. Folder-organized the way a real screener desk is: by
 * what question the scan answers, not one flat list. */
export const PRESETS: ScanPreset[] = [
  // ---- Tested Setups (see /studies for the numbers) ----
  {
    id: "preset:leaders-near-high",
    name: "Leaders Near Highs",
    folder: "Tested Setups",
    note: "RS ≥ 80, within 10% of the 52-week high, above SMA50, turnover ≥ ₹5 Cr. Track record since 2020: +2.3 points over the average stock at 60 sessions, and a burst within 10 sessions 45% of the time against 36%. Positive in both halves of the history.",
    groups: () => [
      all([cl("band", "rs|80|99"), cl("band", "from_high|0|10"), cl("above_sma50", true), cl("tv20_min", 5)]),
    ],
  },
  {
    id: "preset:leaders-hot-group",
    name: "Leaders Near Highs · Hot Group",
    folder: "Tested Setups",
    note: "Leaders Near Highs, where 30%+ of the stock's industry has had a 4% burst in the last 10 sessions. The most consistent add-on tested: +3.3 points at 60 sessions and a burst within 10 sessions 49% of the time.",
    groups: () => [
      all([
        cl("band", "rs|80|99"),
        cl("band", "from_high|0|10"),
        cl("above_sma50", true),
        cl("group_hot_min", 30),
        cl("tv20_min", 5),
      ]),
    ],
  },
  {
    id: "preset:burst-leader",
    name: "Burst Today · Leader Near High",
    folder: "Tested Setups",
    note: "Up 4%+ today with RS ≥ 80 and within 10% of the 52-week high. Bursts in leaders near highs ran +2.6 points ahead at 60 sessions; bursts in laggards or far below the high showed no edge.",
    groups: () => [
      all([cl("ret", "1d|ge|4|20"), cl("band", "rs|80|99"), cl("band", "from_high|0|10"), cl("tv20_min", 5)]),
    ],
  },
  {
    id: "preset:gap-near-high",
    name: "Gap-Up Near Highs",
    folder: "Tested Setups",
    note: "Opened 4%+ higher on 1.5× volume, within 10% of the 52-week high. The strongest entry tested: +2.9 points at 20 sessions and +4.3 at 60, positive in both halves of the history. Gaps in neglected stocks did worse than gaps in leaders.",
    groups: () => [
      all([cl("gap_min", 4), cl("band", "rvol|1.5|20"), cl("band", "from_high|0|10"), cl("tv20_min", 5)]),
    ],
  },
  {
    id: "preset:resilient",
    name: "Held Up In Weakness",
    folder: "Tested Setups",
    note: "Fell far less than the Nifty 500 on its down-days over 6 months (down-capture ≤ 0.6) with RS ≥ 70 and price above SMA200 — the names that tend to lead when the market turns.",
    groups: () => [
      all([
        cl("down_capture_max", 0.6),
        cl("band", "rs|70|99"),
        cl("above_sma200", true),
        cl("tv20_min", 5),
      ]),
    ],
  },
  {
    id: "preset:rs-line-high",
    name: "RS Line New High",
    folder: "Tested Setups",
    note: "Stock ÷ Nifty 500 at its highest in 252 sessions, above SMA50, turnover ≥ ₹5 Cr. O'Neil's leadership tell — add 'RS line leads price' to keep only names whose price has not broken out yet.",
    groups: () => [all([cl("rs_line_high", true), cl("above_sma50", true), cl("tv20_min", 5)])],
  },

  // ---- Momentum ----
  {
    id: "preset:minervini",
    name: "Trend Template",
    folder: "Momentum",
    note: "Minervini's real Stage-2 8-criterion checklist: SMA50>SMA150>SMA200, close above all three, within 25% of 52W high, 30%+ off 52W low, RS ≥ 70, turnover ≥ ₹5 Cr.",
    groups: () => [
      all([
        cl("trend_stack", true),
        cl("above_sma50", true),
        cl("above_sma150", true),
        cl("above_sma200", true),
        cl("band", "from_high|0|25"),
        cl("band", "from_low|30|400"),
        cl("band", "rs|70|99"),
        cl("tv20_min", 5),
      ]),
    ],
  },
  {
    id: "preset:rs-leaders",
    name: "RS Leaders",
    folder: "Momentum",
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
  {
    id: "preset:stage2",
    name: "Stage 2 (Weinstein)",
    folder: "Momentum",
    note: "Stan Weinstein's actual Stage Analysis: close above SMA150 AND the SMA150 itself rising (real 30-week-MA-turning-up check, not just price poking above a flat line), RS ≥ 60 (real relative leadership), extension above SMA150 capped at 30% (excludes Stage-3 blow-off chases), Up/Down Vol ≥ 1 (net accumulation, not distribution).",
    groups: () => [
      all([
        cl("above_sma150", true),
        cl("sma150_rising", true),
        cl("band", "rs|60|99"),
        cl("vs_sma150_max", 30),
        cl("updown_vol_ratio_min", 1),
        cl("tv20_min", 3),
      ]),
    ],
  },
  {
    id: "preset:base-breakout",
    name: "Base Breakout (Stage 1→2)",
    folder: "Momentum",
    note: "Catches the turn as it happens, not after it's already run: price crossed from below to fully above SMA50/150/200 within the last 10 sessions on ≥1.5× volume the reclaim day — O'Neil/Weinstein's actual breakout-on-volume moment.",
    groups: () => [all([cl("stage2_breakout_recent", true), cl("tv20_min", 3)])],
  },
  {
    id: "preset:52w-breakout",
    name: "52W Breakout · Confirmed",
    folder: "Momentum",
    note: "Not just \"at a new high\" — a new 52W high on volume ≥1.5× the 20d average and delivery% ≥ 50 (genuine accumulation, not speculative churn) — O'Neil's trend-confirmation-on-quality filter.",
    groups: () => [
      all([
        cl("new_52w", true),
        cl("band", "rvol|1.5|20"),
        cl("delivery_pct_min", 50),
        cl("tv20_min", 3),
      ]),
    ],
  },
  {
    id: "preset:healthy-pullback",
    name: "Healthy Pullback",
    folder: "Momentum",
    note: "Confirmed Stage-2 trend, pulled back to within 8% of SMA50, but demand hasn't disappeared (Up/Down Vol ratio still ≥ 1) — a normal pullback, not a breakdown.",
    groups: () => [
      all([
        cl("trend_stack", true),
        cl("above_sma150", true),
        cl("band", "from_high|3|20"),
        cl("updown_vol_ratio_min", 1),
        cl("tv20_min", 5),
      ]),
    ],
  },
  {
    id: "preset:momentum-movers",
    name: "Momentum Movers",
    folder: "Momentum",
    note: "Qullamaggie-style big movers: 1M return ≥ 25%, ADR ≥ 4% (volatile enough to trade), turnover ≥ ₹5 Cr, RS ≥ 80, above SMA50. Switch the return window to 1W / 3M / 6M in the panel; sort by that column.",
    groups: () => [
      all([
        cl("ret", "1m|ge|25|20"),
        cl("band", "adr|4|12"),
        cl("tv20_min", 5),
        cl("band", "rs|80|99"),
        cl("above_sma50", true),
      ]),
    ],
  },
  {
    id: "preset:momentum-movers-delivery",
    name: "Momentum Movers · Delivery-backed",
    folder: "Momentum",
    note: "Momentum Movers, but the run-up must be real accumulation, not an intraday / F&O pump: ~1-month avg delivery ≥ 50% (NSE market average is ~45–50%). Market cap ≥ ₹1,000 Cr — delivery data is unreliable below that. Add the 'Delivery vs own norm ≥' clause once ~3 months of delivery history has built up.",
    groups: () => [
      all([
        cl("ret", "1m|ge|25|20"),
        cl("band", "adr|4|12"),
        cl("tv20_min", 5),
        cl("band", "rs|80|99"),
        cl("above_sma50", true),
        cl("deliv_avg_min", 50),
        cl("band", "mcap|1000|50000"),
      ]),
    ],
  },

  // ---- Price Action ----
  {
    id: "preset:near52-liq",
    name: "Near 52W · Liquid",
    folder: "Price Action",
    note: "Within 8% of 52W high, 20d turnover ≥ ₹10 Cr, mcap ≥ 1,000 Cr, vol ≥ 1L.",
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
    id: "preset:vcp",
    name: "VCP (Volatility Contraction)",
    folder: "Price Action",
    note: "Real Minervini VCP: ≥2 successive price legs, each tighter in range AND lighter in volume than the last (actual swing-pivot contraction detection, not a Bollinger-width proxy), final leg <10% deep, inside a confirmed Stage-2 uptrend.",
    groups: () => [
      all([
        cl("trend_stack", true),
        cl("vcp_ready", true),
        cl("band", "from_high|0|30"),
        cl("tv20_min", 3),
      ]),
    ],
  },
  {
    id: "preset:vol-squeeze",
    name: "Volatility Squeeze",
    folder: "Price Action",
    note: "Bollinger band-width at a 6-month low + tight ADR ≤ 4% — a broader, direction-agnostic contraction proxy (not the multi-leg VCP pattern above), useful for finding coiled setups before a real VCP structure is confirmable.",
    groups: () => [
      all([
        cl("bb_squeeze", true),
        cl("band", "adr|0|4"),
        cl("band", "from_high|0|30"),
        cl("tv20_min", 3),
      ]),
    ],
  },
  {
    id: "preset:pocket-pivot",
    name: "Pocket Pivot Early Entry",
    folder: "Price Action",
    note: "Kacher & Morales: today's up-volume beats the highest down-day volume of the last 10 sessions, inside a confirmed uptrend — an entry before the crowd sees a breakout.",
    groups: () => [
      all([
        cl("pocket_pivot", true),
        cl("above_sma50", true),
        cl("band", "from_high|0|30"),
        cl("tv20_min", 3),
      ]),
    ],
  },
  {
    id: "preset:gap-up",
    name: "Buyable Gap-Up",
    folder: "Price Action",
    note: "Kacher & Morales: gap ≥0.75× ATR14, holds the gap, inside a real uptrend — not just any green gap.",
    groups: () => [
      all([cl("buyable_gap_up", true), cl("above_sma50", true), cl("tv20_min", 3)]),
    ],
  },

  // ---- Smart Money ----
  {
    id: "preset:institutional-accum",
    name: "Institutional Accumulation",
    folder: "Smart Money",
    note: "Rising delivery%, Acc/Dis grade B or better, Up/Down Vol ratio ≥ 1.3 (the technical accumulation signature) PLUS at least one confirming smart-money fact: real net promoter/insider buying (SEBI PIT, trailing 90d) OR FII+DII holding rising QoQ — the composite nobody can copy without our exact data stack. Requiring literally both at once is too strict since insider disclosures are sparse, real events — this uses an either/or confirmation instead.",
    groups: () => [
      all([cl("delivery_pct_min", 55), cl("acc_dis_min", "B"), cl("updown_vol_ratio_min", 1.3), cl("tv20_min", 3)]),
      any_([cl("insider_net_90d_min", 0), cl("inst_qoq_min", 0)]),
    ],
  },
  {
    id: "preset:insider-cluster",
    name: "Insider Conviction Cluster",
    folder: "Smart Money",
    note: "3+ distinct insiders on genuine open-market purchases within 15 days — Lakonishok & Lee 2001: predicts ~2x the abnormal return of a single insider buying alone.",
    groups: () => [all([cl("insider_cluster_min", 3)])],
  },
  {
    id: "preset:fno-conviction",
    name: "F&O Conviction",
    folder: "Smart Money",
    note: "Rising rollover% (≥25, positions being carried into next month, not squared off) with price still within 10% of the max-pain strike — real derivatives positioning, not spot-only.",
    groups: () => [
      all([cl("rollover_pct_min", 25), cl("max_pain_dist_pct_max", 10), cl("is_fno", true)]),
    ],
  },

  // ---- Techno-Funda ----
  {
    id: "preset:canslim",
    name: "CANSLIM-lite",
    folder: "Techno-Funda",
    note: "O'Neil C/A/N we can back: EPS YoY ≥ 25 with OPM accelerating (real earnings-quality confirmation, not just top-line), sales YoY ≥ 20, EPS last year up, RS ≥ 80 (leadership tier), within 15% of 52W, above SMA50/150/200. No I (institutions) — that's a separate desk-wide read, not a per-stock filter.",
    groups: () => [
      all([
        cl("growth", "eps|yoy|ge|25"),
        cl("growth", "sales|yoy|ge|20"),
        cl("accel_opm", true),
        cl("year_eps_up", true),
        cl("band", "rs|80|99"),
        cl("band", "from_high|0|15"),
        cl("trend_stack", true),
        cl("mcap_min", 500),
      ]),
    ],
  },
  {
    id: "preset:quality",
    name: "Quality Compounder",
    folder: "Techno-Funda",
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
    id: "preset:quality-momentum",
    name: "Quality Momentum",
    folder: "Techno-Funda",
    note: "Real trend structure (Trend Template) + real fundamentals (ROCE ≥ 15, D/E ≤ 1) — Minervini's technicals gated by balance-sheet quality, not price action alone.",
    groups: () => [
      all([
        cl("trend_stack", true),
        cl("band", "rs|70|99"),
        cl("roce_min", 15),
        cl("de_max", 1),
        cl("tv20_min", 5),
      ]),
    ],
  },
];
