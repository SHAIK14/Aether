/** A saved script becomes an indicator: its inputs are the indicator's settings, its
 * plots are lines, plotshape() and strategy trades are markers. */

import type { Marker } from "../core/renderCore";
import { registerIndicator, unregisterIndicator, type IndicatorLine, type ParamSpec } from "../indicators/registry";
import { parse, type Stmt } from "./lang";
import { getScriptEvents } from "./events";
import { backtest, runScript, type ScriptResult } from "./run";

export interface SavedScript {
  id: string;
  name: string;
  code: string;
  updatedAt: number;
}

export const scriptIndicatorId = (id: string) => `script:${id}`;

/** Parse and dry-run a script. Throws ScriptError with a position on mistakes. */
export function checkScript(code: string): { ast: Stmt[]; meta: ScriptResult } {
  const ast = parse(code);
  return { ast, meta: runScript(ast, []) };
}

export function registerScript(script: SavedScript): string | null {
  let ast: Stmt[];
  let meta: ScriptResult;
  try {
    ({ ast, meta } = checkScript(script.code));
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  const params: ParamSpec[] = meta.inputs.flatMap<ParamSpec>((i) =>
    typeof i.default === "number"
      ? [{ key: i.key, label: i.title, type: "number", default: i.default, step: Number.isInteger(i.default) ? 1 : 0.1 }]
      : typeof i.default === "boolean"
        ? [{ key: i.key, label: i.title, type: "boolean", default: i.default }]
        : /^#[0-9a-f]{6}$/i.test(i.default)
          ? [{ key: i.key, label: i.title, type: "color", default: i.default }]
          : []
  );
  registerIndicator({
    id: scriptIndicatorId(script.id),
    name: script.name || meta.title,
    group: "My scripts",
    placement: meta.overlay ? "overlay" : "pane",
    params,
    guides: () => meta.hlines.map((h) => h.value),
    label: (p) => {
      const vals = params.filter((x) => x.type === "number").map((x) => p[x.key]);
      return `${script.name || meta.title}${vals.length ? " " + vals.join(" ") : ""}`;
    },
    compute(bars, p, ctx) {
      let r: ScriptResult;
      try {
        r = runScript(ast, bars, p, { events: getScriptEvents(ctx.symbol) });
      } catch {
        return { lines: [] };
      }
      const lines: IndicatorLine[] = r.plots.map((pl, n) => ({
        key: `p${n}`,
        kind: pl.style,
        color: pl.color,
        lineWidth: pl.width,
        points: bars.map((b, i) => ({ time: b.time, value: pl.values[i] })),
      }));
      const markers: Marker[] = [];
      for (const sh of r.shapes) {
        bars.forEach((b, i) => {
          if (sh.when[i] && !Number.isNaN(sh.when[i])) markers.push({ time: b.time, position: sh.location, shape: sh.location === "below" ? "arrowUp" : "arrowDown", color: sh.color, text: sh.text });
        });
      }
      if (r.scan) {
        const sc = r.scan;
        bars.forEach((b, i) => {
          if (sc[i] && !Number.isNaN(sc[i]) && !(sc[i - 1] && !Number.isNaN(sc[i - 1]))) markers.push({ time: b.time, position: "below", shape: "circle", color: "#2962ff", text: "Scan" });
        });
      }
      for (const al of r.alerts) {
        bars.forEach((b, i) => {
          if (al.when[i] && !Number.isNaN(al.when[i]) && !(al.when[i - 1] && !Number.isNaN(al.when[i - 1]))) markers.push({ time: b.time, position: "above", shape: "square", color: "#f59e0b", text: "Alert" });
        });
      }
      if (r.strategy) {
        for (const t of backtest(bars, r.strategy).trades) {
          const long = t.side === "long";
          markers.push({ time: t.entryTime, position: long ? "below" : "above", shape: long ? "arrowUp" : "arrowDown", color: long ? ctx.up : ctx.down, text: long ? "Buy" : "Short" });
          if (t.reason !== "open") {
            markers.push({ time: t.exitTime, position: long ? "above" : "below", shape: long ? "arrowDown" : "arrowUp", color: "#64748b", text: `${t.reason === "signal" ? "Exit" : t.reason === "stop" ? "Stop" : "Target"} ${t.pct >= 0 ? "+" : ""}${t.pct.toFixed(1)}%` });
          }
        }
      }
      return { lines, markers };
    },
  });
  return null;
}

export function unregisterScript(id: string): void {
  unregisterIndicator(scriptIndicatorId(id));
}

export const SCRIPT_TEMPLATES: { name: string; code: string }[] = [
  {
    name: "Breakout after good news",
    code: `strategy("Breakout after good news")
// event("good") = a news story of priority 50+ with a positive direction on that bar
// (order win, upgrade, good results, promoter buying…). Also event("order_win"),
// event("ownership"), event("bad"), story_priority().
days = input(10, "News within (bars)")
news = within(event("good"), days)
plotshape(event("good") > 0, "N", "below", "#16a34a")
buy(news and crossover(close, highest(high, 20)[1]))
sell(crossunder(close, ema(close, 20)))
stop(8)
`,
  },
  {
    name: "Weekly trend filter",
    code: `strategy("Weekly trend filter")
// security("W", …) = the value on the last finished week (no repainting)
len = input(10, "Weekly EMA")
wk = security("W", ema(close, len))
plot(wk, "Weekly EMA", "#a855f7", 2)
buy(crossover(close, wk))
sell(crossunder(close, wk))
stop(8)
`,
  },
  {
    name: "EMA cross strategy",
    code: `strategy("EMA cross")
fast = input(9, "Fast")
slow = input(21, "Slow")
f = ema(close, fast)
s = ema(close, slow)
plot(f, "Fast", "#2962ff")
plot(s, "Slow", "#f59e0b")
buy(crossover(f, s))
sell(crossunder(f, s))
stop(8)        // % stop loss
`,
  },
  {
    name: "RSI with levels",
    code: `study("RSI", overlay = false)
len = input(14, "Length")
r = rsi(close, len)
plot(r, "RSI", "#7e57c2")
hline(70)
hline(30)
plotshape(crossover(r, 30), "Up", "below", "#22c55e")
`,
  },
  {
    name: "Volume surge",
    code: `study("Volume surge", overlay = true)
mult = input(2, "Times 50-day average")
surge = volume > sma(volume, 50) * mult and close > close[1]
plotshape(surge, "Vol", "below", "#0ea5e9")
`,
  },
  {
    name: "Breakout to 52-week high",
    code: `strategy("52-week breakout")
hi = highest(high, 252)
plot(hi[1], "52w high", "#64748b")
buy(close > hi[1] and volume > sma(volume, 50) * 1.5)
sell(close < ema(close, 50))
stop(7)
`,
  },
];
