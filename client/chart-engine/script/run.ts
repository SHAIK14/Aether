/** AetherScript interpreter: evaluates a parsed script over bars, one whole series at a
 * time, and simulates strategies. Missing values are NaN and never invented. */

import { eventSeries, storyPrioritySeries, type ScriptEvent } from "./events";
import type { Bar } from "../types";
import { resample } from "../util/interval";
import { fillPrice, NO_COSTS, roundTripCharges, type CostModel } from "./costs";
import { parse, ScriptError, type Node, type Stmt } from "./lang";

type Series = Float64Array;
type Value = number | string | boolean | Series;

export interface InputSpec {
  key: string;
  title: string;
  default: number | boolean | string;
}

export interface PlotOut {
  title: string;
  color: string;
  width: 1 | 2 | 3 | 4;
  style: "line" | "histogram" | "area";
  values: Series;
}

export interface ShapeOut {
  when: Series;
  text: string;
  location: "above" | "below";
  color: string;
}

export interface StrategySignals {
  buy: Series | null;
  sell: Series | null;
  short: Series | null;
  cover: Series | null;
  stopPct: number | null;
  targetPct: number | null;
}

export interface ScriptResult {
  title: string;
  overlay: boolean;
  inputs: InputSpec[];
  plots: PlotOut[];
  hlines: { value: number; title: string; color: string }[];
  shapes: ShapeOut[];
  strategy: StrategySignals | null;
  /** scan(cond): the formula-scanner condition (drawn as small marks on the chart). */
  scan: Series | null;
  /** column(x, "Title"): extra columns for the market scan / exploration table. */
  columns: { title: string; values: Series }[];
  /** alert(cond, "text"): fires when cond is true on the latest bar. */
  alerts: { message: string; when: Series }[];
  /** rank(x): how the portfolio backtest orders candidates (higher first). */
  rank: Series | null;
}

const PALETTE = ["#2962ff", "#f59e0b", "#ef4444", "#10b981", "#a855f7", "#0ea5e9", "#ec4899"];

// ---- series helpers ---------------------------------------------------------

const isSeries = (v: Value): v is Series => v instanceof Float64Array;

function toSeries(v: Value, n: number, pos: number): Series {
  if (isSeries(v)) return v;
  if (typeof v === "string") throw new ScriptError("Expected a number or series, got text", pos);
  return new Float64Array(n).fill(typeof v === "boolean" ? (v ? 1 : 0) : v);
}

function num(v: Value | undefined, pos: number, what = "number"): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  throw new ScriptError(`Expected a constant ${what}`, pos);
}

function len(v: Value | undefined, pos: number): number {
  const n = Math.round(num(v, pos, "length"));
  if (n < 1 || n > 5000) throw new ScriptError("Length must be between 1 and 5000", pos);
  return n;
}

const map = (a: Series, f: (x: number, i: number) => number) => {
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = f(a[i], i);
  return out;
};

function sma(x: Series, n: number): Series {
  const out = new Float64Array(x.length).fill(NaN);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < x.length; i++) {
    if (!Number.isNaN(x[i])) {
      sum += x[i];
      count++;
    }
    if (i >= n && !Number.isNaN(x[i - n])) {
      sum -= x[i - n];
      count--;
    }
    if (i >= n - 1 && count === n) out[i] = sum / n;
  }
  return out;
}

function ema(x: Series, n: number, alpha = 2 / (n + 1)): Series {
  const out = new Float64Array(x.length).fill(NaN);
  let prev = NaN;
  let seed = 0;
  let seen = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (Number.isNaN(v)) {
      out[i] = prev;
      continue;
    }
    if (Number.isNaN(prev)) {
      seed += v;
      seen++;
      if (seen === n) prev = seed / n;
    } else prev = prev + alpha * (v - prev);
    out[i] = prev;
  }
  return out;
}

const rma = (x: Series, n: number) => ema(x, n, 1 / n);

function wma(x: Series, n: number): Series {
  const denom = (n * (n + 1)) / 2;
  return map(x, (_, i) => {
    if (i < n - 1) return NaN;
    let acc = 0;
    for (let j = 0; j < n; j++) acc += x[i - j] * (n - j);
    return acc / denom;
  });
}

