/** Strategy research on the open chart: optimiser, walk-forward test, Monte Carlo.
 *
 * Scripts are causal (a bar never sees later bars), so each parameter set is run once
 * over all bars and then scored on any date range by slicing the signals. */

import type { Bar } from "../types";
import type { Stmt } from "./lang";
import { backtest, runScript, type BacktestOptions, type ScriptEnv, type StrategyReport, type StrategySignals } from "./run";

export interface ParamRange {
  key: string;
  from: number;
  to: number;
  step: number;
}

export type Metric = "net" | "profitFactor" | "winRate" | "returnOverDd";

export interface OptimiseRow {
  values: Record<string, number>;
  report: StrategyReport;
  score: number;
}

export const MAX_COMBOS = 400;

export function combos(ranges: ParamRange[]): Record<string, number>[] {
  let out: Record<string, number>[] = [{}];
  for (const r of ranges) {
    const vals: number[] = [];
    if (r.step <= 0 || r.to < r.from) return [];
    for (let v = r.from; v <= r.to + 1e-9 && vals.length < 1000; v += r.step) vals.push(Math.round(v * 1e6) / 1e6);
    out = out.flatMap((o) => vals.map((v) => ({ ...o, [r.key]: v })));
    if (out.length > MAX_COMBOS) return out.slice(0, MAX_COMBOS + 1);
  }
  return out;
}

export function score(r: StrategyReport, m: Metric): number {
  if (!r.trades.length) return -Infinity;
  switch (m) {
    case "net":
      return r.totalPct;
    case "profitFactor":
      return Number.isFinite(r.profitFactor) ? r.profitFactor : 1e9;
    case "winRate":
      return r.winRate;
    case "returnOverDd":
      return r.maxDrawdownPct > 0 ? r.totalPct / r.maxDrawdownPct : r.totalPct;
  }
}

function slice(s: StrategySignals, a: number, b: number): StrategySignals {
  const cut = (x: Float64Array | null) => (x ? x.subarray(a, b) : null);
  return { ...s, buy: cut(s.buy), sell: cut(s.sell), short: cut(s.short), cover: cut(s.cover) };
}

export function signalsFor(ast: Stmt[], bars: Bar[], values: Record<string, number>, env: ScriptEnv = {}): StrategySignals | null {
  return runScript(ast, bars, values, env).strategy;
}

export function testRange(bars: Bar[], sig: StrategySignals, a: number, b: number, opts: BacktestOptions): StrategyReport {
  return backtest(bars.slice(a, b), slice(sig, a, b), opts);
}

