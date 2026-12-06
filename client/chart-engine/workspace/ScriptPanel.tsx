"use client";

/** The script editor and strategy tester, under the charts (like TradingView's Pine
 * editor). Scripts are saved through the Storage plug and appear in the indicator
 * picker under "My scripts".
 *
 * Tester tabs: Results (with Indian trading costs), Optimise, Walk-forward, Monte Carlo,
 * and All stocks (portfolio backtest on the host's server, when the host plugs it in). */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ChartEngine } from "../engine";
import { DEFAULT_COSTS, NO_COSTS, type CostModel } from "../script/costs";
import { getScriptEvents } from "../script/events";
import { lineCol, ScriptError } from "../script/lang";
import type { MarketScriptFeed, PortfolioReport } from "../script/market";
import { checkScript, SCRIPT_TEMPLATES, type SavedScript } from "../script/register";
import { MAX_COMBOS, combos, monteCarlo, optimise, walkForward, type Metric, type OptimiseRow, type ParamRange, type WalkForward } from "../script/research";
import { backtest, runScript, type StrategyReport } from "../script/run";
import { Icon } from "./Icon";
import { newId } from "./model";
import s from "./workspace.module.css";

const pct = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`);
const inr = (v: number | null | undefined) => (v == null ? "—" : `₹${Math.round(v).toLocaleString("en-IN")}`);
const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ").replace(" 00:00", "");

type TesterTab = "results" | "optimise" | "walk" | "monte" | "all";
const COSTS_KEY = "aether.tester.costs";

function loadCosts(): { on: boolean; model: CostModel; capital: number } {
  try {
    const raw = localStorage.getItem(COSTS_KEY);
    if (raw) {
      const v = JSON.parse(raw);
      return { on: v.on !== false, model: { ...DEFAULT_COSTS, ...v.model }, capital: Number(v.capital) || 100_000 };
    }
  } catch {
    /* private window or blocked storage: defaults */
  }
  return { on: true, model: DEFAULT_COSTS, capital: 100_000 };
}

export function ScriptPanel({
  scripts,
  engine,
  symbol,
  marketFeed,
  onSave,
  onDelete,
  onAddToChart,
  onCreateAlert,
  onOpenSymbol,
  onClose,
}: {
  scripts: SavedScript[];
  engine: ChartEngine | null;
  symbol: string | null;
  /** Host plug for whole-market runs (portfolio backtest). Optional. */
  marketFeed?: MarketScriptFeed;
  onSave(script: SavedScript): void;
  onDelete(id: string): void;
  onAddToChart(id: string): void;
  /** Save the script's alert() lines as an alert: on these symbols, or all stocks (null). */
  onCreateAlert?(script: SavedScript, symbols: string[] | null): void;
  onOpenSymbol?(symbol: string): void;
  onClose(): void;
}) {
  const [currentId, setCurrentId] = useState<string | null>(scripts[0]?.id ?? null);
  const current = scripts.find((x) => x.id === currentId) ?? null;
  const [draft, setDraft] = useState<{ name: string; code: string }>(() => ({ name: current?.name ?? "", code: current?.code ?? SCRIPT_TEMPLATES[0].code }));
  const [tab, setTab] = useState<"editor" | "tester">("editor");
  const [ttab, setTtab] = useState<TesterTab>("results");
  const [report, setReport] = useState<StrategyReport | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [costs, setCosts] = useState(loadCosts);
  const gutterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (current) setDraft({ name: current.name, code: current.code });
    // Switch drafts only when another script is picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId]);

  useEffect(() => {
    try {
      localStorage.setItem(COSTS_KEY, JSON.stringify(costs));
    } catch {
      /* not saved: fine */
    }
  }, [costs]);

  const check = useMemo(() => {
    try {
      const { meta, ast } = checkScript(draft.code);
      return { ok: true as const, meta, ast };
    } catch (e) {
      const pos = e instanceof ScriptError ? lineCol(draft.code, e.pos) : null;
      return { ok: false as const, message: e instanceof Error ? e.message : String(e), line: pos?.line ?? null, col: pos?.col ?? null };
    }
  }, [draft.code]);

  const dirty = !current || current.code !== draft.code || current.name !== draft.name;
  const lineCount = draft.code.split("\n").length;
  const btOpts = useMemo(() => ({ costs: costs.on ? costs.model : NO_COSTS, capital: costs.capital }), [costs]);

  function save(): SavedScript {
    const script: SavedScript = { id: current?.id ?? newId("s"), name: draft.name.trim() || (check.ok ? check.meta.title : "Script"), code: draft.code, updatedAt: Date.now() };
    onSave(script);
    setCurrentId(script.id);
    return script;
  }

  function runTest(next: TesterTab = "results") {
    setTab("tester");
    setTtab(next);
    setTestError(null);
    const bars = engine?.getBars() ?? [];
    if (!bars.length) return setTestError("Open a chart first.");
    try {
      const r = runScript(draft.code, bars, {}, { events: getScriptEvents(engine?.getState().symbol) });
      if (!r.strategy) return setTestError("This script has no buy() / sell() / short() / cover() — add them to test a strategy.");
      setReport(backtest(bars, r.strategy, btOpts));
    } catch (e) {
      setTestError(e instanceof Error ? e.message : String(e));
    }
  }

  // Re-run the results when the cost settings change.
  useEffect(() => {
    if (tab === "tester" && report) runTest(ttab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [btOpts]);

  const hasAlerts = check.ok && (check.meta.alerts.length > 0 || check.meta.scan != null);

  return (
    <div className={s.drawer}>
      <div className={s.drawerList}>
        <div className={s.menuTitle}>My scripts</div>
        {scripts.map((x) => (
          <button key={x.id} type="button" className={`${s.menuItem} ${x.id === currentId ? s.menuItemActive : ""}`} onClick={() => setCurrentId(x.id)}>
            {x.name}
          </button>
        ))}
        <div className={s.menuTitle}>New from template</div>
        {SCRIPT_TEMPLATES.map((t) => (
          <button
            key={t.name}
            type="button"
            className={s.menuItem}
            onClick={() => {
              setCurrentId(null);
              setDraft({ name: t.name, code: t.code });
              setTab("editor");
            }}
          >
            + {t.name}
          </button>
        ))}
        <button
          type="button"
          className={s.menuItem}
          onClick={() => {
            setCurrentId(null);
            setDraft({ name: "", code: `study("My script", overlay = true)\nplot(sma(close, 20), "SMA 20")\n` });
            setTab("editor");
          }}
        >
          + Blank
        </button>
      </div>

      <div className={s.drawerMain}>
        <div className={s.drawerHead}>
          <input className={s.input} style={{ width: 200, height: 26 }} placeholder="Script name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <button type="button" className={`${s.btn} ${s.btnSmall} ${tab === "editor" ? s.btnOn : ""}`} onClick={() => setTab("editor")}>
            Editor
          </button>
          <button type="button" className={`${s.btn} ${s.btnSmall} ${tab === "tester" ? s.btnOn : ""}`} onClick={() => runTest(ttab)}>
            Strategy tester
          </button>
          <span style={{ flex: 1 }} />
          <span className={check.ok ? s.up : s.down} style={{ fontSize: 12 }}>
            {check.ok
              ? `✓ ${check.meta.inputs.length} input${check.meta.inputs.length === 1 ? "" : "s"} · ${check.meta.plots.length} plot${check.meta.plots.length === 1 ? "" : "s"}${check.meta.strategy ? " · strategy" : ""}${check.meta.alerts.length ? ` · ${check.meta.alerts.length} alert` : ""}`
              : `Line ${check.line ?? "?"}: ${check.message}`}
          </span>
          {hasAlerts && onCreateAlert && (
            <>
              <button type="button" className={`${s.btn} ${s.btnSmall}`} disabled={!symbol} title="Check alert() on this stock after every close (and on the chart while it is open)" onClick={() => onCreateAlert(dirty ? save() : current!, symbol ? [symbol] : [])}>
                <Icon name="bell" size={14} /> Alert on {symbol ?? "—"}
              </button>
              <button type="button" className={`${s.btn} ${s.btnSmall}`} title="Check alert() and new scan() matches on every liquid stock after the close" onClick={() => onCreateAlert(dirty ? save() : current!, null)}>
                All stocks
              </button>
            </>
          )}
          <button type="button" className={`${s.btn} ${s.btnSmall}`} disabled={!check.ok || !dirty} onClick={save} title="Save (⌘S)">
            <Icon name="save" size={14} /> Save
          </button>
          <button
            type="button"
            className={`${s.btn} ${s.btnSmall} ${s.btnPrimary}`}
            disabled={!check.ok}
            onClick={() => {
              const sc = dirty ? save() : current!;
              onAddToChart(sc.id);
            }}
          >
            Add to chart
          </button>
          {current && (
            <button type="button" className={`${s.btn} ${s.btnSmall}`} title="Delete script" onClick={() => (onDelete(current.id), setCurrentId(null))}>
              <Icon name="trash" size={14} />
            </button>
          )}
          <button type="button" className={`${s.btn} ${s.btnSmall}`} title="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        {tab === "editor" ? (
          <div className={s.editorWrap}>
            <div className={s.gutter} ref={gutterRef}>
              {Array.from({ length: lineCount }, (_, i) => (
                <div key={i} className={!check.ok && check.line === i + 1 ? s.down : ""}>
                  {i + 1}
                </div>
              ))}
            </div>
            <textarea
              className={s.editor}
              spellCheck={false}
              value={draft.code}
              onScroll={(e) => gutterRef.current && (gutterRef.current.scrollTop = e.currentTarget.scrollTop)}
              onChange={(e) => setDraft({ ...draft, code: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Tab") {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const { selectionStart: a, selectionEnd: b } = el;
                  const code = draft.code.slice(0, a) + "  " + draft.code.slice(b);
                  setDraft({ ...draft, code });
                  requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
                } else if ((e.metaKey || e.ctrlKey) && e.key === "s") {
                  e.preventDefault();
                  if (check.ok) save();
                }
              }}
              aria-label="Script code"
            />
            <div className={s.editorHelp}>
              <b>Language</b>
              <div>Series: open high low close volume hl2 hlc3 ohlc4 bar_index · x[1] = previous bar</div>
              <div>Math: sma ema wma rma stdev highest lowest sum rsi atr tr change roc crossover crossunder barssince within nz max min abs round</div>
              <div>Timeframes: security(&quot;W&quot;, expr) · security(&quot;M&quot;, expr): weekly / monthly value, last finished bar</div>
              <div>Output: study(title, overlay) · input(default, title) · plot(x, title, color, width, style) · hline(v) · plotshape(cond, text, "above"/"below", color)</div>
              <div>Strategy: buy(cond) sell(cond) short(cond) cover(cond) stop(%) target(%) rank(x) — fills at the next bar&apos;s open</div>
              <div>Market: scan(cond) · column(x, &quot;Title&quot;) · alert(cond, &quot;text&quot;) — used by the formula scanner and alerts</div>
            </div>
          </div>
        ) : (
          <div className={s.tester}>
            <CostsRow costs={costs} onChange={setCosts} />
            <div style={{ display: "flex", gap: 4, padding: "4px 2px 8px", flexWrap: "wrap" }}>
              {(
                [
                  ["results", "Results"],
                  ["optimise", "Optimise"],
                  ["walk", "Walk-forward"],
                  ["monte", "Monte Carlo"],
                  ...(marketFeed ? [["all", "All stocks"]] : []),
                ] as [TesterTab, string][]
              ).map(([k, label]) => (
                <button key={k} type="button" className={`${s.btn} ${s.btnSmall} ${ttab === k ? s.btnOn : ""}`} onClick={() => setTtab(k)}>
                  {label}
                </button>
              ))}
            </div>
            {testError && <div className={s.empty}>{testError}</div>}
            {!testError && ttab === "results" && report && <Results report={report} engine={engine} symbol={symbol} costsOn={costs.on} />}
            {!testError && check.ok && (ttab === "optimise" || ttab === "walk") && (
              <Research mode={ttab} engine={engine} ast={check.ast} inputs={check.meta.inputs} opts={btOpts} />
            )}
            {!testError && ttab === "monte" && report && <Monte report={report} />}
            {ttab === "all" && marketFeed && <AllStocks feed={marketFeed} code={draft.code} costs={costs.on ? costs.model : NO_COSTS} onOpenSymbol={onOpenSymbol} />}
          </div>
        )}
      </div>
    </div>
  );
}

// ---- pieces -------------------------------------------------------------------------

function CostsRow({ costs, onChange }: { costs: ReturnType<typeof loadCosts>; onChange(c: ReturnType<typeof loadCosts>): void }) {
  const m = costs.model;
  const set = (patch: Partial<CostModel>) => onChange({ ...costs, model: { ...m, ...patch } });
  const num = (v: string, fallback: number) => (Number.isFinite(Number(v)) && v !== "" ? Number(v) : fallback);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12, padding: "2px 2px 4px" }}>
      <label style={{ display: "flex", gap: 4, alignItems: "center" }}>
        <input type="checkbox" checked={costs.on} onChange={(e) => onChange({ ...costs, on: e.target.checked })} /> Indian costs
      </label>
      {costs.on && (
        <>
          <select className={s.input} style={{ height: 24 }} value={m.product} onChange={(e) => set({ product: e.target.value as CostModel["product"] })}>
            <option value="delivery">Delivery</option>
            <option value="intraday">Intraday</option>
          </select>
          <label title="Brokerage per order in ₹ (0 for most discount brokers on delivery)">
            Brokerage ₹ <input className={s.input} style={{ width: 52, height: 24 }} value={m.brokerageFlat} onChange={(e) => set({ brokerageFlat: num(e.target.value, 0) })} />
          </label>
          <label title="Brokerage as % of order value, capped per order">
            or % <input className={s.input} style={{ width: 52, height: 24 }} value={m.brokeragePct} onChange={(e) => set({ brokeragePct: num(e.target.value, 0) })} />
          </label>
          <label title="Worse fill on every order">
            Slippage % <input className={s.input} style={{ width: 52, height: 24 }} value={m.slippagePct} onChange={(e) => set({ slippagePct: num(e.target.value, 0) })} />
          </label>
        </>
      )}
      <label title="Starting capital (flat charges depend on it)">
        Capital ₹ <input className={s.input} style={{ width: 90, height: 24 }} value={costs.capital} onChange={(e) => onChange({ ...costs, capital: Math.max(1000, num(e.target.value, 100_000)) })} />
      </label>
      {costs.on && <span className={s.muted}>STT, exchange, SEBI, stamp duty, GST and DP charge included (2025 rates).</span>}
    </div>
  );
}

function Stats({ items }: { items: [string, string, boolean | null][] }) {
  return (
    <>
      {items.map(([k, v, good]) => (
        <div key={k} className={s.stat}>
          <span className={s.muted}>{k}</span>
          <b className={good == null ? "" : good ? s.up : s.down}>{v}</b>
        </div>
      ))}
    </>
  );
}

function Spark({ series, extra }: { series: number[]; extra?: number[] }) {
  const all = [...series, ...(extra ?? [])].filter(Number.isFinite);
  if (series.length < 2 || !all.length) return null;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const path = (vals: number[]) => vals.map((v, i) => `${i === 0 ? "M" : "L"}${((i / (vals.length - 1)) * 600).toFixed(1)} ${(60 - ((v - min) / span) * 56 - 2).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 600 60" preserveAspectRatio="none" style={{ width: "100%", height: 48 }}>
      {extra && extra.length > 1 && <path d={path(extra)} fill="none" stroke="var(--ce-muted)" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
      <path d={path(series)} fill="none" stroke="var(--ce-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Results({ report, engine, symbol, costsOn }: { report: StrategyReport; engine: ChartEngine | null; symbol: string | null; costsOn: boolean }) {
  return (
    <>
      <div className={s.statGrid}>
        <Stats
          items={[
            [costsOn ? "Net return (after costs)" : "Net return", pct(report.totalPct), report.totalPct >= 0],
            ...(costsOn ? ([["Before costs", pct(report.grossTotalPct), report.grossTotalPct >= 0], ["Charges paid", inr(report.chargesTotal), null]] as [string, string, boolean | null][]) : []),
            ["Buy and hold", pct(report.buyHoldPct), report.buyHoldPct >= 0],
            ["Trades", String(report.trades.length), null],
            ["Win rate", `${report.winRate.toFixed(1)}%`, null],
            ["Profit factor", Number.isFinite(report.profitFactor) ? report.profitFactor.toFixed(2) : "∞", null],
            ["Max drawdown", `-${report.maxDrawdownPct.toFixed(2)}%`, false],
            ["Average trade", pct(report.avgTradePct), report.avgTradePct >= 0],
          ]}
        />
        <div className={s.stat} style={{ gridColumn: "span 2" }}>
          <span className={s.muted}>
            Equity · {symbol} · {engine?.getState().interval}
          </span>
          <Spark series={report.equity.map((p) => p.value)} />
        </div>
      </div>
      <div className={s.tradeTable}>
        <div className={s.tradeRow} style={{ fontWeight: 650 }}>
          <span>#</span>
          <span>Side</span>
          <span>Entry</span>
          <span>Exit</span>
          <span>Bars</span>
          <span>Exit by</span>
          <span style={{ textAlign: "right" }}>Return</span>
        </div>
        {[...report.trades].reverse().map((t, i) => (
          <div key={i} className={s.tradeRow} style={{ cursor: "pointer" }} onClick={() => engine?.goToTime(t.entryTime)} title={costsOn ? `Before costs ${pct(t.grossPct)} · charges ${inr(t.charges)}` : undefined}>
            <span>{report.trades.length - i}</span>
            <span>{t.side}</span>
            <span>
              {day(t.entryTime)} @ {t.entryPrice.toFixed(2)}
            </span>
            <span>
              {day(t.exitTime)} @ {t.exitPrice.toFixed(2)}
            </span>
            <span>{t.bars}</span>
            <span>{t.reason}</span>
            <span style={{ textAlign: "right" }} className={t.pct >= 0 ? s.up : s.down}>
              {pct(t.pct)}
            </span>
          </div>
        ))}
      </div>
      <Note>
        On the bars loaded in the active chart. All capital per trade; signals fill at the next bar&apos;s open; a gap through a stop fills at the open.{" "}
        {costsOn ? "Costs and slippage included." : "No costs."} Past results don&apos;t promise future ones.
      </Note>
    </>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className={s.muted} style={{ fontSize: 11, padding: "6px 2px" }}>
      {children}
    </div>
  );
}

const METRICS: { value: Metric; label: string }[] = [
  { value: "net", label: "Net return" },
  { value: "returnOverDd", label: "Return ÷ drawdown" },
  { value: "profitFactor", label: "Profit factor" },
  { value: "winRate", label: "Win rate" },
];

function Research({
  mode,
  engine,
  ast,
  inputs,
  opts,
}: {
  mode: "optimise" | "walk";
  engine: ChartEngine | null;
  ast: ReturnType<typeof checkScript>["ast"];
  inputs: { key: string; title: string; default: number | boolean | string }[];
  opts: { costs: CostModel; capital: number };
}) {
  const numeric = inputs.filter((i) => typeof i.default === "number");
  const [ranges, setRanges] = useState<Record<string, ParamRange & { on: boolean }>>(() =>
    Object.fromEntries(
      numeric.map((i, n) => {
        const d = i.default as number;
        const step = Number.isInteger(d) ? Math.max(1, Math.round(d / 5)) : Math.max(0.1, Math.round(d * 20) / 100);
        return [i.key, { key: i.key, from: Math.max(Number.isInteger(d) ? 1 : 0, d - 2 * step), to: d + 2 * step, step, on: n < 2 }];
      })
    )
  );
  const [metric, setMetric] = useState<Metric>("returnOverDd");
  const [folds, setFolds] = useState(5);
  const [busy, setBusy] = useState<string | null>(null);
  const [rows, setRows] = useState<OptimiseRow[] | null>(null);
  const [wf, setWf] = useState<WalkForward | null>(null);
  const active = Object.values(ranges).filter((r) => r.on);
  const count = combos(active).length;

  async function run() {
    const bars = engine?.getBars() ?? [];
    if (!bars.length || !active.length) return;
    setBusy("0%");
    const progress = (d: number, t: number) => setBusy(`${Math.round((d / t) * 100)}%`);
    try {
      const env = { events: getScriptEvents(engine?.getState().symbol) };
      if (mode === "optimise") setRows(await optimise(ast, bars, active, metric, opts, progress, env));
      else setWf(await walkForward(ast, bars, active, metric, opts, folds, 0.5, progress, env));
    } finally {
      setBusy(null);
    }
  }

  if (!numeric.length) return <div className={s.empty}>Add number inputs to the script, e.g. len = input(20, &quot;Length&quot;), to try different settings.</div>;
  const bars = engine?.getBars() ?? [];
  const dateOf = (i: number) => (bars[Math.min(i, bars.length - 1)] ? day(bars[Math.min(i, bars.length - 1)].time) : "—");

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
        {numeric.map((i) => {
          const r = ranges[i.key];
          const set = (patch: Partial<ParamRange & { on: boolean }>) => setRanges({ ...ranges, [i.key]: { ...r, ...patch } });
          return (
            <div key={i.key} style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <label style={{ width: 160, display: "flex", gap: 4 }}>
                <input type="checkbox" checked={r.on} onChange={(e) => set({ on: e.target.checked })} /> {i.title}
              </label>
              from <input className={s.input} style={{ width: 60, height: 24 }} value={r.from} onChange={(e) => set({ from: Number(e.target.value) })} />
              to <input className={s.input} style={{ width: 60, height: 24 }} value={r.to} onChange={(e) => set({ to: Number(e.target.value) })} />
              step <input className={s.input} style={{ width: 50, height: 24 }} value={r.step} onChange={(e) => set({ step: Number(e.target.value) })} />
            </div>
          );
        })}
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          Best by
          <select className={s.input} style={{ height: 24 }} value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            {METRICS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          {mode === "walk" && (
            <>
              windows
              <select className={s.input} style={{ height: 24 }} value={folds} onChange={(e) => setFolds(Number(e.target.value))}>
                {[3, 4, 5, 6, 8].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </>
          )}
          <span className={count > MAX_COMBOS ? s.down : s.muted}>
            {count > MAX_COMBOS ? `Too many: ${MAX_COMBOS} max` : `${count} combination${count === 1 ? "" : "s"}`}
          </span>
          <button type="button" className={`${s.btn} ${s.btnSmall} ${s.btnPrimary}`} disabled={!!busy || !count || count > MAX_COMBOS} onClick={() => void run()}>
            {busy ? `Running ${busy}` : mode === "optimise" ? "Run optimiser" : "Run walk-forward"}
          </button>
        </div>
      </div>

      {mode === "optimise" && rows && (
        <>
          <div className={s.tradeTable}>
            <div className={s.tradeRow} style={{ fontWeight: 650, gridTemplateColumns: "2fr repeat(5, 1fr)" }}>
              <span>Settings</span>
              <span>Net</span>
              <span>Trades</span>
              <span>Win</span>
              <span>PF</span>
              <span>Max DD</span>
            </div>
            {rows.slice(0, 50).map((r, i) => (
              <div key={i} className={s.tradeRow} style={{ gridTemplateColumns: "2fr repeat(5, 1fr)" }}>
                <span>{Object.entries(r.values).map(([k, v]) => `${inputs.find((x) => x.key === k)?.title ?? k} ${v}`).join(" · ")}</span>
                <span className={r.report.totalPct >= 0 ? s.up : s.down}>{pct(r.report.totalPct)}</span>
                <span>{r.report.trades.length}</span>
                <span>{r.report.winRate.toFixed(0)}%</span>
                <span>{Number.isFinite(r.report.profitFactor) ? r.report.profitFactor.toFixed(2) : "∞"}</span>
                <span>-{r.report.maxDrawdownPct.toFixed(1)}%</span>
              </div>
            ))}
          </div>
          <Note>
            The best row is fitted to this history, so expect less in future. Prefer settings whose neighbours also do well (a broad hill, not a lone spike), and check them
            with Walk-forward.
          </Note>
        </>
      )}

      {mode === "walk" && wf && (
        <>
          <div className={s.statGrid}>
            <Stats
              items={[
                ["Out-of-sample total", pct(wf.outPct), wf.outPct >= 0],
                ["Avg in-sample per window", pct(wf.inPctAvg), wf.inPctAvg >= 0],
                ["Avg out-of-sample per window", pct(wf.outPctAvg), wf.outPctAvg >= 0],
                ["Kept on unseen data", wf.inPctAvg > 0 ? `${Math.round((wf.outPctAvg / wf.inPctAvg) * 100)}%` : "—", wf.inPctAvg > 0 ? wf.outPctAvg / wf.inPctAvg >= 0.5 : null],
              ]}
            />
          </div>
          <div className={s.tradeTable}>
            <div className={s.tradeRow} style={{ fontWeight: 650, gridTemplateColumns: "1.4fr 1.4fr 1.6fr 1fr 1fr 0.6fr" }}>
              <span>Trained on</span>
              <span>Tested on</span>
              <span>Best settings</span>
              <span>In-sample</span>
              <span>Unseen</span>
              <span>Trades</span>
            </div>
            {wf.folds.map((f, i) => (
              <div key={i} className={s.tradeRow} style={{ gridTemplateColumns: "1.4fr 1.4fr 1.6fr 1fr 1fr 0.6fr" }}>
                <span>
                  {dateOf(f.trainFrom)} → {dateOf(f.trainTo - 1)}
                </span>
                <span>
                  {dateOf(f.testFrom)} → {dateOf(f.testTo - 1)}
                </span>
                <span>{Object.entries(f.best).map(([k, v]) => `${inputs.find((x) => x.key === k)?.title ?? k} ${v}`).join(" · ")}</span>
                <span className={f.inSamplePct >= 0 ? s.up : s.down}>{pct(f.inSamplePct)}</span>
                <span className={f.outSamplePct >= 0 ? s.up : s.down}>{pct(f.outSamplePct)}</span>
                <span>{f.outTrades}</span>
              </div>
            ))}
          </div>
          <Note>
            Each window picks the best settings on the bars before it, then trades the next stretch it never saw. If unseen results keep less than about half of the in-sample
            results, the strategy is probably fitted to the past. Load more history on the chart for more windows.
          </Note>
        </>
      )}
    </div>
  );
}

function Monte({ report }: { report: StrategyReport }) {
  const mc = useMemo(() => monteCarlo(report.trades.filter((t) => t.reason !== "open").map((t) => t.pct)), [report]);
  if (!mc) return <div className={s.empty}>Needs at least 5 closed trades.</div>;
  return (
    <>
      <div className={s.statGrid}>
        <Stats
          items={[
            ["Typical result (median)", pct(mc.finalPct.p50), mc.finalPct.p50 >= 0],
            ["Bad luck (5% of runs)", pct(mc.finalPct.p5), mc.finalPct.p5 >= 0],
            ["Good luck (95%)", pct(mc.finalPct.p95), mc.finalPct.p95 >= 0],
            ["Chance of a loss", `${mc.lossChance.toFixed(0)}%`, mc.lossChance < 20],
            ["Typical max drawdown", `-${mc.maxDdPct.p50.toFixed(1)}%`, false],
            ["Bad-luck drawdown (95%)", `-${mc.maxDdPct.p95.toFixed(1)}%`, false],
            ["Worst seen", `-${mc.maxDdPct.worst.toFixed(1)}%`, false],
            ["Tested drawdown", `-${report.maxDrawdownPct.toFixed(1)}%`, false],
          ]}
        />
      </div>
      <Note>
        {mc.runs.toLocaleString("en-IN")} runs, each drawing the same number of trades at random from this strategy&apos;s results. Plan your position size for the bad-luck drawdown,
        not the one the backtest happened to show.
      </Note>
    </>
  );
}

function AllStocks({ feed, code, costs, onOpenSymbol }: { feed: MarketScriptFeed; code: string; costs: CostModel; onOpenSymbol?(s: string): void }) {
  const [form, setForm] = useState({ years: 3, capital: 1_000_000, maxPositions: 10, minRs: 0 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [r, setR] = useState<PortfolioReport | null>(null);

  async function run() {
    setBusy(true);
    setErr(null);
    try {
      setR(await feed.portfolio({ code, sessions: Math.round(form.years * 250), capital: form.capital, maxPositions: form.maxPositions, minRs: form.minRs, costs }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const n = (k: keyof typeof form, w = 60) => (
    <input className={s.input} style={{ width: w, height: 24 }} value={form[k]} onChange={(e) => setForm({ ...form, [k]: Number(e.target.value) || 0 })} />
  );

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12 }}>
        Years {n("years", 40)} Capital ₹ {n("capital", 90)} Max positions {n("maxPositions", 40)} Min RS {n("minRs", 40)}
        <button type="button" className={`${s.btn} ${s.btnSmall} ${s.btnPrimary}`} disabled={busy} onClick={() => void run()}>
          {busy ? "Running…" : "Test on all stocks"}
        </button>
      </div>
      {err && <div className={s.down}>{err}</div>}
      {r && (
        <>
          <div className={s.statGrid}>
            <Stats
              items={[
                ["Total return", pct(r.total_pct), (r.total_pct ?? 0) >= 0],
                ["Per year (CAGR)", pct(r.cagr_pct), (r.cagr_pct ?? 0) >= 0],
                [r.bench_name, pct(r.bench_pct), (r.bench_pct ?? 0) >= 0],
                ["Max drawdown", `-${(r.max_drawdown_pct ?? 0).toFixed(1)}%`, false],
                ["Trades", `${r.trades}${r.open_positions ? ` + ${r.open_positions} open` : ""}`, null],
                ["Win rate", r.win_rate == null ? "—" : `${r.win_rate}%`, null],
                ["Profit factor", r.profit_factor == null ? "—" : r.profit_factor.toFixed(2), null],
                ["Avg trade / days held", `${pct(r.avg_trade_pct)} / ${r.avg_days ?? "—"}`, null],
                ["Time invested", r.exposure_pct == null ? "—" : `${r.exposure_pct}%`, null],
                ["Charges paid", inr(r.charges), null],
              ]}
            />
            <div className={s.stat} style={{ gridColumn: "span 2" }}>
              <span className={s.muted}>
                Equity {r.from} → {r.to} · dashed: {r.bench_name}
              </span>
              <Spark series={r.equity.map((p) => p.value ?? NaN)} extra={r.bench.map((p) => p.value ?? NaN)} />
            </div>
          </div>
          <div className={s.tradeTable}>
            <div className={s.tradeRow} style={{ fontWeight: 650, gridTemplateColumns: "1fr 1.2fr 1.2fr 0.6fr 0.7fr 0.8fr" }}>
              <span>Stock</span>
              <span>Entry</span>
              <span>Exit</span>
              <span>Days</span>
              <span>Exit by</span>
              <span style={{ textAlign: "right" }}>Return</span>
            </div>
            {r.trade_list.slice(0, 200).map((t, i) => (
              <div key={i} className={s.tradeRow} style={{ gridTemplateColumns: "1fr 1.2fr 1.2fr 0.6fr 0.7fr 0.8fr", cursor: onOpenSymbol ? "pointer" : undefined }} onClick={() => onOpenSymbol?.(t.symbol)}>
                <span style={{ fontWeight: 600 }}>{t.symbol}</span>
                <span>
                  {t.entry_date} @ {t.entry}
                </span>
                <span>{t.exit_date ? `${t.exit_date} @ ${t.exit}` : `open (${t.exit})`}</span>
                <span>{t.days}</span>
                <span>{t.reason}</span>
                <span style={{ textAlign: "right" }} className={(t.pct ?? 0) >= 0 ? s.up : s.down}>
                  {pct(t.pct)}
                </span>
              </div>
            ))}
          </div>
          <Note>
            {r.rule} {r.note}
          </Note>
        </>
      )}
      {!r && !err && <Note>Runs this script&apos;s buy/sell/stop/target on every liquid stock at once, on daily bars, with a limited number of positions and the costs above. Add rank(x) to choose which signals win when there are more than free slots (default: strongest 20-day return).</Note>}
    </div>
  );
}