function window(x: Series, n: number, f: (vals: number[]) => number): Series {
  return map(x, (_, i) => (i < n - 1 ? NaN : f(Array.from(x.subarray(i - n + 1, i + 1)))));
}

const stdev = (x: Series, n: number) => {
  const m = sma(x, n);
  return map(x, (_, i) => {
    if (Number.isNaN(m[i])) return NaN;
    let acc = 0;
    for (let j = i - n + 1; j <= i; j++) acc += (x[j] - m[i]) ** 2;
    return Math.sqrt(acc / n);
  });
};

const shift = (x: Series, k: number) => map(x, (_, i) => (i - k >= 0 && i - k < x.length ? x[i - k] : NaN));
const truthy = (v: number) => !Number.isNaN(v) && v !== 0;

function rsi(x: Series, n: number): Series {
  const up = map(x, (v, i) => (i === 0 ? NaN : Math.max(0, v - x[i - 1])));
  const dn = map(x, (v, i) => (i === 0 ? NaN : Math.max(0, x[i - 1] - v)));
  const g = rma(up.subarray(1), n);
  const l = rma(dn.subarray(1), n);
  const out = new Float64Array(x.length).fill(NaN);
  for (let i = 0; i < g.length; i++) out[i + 1] = Number.isNaN(g[i]) || Number.isNaN(l[i]) ? NaN : l[i] === 0 ? 100 : 100 - 100 / (1 + g[i] / l[i]);
  return out;
}

// ---- interpreter ------------------------------------------------------------

/** env.events: news events for event() / story_priority(); default: none (all zero). */
export interface ScriptEnv {
  events?: ScriptEvent[];
}

export function runScript(src: string | Stmt[], bars: Bar[], overrides: Record<string, unknown> = {}, env: ScriptEnv = {}): ScriptResult {
  return runProgram(typeof src === "string" ? parse(src) : src, bars, overrides, undefined, env).res;
}

const HTF: Record<string, "week" | "month"> = { W: "week", "1W": "week", M: "month", "1M": "month" };