/** Every combination, best first. Yields to the browser between batches. */
export async function optimise(ast: Stmt[], bars: Bar[], ranges: ParamRange[], metric: Metric, opts: BacktestOptions, onProgress?: (done: number, total: number) => void, env: ScriptEnv = {}): Promise<OptimiseRow[]> {
  const list = combos(ranges).slice(0, MAX_COMBOS);
  const rows: OptimiseRow[] = [];
  for (let i = 0; i < list.length; i++) {
    const sig = signalsFor(ast, bars, list[i], env);
    if (sig) {
      const report = backtest(bars, sig, opts);
      rows.push({ values: list[i], report, score: score(report, metric) });
    }
    if (i % 10 === 9) {
      onProgress?.(i + 1, list.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return rows.sort((a, b) => b.score - a.score);
}

export interface Fold {
  trainFrom: number;
  trainTo: number;
  testFrom: number;
  testTo: number;
  best: Record<string, number>;
  inSamplePct: number;
  outSamplePct: number;
  outTrades: number;
}

export interface WalkForward {
  folds: Fold[];
  /** Compounded out-of-sample return across folds. */
  outPct: number;
  /** Average in-sample return per fold, for comparison. */
  inPctAvg: number;
  outPctAvg: number;
}

/** Rolling walk-forward: `folds` test windows after the first `trainShare` of history;
 * each trains on the same number of bars just before it, picks the best settings, then
 * trades the unseen window with them. */
export async function walkForward(
  ast: Stmt[],
  bars: Bar[],
  ranges: ParamRange[],
  metric: Metric,
  opts: BacktestOptions,
  folds = 5,
  trainShare = 0.5,
  onProgress?: (done: number, total: number) => void,
  env: ScriptEnv = {}
): Promise<WalkForward> {
  const list = combos(ranges).slice(0, MAX_COMBOS);
  const n = bars.length;
  // The first `trainShare` of history is the first training window; the rest is cut
  // into `folds` test windows. Each test window trains on the trainLen bars before it.
  const trainLen = Math.max(20, Math.floor(n * trainShare));
  const testLen = Math.max(10, Math.floor((n - trainLen) / folds));
  const sigs: (StrategySignals | null)[] = [];
  for (let i = 0; i < list.length; i++) {
    sigs.push(signalsFor(ast, bars, list[i], env));
    if (i % 10 === 9) {
      onProgress?.(i + 1, list.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  const out: Fold[] = [];
  for (let f = 0; f < folds; f++) {
    const testTo = n - (folds - 1 - f) * testLen;
    const testFrom = testTo - testLen;
    const trainFrom = Math.max(0, testFrom - trainLen);
    if (testFrom <= trainFrom + 10) continue;
    let bestI = -1;
    let bestScore = -Infinity;
    let bestIn = 0;
    sigs.forEach((sig, i) => {
      if (!sig) return;
      const r = testRange(bars, sig, trainFrom, testFrom, opts);
      const sc = score(r, metric);
      if (sc > bestScore) {
        bestScore = sc;
        bestI = i;
        bestIn = r.totalPct;
      }
    });
    if (bestI < 0) continue;
    const oos = testRange(bars, sigs[bestI]!, testFrom, testTo, opts);
    out.push({ trainFrom, trainTo: testFrom, testFrom, testTo, best: list[bestI], inSamplePct: bestIn, outSamplePct: oos.totalPct, outTrades: oos.trades.length });
  }
  const outPct = (out.reduce((a, f) => a * (1 + f.outSamplePct / 100), 1) - 1) * 100;
  const avg = (k: "inSamplePct" | "outSamplePct") => (out.length ? out.reduce((a, f) => a + f[k], 0) / out.length : 0);
  return { folds: out, outPct, inPctAvg: avg("inSamplePct"), outPctAvg: avg("outSamplePct") };
}

export interface MonteCarlo {
  runs: number;
  finalPct: { p5: number; p50: number; p95: number };
  maxDdPct: { p50: number; p95: number; worst: number };
  lossChance: number;
}

/** Resample the trade list with replacement `runs` times: the same edge in a different
 * order. Shows how deep drawdowns can get with luck alone. */
export function monteCarlo(tradePcts: number[], runs = 2000, seed = 1): MonteCarlo | null {
  if (tradePcts.length < 5) return null;
  let x = seed;
  const rand = () => ((x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const finals: number[] = [];
  const dds: number[] = [];
  for (let r = 0; r < runs; r++) {
    let eq = 1;
    let peak = 1;
    let dd = 0;
    for (let i = 0; i < tradePcts.length; i++) {
      eq *= 1 + tradePcts[Math.floor(rand() * tradePcts.length)] / 100;
      peak = Math.max(peak, eq);
      dd = Math.max(dd, (peak - eq) / peak);
    }
    finals.push((eq - 1) * 100);
    dds.push(dd * 100);
  }
  const q = (a: number[], p: number) => {
    const s = [...a].sort((m, n) => m - n);
    return s[Math.min(s.length - 1, Math.floor(p * s.length))];
  };
  return {
    runs,
    finalPct: { p5: q(finals, 0.05), p50: q(finals, 0.5), p95: q(finals, 0.95) },
    maxDdPct: { p50: q(dds, 0.5), p95: q(dds, 0.95), worst: Math.max(...dds) },
    lossChance: (finals.filter((f) => f < 0).length / runs) * 100,
  };
}
