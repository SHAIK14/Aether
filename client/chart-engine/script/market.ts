/** Optional plug: run a script over the whole market on the host's server (formula
 * scanner, scan tests, portfolio backtest). Without it, scripts still run on the open
 * chart; the "All stocks" tab simply doesn't appear. */

import type { CostModel } from "./costs";
import type { ScriptEvent } from "./events";

export interface PortfolioRequest {
  code: string;
  inputs?: Record<string, unknown>;
  sessions: number;
  capital: number;
  maxPositions: number;
  minRs?: number;
  costs: CostModel;
}

export interface PortfolioTrade {
  symbol: string;
  entry_date: string;
  entry: number | null;
  exit_date: string | null;
  exit: number | null;
  qty: number;
  pnl: number | null;
  pct: number | null;
  days: number;
  reason: "signal" | "stop" | "target" | "open";
}

export interface PortfolioReport {
  from: string;
  to: string;
  capital: number;
  final: number | null;
  total_pct: number | null;
  cagr_pct: number | null;
  max_drawdown_pct: number | null;
  trades: number;
  open_positions: number;
  win_rate: number | null;
  profit_factor: number | null;
  avg_trade_pct: number | null;
  avg_days: number | null;
  exposure_pct: number | null;
  charges: number | null;
  bench_name: string;
  bench_pct: number | null;
  equity: { date: string; value: number | null }[];
  bench: { date: string; value: number | null }[];
  trade_list: PortfolioTrade[];
  rule: string;
  note: string;
}

export interface MarketScriptFeed {
  portfolio(req: PortfolioRequest): Promise<PortfolioReport>;
  /** News events for event() / story_priority() in scripts on this symbol (optional). */
  events?(symbol: string): Promise<ScriptEvent[]>;
}