function runProgram(prog: Stmt[], bars: Bar[], overrides: Record<string, unknown>, seed?: Map<string, Value>, env: ScriptEnv = {}): { res: ScriptResult; vars: Map<string, Value> } {
  const n = bars.length;
  const col = (f: (b: Bar) => number) => Float64Array.from(bars, f);
  const vars = new Map<string, Value>([
    ["open", col((b) => b.open)],
    ["high", col((b) => b.high)],
    ["low", col((b) => b.low)],
    ["close", col((b) => b.close)],
    ["volume", col((b) => b.volume ?? NaN)],
    ["hl2", col((b) => (b.high + b.low) / 2)],
    ["hlc3", col((b) => (b.high + b.low + b.close) / 3)],
    ["ohlc4", col((b) => (b.open + b.high + b.low + b.close) / 4)],
    ["bar_index", Float64Array.from(bars, (_b, i) => i)],
    ["na", NaN],
  ]);
  for (const [k, v] of seed ?? []) vars.set(k, v);
  const res: ScriptResult = { title: "Script", overlay: true, inputs: [], plots: [], hlines: [], shapes: [], strategy: null, scan: null, columns: [], alerts: [], rank: null };
  let assigning: string | null = null;
  const strat = (): StrategySignals => (res.strategy ??= { buy: null, sell: null, short: null, cover: null, stopPct: null, targetPct: null });

  const S = (v: Value, pos: number) => toSeries(v, n, pos);

  /** security("W", expr): expr on weekly (or "M" monthly) bars, mapped back onto this
   * chart. Each bar sees the last *finished* week/month, so history never repaints. */
  function security(node: Extract<Node, { t: "call" }>): Value {
    if (node.args.length < 2) throw new ScriptError('security() needs a timeframe and an expression: security("W", sma(close, 10))', node.pos);
    const tf = String(ev(node.args[0]));
    const kind = HTF[tf];
    if (!kind) throw new ScriptError('security() supports "W" (weekly) and "M" (monthly) on daily charts', node.pos);
    const htf = resample(bars, { source: "1D", resample: { kind } });
    if (htf.length === n) return ev(node.args[1]); // the chart is already on that timeframe
    const scalars = new Map([...vars].filter(([, v]) => !isSeries(v)));
    const sub = runProgram([{ t: "assign", name: "__htf", expr: node.args[1], pos: node.pos }], htf, overrides, scalars).vars.get("__htf");
    const hv = toSeries(sub ?? NaN, htf.length, node.pos);
    const out = new Float64Array(n).fill(NaN);
    let j = 0;
    for (let i = 0; i < n; i++) {
      while (j + 1 < htf.length && htf[j + 1].time <= bars[i].time) j++;
      out[i] = j >= 1 ? hv[j - 1] : NaN;
    }
    return out;
  }

  function call(node: Extract<Node, { t: "call" }>): Value {
    if (node.name === "security") return security(node);
    const a = node.args.map(ev);
    const named: Record<string, Value> = {};
    for (const [k, v] of Object.entries(node.named)) named[k] = ev(v);
    const arg = (i: number, name?: string) => (name && name in named ? named[name] : a[i]);
    const p = node.pos;
    const str = (i: number, name: string, fallback: string) => {
      const v = arg(i, name);
      return v == null ? fallback : String(v);
    };
    switch (node.name) {
      // -- declarations and outputs --
      case "study":
      case "indicator":
      case "strategy":
        res.title = str(0, "title", res.title);
        if ("overlay" in named) res.overlay = Boolean(named.overlay);
        return 0;
      case "input": {
        const key = assigning ?? `input${res.inputs.length + 1}`;
        const def = arg(0, "defval");
        if (def == null || isSeries(def)) throw new ScriptError("input() needs a constant default", p);
        res.inputs.push({ key, title: str(1, "title", key), default: def });
        const o = overrides[key];
        return typeof o === typeof def ? (o as Value) : def;
      }
      case "plot": {
        const values = S(a[0] ?? NaN, p);
        const style = str(4, "style", "line");
        res.plots.push({
          title: str(1, "title", `Plot ${res.plots.length + 1}`),
          color: str(2, "color", PALETTE[res.plots.length % PALETTE.length]),
          width: Math.min(4, Math.max(1, Math.round(num(arg(3, "width") ?? 2, p)))) as 1 | 2 | 3 | 4,
          style: style === "histogram" || style === "area" ? style : "line",
          values,
        });
        return 0;
      }
      case "hline":
        res.hlines.push({ value: num(a[0], p), title: str(1, "title", ""), color: str(2, "color", "#888888") });
        return 0;
      case "plotshape": {
        const loc = str(2, "location", "above");
        res.shapes.push({ when: S(a[0] ?? false, p), text: str(1, "text", ""), location: loc === "below" ? "below" : "above", color: str(3, "color", "#2962ff") });
        return 0;
      }
      case "buy":
      case "sell":
      case "short":
      case "cover":
        strat()[node.name] = S(a[0] ?? false, p);
        res.overlay = true;
        return 0;
      case "stop":
        strat().stopPct = num(a[0], p);
        return 0;
      case "scan":
        res.scan = S(a[0] ?? false, p);
        return 0;
      case "column":
        res.columns.push({ title: str(1, "title", `Column ${res.columns.length + 1}`), values: S(a[0] ?? NaN, p) });
        return 0;
      case "alert":
        res.alerts.push({ message: str(1, "message", "Alert"), when: S(a[0] ?? false, p) });
        return 0;
      case "rank":
        res.rank = S(a[0] ?? NaN, p);
        return 0;
      case "target":
        strat().targetPct = num(a[0], p);
        return 0;

      // -- series functions --
      case "sma":
        return sma(S(a[0], p), len(a[1], p));
      case "ema":
        return ema(S(a[0], p), len(a[1], p));
      case "rma":
        return rma(S(a[0], p), len(a[1], p));
      case "wma":
        return wma(S(a[0], p), len(a[1], p));
      case "stdev":
        return stdev(S(a[0], p), len(a[1], p));
      case "highest":
        return window(S(a[0], p), len(a[1], p), (v) => Math.max(...v));
      case "lowest":
        return window(S(a[0], p), len(a[1], p), (v) => Math.min(...v));
      case "sum":
        return window(S(a[0], p), len(a[1], p), (v) => v.reduce((x, y) => x + y, 0));
      case "rsi":
        return rsi(S(a[0], p), len(a[1], p));
      case "tr": {
        const h = vars.get("high") as Series;
        const l = vars.get("low") as Series;
        const c = vars.get("close") as Series;
        return map(h, (hv, i) => (i === 0 ? hv - l[i] : Math.max(hv - l[i], Math.abs(hv - c[i - 1]), Math.abs(l[i] - c[i - 1]))));
      }
      case "atr":
        return rma(call({ t: "call", name: "tr", args: [], named: {}, pos: p }) as Series, len(a[0], p));
      case "change":
      case "mom": {
        const x = S(a[0], p);
        const k = a[1] == null ? 1 : len(a[1], p);
        const prev = shift(x, k);
        return map(x, (v, i) => v - prev[i]);
      }
      case "roc": {
        const x = S(a[0], p);
        const prev = shift(x, len(a[1], p));
        return map(x, (v, i) => (prev[i] ? ((v - prev[i]) / prev[i]) * 100 : NaN));
      }
      case "crossover":
      case "crossunder":
      case "cross": {
        const x = S(a[0], p);
        const y = S(a[1], p);
        return map(x, (v, i) => {
          if (i === 0) return 0;
          const up = x[i - 1] <= y[i - 1] && v > y[i];
          const dn = x[i - 1] >= y[i - 1] && v < y[i];
          return (node.name === "crossover" ? up : node.name === "crossunder" ? dn : up || dn) ? 1 : 0;
        });
      }
      case "within": {
        // within(cond, n): cond was true on any of the last n bars (this one included)
        const c = S(a[0], p);
        const k = len(a[1], p);
        let last = -Infinity;
        return map(c, (v, i) => {
          if (truthy(v)) last = i;
          return i - last < k ? 1 : 0;
        });
      }
      case "event": {
        const k = a[0];
        if (typeof k !== "string") throw new ScriptError('event() needs a kind in quotes, e.g. event("order_win")', p);
        return eventSeries(env.events ?? [], bars.map((b) => b.time), k);
      }
      case "story_priority":
        return storyPrioritySeries(env.events ?? [], bars.map((b) => b.time));
      case "barssince": {
        const c = S(a[0], p);
        let last = -1;
        return map(c, (v, i) => {
          if (truthy(v)) last = i;
          return last < 0 ? NaN : i - last;
        });
      }
      case "nz": {
        const fill = a[1] == null ? 0 : num(a[1], p);
        return isSeries(a[0]) ? map(a[0], (v) => (Number.isNaN(v) ? fill : v)) : Number.isNaN(a[0] as number) ? fill : a[0];
      }
      case "max":
      case "min":
      case "pow": {
        const f = node.name === "max" ? Math.max : node.name === "min" ? Math.min : Math.pow;
        if (!a.some(isSeries)) return f(num(a[0], p), num(a[1], p));
        const x = S(a[0], p);
        const y = S(a[1], p);
        return map(x, (v, i) => f(v, y[i]));
      }
      case "abs":
      case "sqrt":
      case "log":
      case "exp":
      case "round": {
        const digits = node.name === "round" && a[1] != null ? num(a[1], p) : 0;
        const f =
          node.name === "round" ? (v: number) => Math.round(v * 10 ** digits) / 10 ** digits : (Math[node.name as "abs" | "sqrt" | "log" | "exp"] as (v: number) => number);
        return isSeries(a[0]) ? map(a[0], f) : f(num(a[0], p));
      }
      default:
        throw new ScriptError(`Unknown function "${node.name}"`, p);
    }
  }

  function arith(op: string, x: number, y: number): number {
    switch (op) {
      case "+": return x + y;
      case "-": return x - y;
      case "*": return x * y;
      case "/": return y === 0 ? NaN : x / y;
      case "%": return x % y;
      case ">": return x > y ? 1 : 0;
      case "<": return x < y ? 1 : 0;
      case ">=": return x >= y ? 1 : 0;
      case "<=": return x <= y ? 1 : 0;
      case "==": return x === y ? 1 : 0;
      case "!=": return x !== y ? 1 : 0;
      case "and": return truthy(x) && truthy(y) ? 1 : 0;
      case "or": return truthy(x) || truthy(y) ? 1 : 0;
      default: return NaN;
    }
  }

  function ev(node: Node): Value {
    switch (node.t) {
      case "num":
      case "str":
      case "bool":
        return node.v;
      case "id": {
        const v = vars.get(node.name);
        if (v === undefined) throw new ScriptError(`Unknown name "${node.name}"`, node.pos);
        return v;
      }
      case "call":
        return call(node);
      case "index": {
        const k = Math.round(num(ev(node.offset), node.pos, "offset"));
        if (k < 0) throw new ScriptError("History offset can't be negative (no peeking ahead)", node.pos);
        return shift(S(ev(node.target), node.pos), k);
      }
      case "unary": {
        const v = ev(node.arg);
        const f = node.op === "-" ? (x: number) => -x : (x: number) => (truthy(x) ? 0 : 1);
        return isSeries(v) ? map(v, f) : f(num(v, node.pos));
      }
      case "bin": {
        const l = ev(node.left);
        const r = ev(node.right);
        if (typeof l === "string" || typeof r === "string") throw new ScriptError("Text can't be used in arithmetic", node.pos);
        if (!isSeries(l) && !isSeries(r)) return arith(node.op, num(l, node.pos), num(r, node.pos));
        const x = S(l, node.pos);
        const y = S(r, node.pos);
        return map(x, (v, i) => arith(node.op, v, y[i]));
      }
      case "ternary": {
        const c = ev(node.cond);
        const a = ev(node.a);
        const b = ev(node.b);
        if (!isSeries(c)) return truthy(num(c, node.pos)) ? a : b;
        const x = S(a, node.pos);
        const y = S(b, node.pos);
        return map(c, (v, i) => (truthy(v) ? x[i] : y[i]));
      }
    }
  }

  for (const st of prog) {
    assigning = st.t === "assign" ? st.name : null;
    const v = ev(st.expr);
    if (st.t === "assign") {
      if (["open", "high", "low", "close", "volume"].includes(st.name)) throw new ScriptError(`"${st.name}" is built in and can't be reassigned`, st.pos);
      vars.set(st.name, v);
    }
  }
  return { res, vars };
}

// ---- strategy tester --------------------------------------------------------

export interface Trade {
  side: "long" | "short";
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  /** Net of costs. */
  pct: number;
  grossPct: number;
  /** ₹ charges for this trade at the position size it had. */
  charges: number;
  bars: number;
  reason: "signal" | "stop" | "target" | "open";
}

export interface StrategyReport {
  trades: Trade[];
  totalPct: number;
  grossTotalPct: number;
  chargesTotal: number;
  capital: number;
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  avgTradePct: number;
  buyHoldPct: number;
  equity: { time: number; value: number }[];
}

export interface BacktestOptions {
  costs?: CostModel;
  /** Starting capital in ₹ (flat fees like the DP charge depend on it). */
  capital?: number;
}

/** Signals act at the next bar's open (no look-ahead). Stops are checked before targets
 * within a bar (the cautious assumption); a gap through a stop fills at the open. All
 * capital in each trade. Costs: Indian charges and slippage (script/costs.ts). */
export function backtest(bars: Bar[], s: StrategySignals, opts: BacktestOptions = {}): StrategyReport {
  const cm = opts.costs ?? NO_COSTS;
  const capital = opts.capital ?? 100_000;
  const trades: Trade[] = [];
  const on = (x: Series | null, i: number) => x != null && truthy(x[i]);
  type Pos = { side: "long" | "short"; price: number; raw: number; time: number; index: number };
  const st: { pos: Pos | null } = { pos: null };
  let equity = 1;
  let grossEquity = 1;
  let chargesTotal = 0;
  const curve: { time: number; value: number }[] = [];
  let peak = 1;
  let maxDd = 0;

  const open = (i: number, side: "long" | "short", raw: number) => {
    st.pos = { side, raw, price: fillPrice(cm, raw, side === "long"), time: bars[i].time, index: i };
  };

  const close = (i: number, raw: number, reason: Trade["reason"]) => {
    if (!st.pos) return;
    const long = st.pos.side === "long";
    const exit = reason === "open" ? raw : fillPrice(cm, raw, !long);
    const grossRaw = long ? (raw - st.pos.raw) / st.pos.raw : (st.pos.raw - raw) / st.pos.raw;
    const notional = equity * capital;
    const qty = notional / st.pos.price;
    const entryValue = qty * st.pos.price;
    const exitValue = qty * exit;
    const charges = reason === "open" ? 0 : long ? roundTripCharges(cm, entryValue, exitValue) : roundTripCharges(cm, exitValue, entryValue);
    const pnl = (long ? exitValue - entryValue : entryValue - exitValue) - charges;
    const pct = pnl / entryValue;
    equity *= 1 + pct;
    grossEquity *= 1 + grossRaw;
    chargesTotal += charges;
    trades.push({ side: st.pos.side, entryTime: st.pos.time, entryPrice: st.pos.price, exitTime: bars[i].time, exitPrice: exit, pct: pct * 100, grossPct: grossRaw * 100, charges, bars: i - st.pos.index, reason });
    st.pos = null;
  };

  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const sig = i - 1; // decided at the previous close, filled at this open
    if (st.pos?.side === "long" && (on(s.sell, sig) || on(s.short, sig))) close(i, b.open, "signal");
    if (st.pos?.side === "short" && (on(s.cover, sig) || on(s.buy, sig))) close(i, b.open, "signal");
    if (!st.pos && on(s.buy, sig)) open(i, "long", b.open);
    else if (!st.pos && on(s.short, sig)) open(i, "short", b.open);
    if (st.pos) {
      const p: { side: "long" | "short"; raw: number } = st.pos;
      const long = p.side === "long";
      const stop = s.stopPct != null ? p.raw * (1 + (long ? -1 : 1) * (s.stopPct / 100)) : null;
      const target = s.targetPct != null ? p.raw * (1 + (long ? 1 : -1) * (s.targetPct / 100)) : null;
      const hitStop = stop != null && (long ? b.low <= stop : b.high >= stop);
      const hitTarget = target != null && (long ? b.high >= target : b.low <= target);
      if (hitStop) close(i, long ? Math.min(stop!, b.open) : Math.max(stop!, b.open), "stop");
      else if (hitTarget) close(i, long ? Math.max(target!, b.open) : Math.min(target!, b.open), "target");
    }
    const live: { side: "long" | "short"; price: number } | null = st.pos;
    const mark = live ? equity * (1 + (live.side === "long" ? (b.close - live.price) / live.price : (live.price - b.close) / live.price)) : equity;
    curve.push({ time: b.time, value: mark * 100 });
    peak = Math.max(peak, mark);
    maxDd = Math.max(maxDd, (peak - mark) / peak);
  }
  if (st.pos) close(bars.length - 1, bars[bars.length - 1].close, "open");

  return summarize(trades, equity, grossEquity, chargesTotal, capital, maxDd, bars, curve);
}

function summarize(trades: Trade[], equity: number, grossEquity: number, chargesTotal: number, capital: number, maxDd: number, bars: Bar[], curve: { time: number; value: number }[]): StrategyReport {
  const wins = trades.filter((t) => t.pct > 0);
  const gross = (f: (t: Trade) => boolean) => trades.filter(f).reduce((a, t) => a + Math.abs(t.pct), 0);
  const loss = gross((t) => t.pct <= 0);
  return {
    trades,
    totalPct: (equity - 1) * 100,
    grossTotalPct: (grossEquity - 1) * 100,
    chargesTotal,
    capital,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    profitFactor: loss ? gross((t) => t.pct > 0) / loss : wins.length ? Infinity : 0,
    maxDrawdownPct: maxDd * 100,
    avgTradePct: trades.length ? trades.reduce((a, t) => a + t.pct, 0) / trades.length : 0,
    buyHoldPct: bars.length > 1 ? ((bars[bars.length - 1].close - bars[0].open) / bars[0].open) * 100 : 0,
    equity: curve,
  };
}
