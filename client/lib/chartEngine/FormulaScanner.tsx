"use client";

/** Formula scanner (Chartink-style) inside the chart workspace's Screener tab.
 *
 * A scan is an AetherScript: scan(condition) picks the stocks, column(value, "Title")
 * adds columns (a script with only columns is an exploration of every stock). The
 * builder writes the script for you; the code stays editable. It runs on every liquid
 * stock on the server (server/app/application/services/script/market.py):
 *  - on today, or on any past date (with what happened next)
 *  - "Test": every past match, bought at the next open, 5/20/60 sessions later
 *  - saved scans can notify you about new matches after each close */

import { useAuth } from "@clerk/nextjs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WorkspaceTabContext } from "@/chart-engine";
import { scriptPost } from "./aetherMarketFeed";

interface LibScan {
  id: string;
  group: string;
  name: string;
  code: string;
}
interface SavedScan {
  id: string;
  name: string;
  code: string;
  notify: boolean;
  lastRun?: string;
  lastHits?: number;
  error?: string;
}
interface ScanRow {
  symbol: string;
  name: string;
  sector: string | null;
  industry: string | null;
  rs: number | null;
  close: number | null;
  chg_pct: number | null;
  new: boolean | null;
  columns: (number | null)[];
  after?: Record<string, number | null>;
}
interface ScanResult {
  asof: string;
  latest: string;
  title: string;
  universe: number;
  matches: number;
  columns: string[];
  exploration: boolean;
  rows: ScanRow[];
  after: Record<string, { avg: number | null; win_pct: number | null; bench: number | null }> | null;
  bench_name: string;
  note: string | null;
}
interface TestResult {
  from: string;
  to: string;
  universe: number;
  signals: number;
  horizons: Record<string, { trades: number; avg: number | null; median: number | null; win_pct: number | null; best: number | null; worst: number | null; all_stocks_avg: number | null }>;
  by_year: { year: number; trades: number; avg_20d: number | null; win_pct: number | null }[];
  per_day: { date: string; count: number }[];
  recent: { symbol: string; date: string; close: number | null; after_20d: number | null }[];
  rule: string;
  note: string;
}

const CODE_KEY = "aether-formula-code";
const STORE_KEY = "chart.scans";

// ---- builder ------------------------------------------------------------------------

type Ind = { id: string; label: string; len?: number; expr: (n: number) => string };
const INDICATORS: Ind[] = [
  { id: "close", label: "Close", expr: () => "close" },
  { id: "open", label: "Open", expr: () => "open" },
  { id: "high", label: "High", expr: () => "high" },
  { id: "low", label: "Low", expr: () => "low" },
  { id: "volume", label: "Volume", expr: () => "volume" },
  { id: "sma", label: "SMA (close)", len: 50, expr: (n) => `sma(close, ${n})` },
  { id: "ema", label: "EMA (close)", len: 21, expr: (n) => `ema(close, ${n})` },
  { id: "rsi", label: "RSI", len: 14, expr: (n) => `rsi(close, ${n})` },
  { id: "hi", label: "Highest high", len: 252, expr: (n) => `highest(high, ${n})` },
  { id: "lo", label: "Lowest low", len: 252, expr: (n) => `lowest(low, ${n})` },
  { id: "volavg", label: "Average volume", len: 50, expr: (n) => `sma(volume, ${n})` },
  { id: "roc", label: "Return % over N", len: 21, expr: (n) => `roc(close, ${n})` },
  { id: "atrp", label: "ATR % of price", len: 14, expr: (n) => `atr(${n}) / close * 100` },
  { id: "chg", label: "Day change %", expr: () => "(close / close[1] - 1) * 100" },
];
const OPS = [
  { id: ">", label: ">" },
  { id: "<", label: "<" },
  { id: ">=", label: "≥" },
  { id: "<=", label: "≤" },
  { id: "xup", label: "crosses above" },
  { id: "xdn", label: "crosses below" },
];
type Side = { kind: "ind"; ind: string; len: number; tf: "D" | "W" | "M"; ago: number; mult: number } | { kind: "num"; value: number };

function sideExpr(s: Side): string {
  if (s.kind === "num") return String(s.value);
  const ind = INDICATORS.find((i) => i.id === s.ind) ?? INDICATORS[0];
  let e = ind.expr(s.len);
  if (s.tf !== "D") e = `security("${s.tf}", ${e})`;
  if (s.ago > 0) e = /^[a-z_]+$/.test(e) ? `${e}[${s.ago}]` : `(${e})[${s.ago}]`;
  if (s.mult !== 1) e = `${e} * ${s.mult}`;
  return e;
}

function clauseExpr(a: Side, op: string, b: Side, within: number): string {
  const l = sideExpr(a);
  const r = sideExpr(b);
  let e = op === "xup" ? `crossover(${l}, ${r})` : op === "xdn" ? `crossunder(${l}, ${r})` : `${l} ${op} ${r}`;
  if (within > 1) e = `within(${e}, ${within})`;
  return e;
}

/** Add a condition to the script's scan(...) line (or create one). */
export function addCondition(code: string, expr: string): string {
  const lines = code.split("\n");
  const i = lines.findIndex((l) => /^\s*scan\(/.test(l) && /\)\s*(\/\/.*)?$/.test(l));
  if (i < 0) {
    const at = lines.findIndex((l) => /^\s*study\(/.test(l));
    lines.splice(at + 1, 0, `scan(${expr})`);
    return lines.join("\n");
  }
  lines[i] = lines[i].replace(/\)\s*(\/\/.*)?$/, (_m, c) => ` and ${expr})${c ? " " + c : ""}`);
  return lines.join("\n");
}

const pct = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`);
const num = (v: number | null | undefined) => (v == null ? "—" : Math.abs(v) >= 1000 ? v.toLocaleString("en-IN", { maximumFractionDigits: 0 }) : v.toFixed(2));

export function FormulaScanner({ ctx }: { ctx: WorkspaceTabContext }) {
  const { getToken, isSignedIn } = useAuth();
  const [library, setLibrary] = useState<LibScan[]>([]);
  const [saved, setSaved] = useState<SavedScan[]>([]);
  const [code, setCode] = useState<string>(() => {
    try {
      return localStorage.getItem(CODE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [name, setName] = useState("");
  const [asOf, setAsOf] = useState("");
  const [minRs, setMinRs] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<ScanResult | null>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [view, setView] = useState<"results" | "test">("results");
  const [builder, setBuilder] = useState(false);
  const [sortCol, setSortCol] = useState<number | "rs" | "chg">(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void fetch("/api/v1/script/library", { cache: "force-cache" })
      .then((r) => r.json())
      .then((d: { scans: LibScan[] }) => {
        setLibrary(d.scans);
        setCode((c) => c || d.scans[0]?.code || "");
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CODE_KEY, code);
    } catch {
      /* not kept */
    }
  }, [code]);

  // Saved scans live in the user's store (the server reads them to send new-match alerts).
  const store = useCallback(
    async (value?: SavedScan[]) => {
      const token = isSignedIn ? await getToken() : null;
      if (!token) {
        if (value) localStorage.setItem("aether-formula-saved", JSON.stringify(value));
        else setSaved(JSON.parse(localStorage.getItem("aether-formula-saved") ?? "[]"));
        return;
      }
      const r = await fetch(`/api/v1/me/store/${STORE_KEY}`, {
        method: value ? "PUT" : "GET",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: value ? JSON.stringify({ value }) : undefined,
        cache: "no-store",
      });
      if (!value && r.ok) setSaved(((await r.json()).value as SavedScan[] | null) ?? []);
    },
    [getToken, isSignedIn]
  );
  useEffect(() => {
    void store().catch(() => undefined);
  }, [store]);
  const saveList = (next: SavedScan[]) => {
    setSaved(next);
    void store(next).catch(() => setErr("Could not save the scan"));
  };

  async function run() {
    setBusy("Scanning…");
    setErr(null);
    setView("results");
    try {
      setRes(await scriptPost<ScanResult>("scan", { code, as_of: asOf || null, min_rs: minRs, limit: 1000 }));
      setSortCol(0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function runTest() {
    setBusy("Testing on 2 years…");
    setErr(null);
    setView("test");
    try {
      setTest(await scriptPost<TestResult>("test", { code, sessions: 500, min_rs: minRs }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const rows = useMemo(() => {
    if (!res) return [];
    const r = [...res.rows];
    const key = (x: ScanRow) => (sortCol === "rs" ? x.rs : sortCol === "chg" ? x.chg_pct : x.columns[sortCol]) ?? -Infinity;
    return r.sort((a, b) => (key(b) as number) - (key(a) as number));
  }, [res, sortCol]);
  const idx = rows.findIndex((r) => r.symbol === ctx.activeSymbol);
  const step = (d: number) => {
    if (!rows.length) return;
    const next = rows[Math.max(0, Math.min(rows.length - 1, (idx < 0 ? -1 : idx) + d))];
    ctx.openSymbol(next.symbol);
    listRef.current?.querySelector(`[data-sym="${next.symbol}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const groups = [...new Set(library.map((l) => l.group))];
  const current = saved.find((x) => x.code === code);

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
      <div style={{ display: "grid", gap: 6, padding: "8px 10px", borderBottom: "1px solid var(--ce-border)" }}>
        <select
          aria-label="Start from"
          style={selectStyle}
          value=""
          onChange={(e) => {
            const v = e.target.value;
            const lib = library.find((l) => l.id === v);
            const sv = saved.find((x) => x.id === v);
            const pick = lib ?? sv;
            if (pick) {
              setCode(pick.code);
              setName(pick.name);
            }
            setRes(null);
            setTest(null);
          }}
        >
          <option value="">Start from a scan…</option>
          {saved.length > 0 && (
            <optgroup label="My scans">
              {saved.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                  {x.notify ? " 🔔" : ""}
                </option>
              ))}
            </optgroup>
          )}
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {library
                .filter((l) => l.group === g)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <textarea
          aria-label="Scan formula"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          style={{ minHeight: 110, resize: "vertical", fontFamily: "var(--ce-mono, ui-monospace, monospace)", fontSize: 11.5, lineHeight: 1.45, border: "1px solid var(--ce-border)", borderRadius: 6, background: "var(--ce-panel-alt)", color: "var(--ce-text-strong)", padding: 6 }}
        />
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button type="button" style={btnStyle} onClick={() => setBuilder((b) => !b)}>
            {builder ? "Hide builder" : "+ Condition"}
          </button>
          <button
            type="button"
            style={btnStyle}
            title="Add a column to the results"
            onClick={() => {
              const c = window.prompt('Column formula, e.g. rsi(close, 14) or roc(close, 63)', "rsi(close, 14)");
              if (!c) return;
              const t = window.prompt("Column title", c.slice(0, 18)) ?? c;
              setCode((s) => `${s.trimEnd()}\ncolumn(${c}, "${t.replace(/"/g, "'")}")\n`);
            }}
          >
            + Column
          </button>
        </div>
        {builder && <Builder onAdd={(e) => setCode((c) => addCondition(c || 'study("My scan")\n', e))} />}
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: 12 }}>
          <label title="Run the scan as it stood at the close of this day (blank = latest)">
            As of <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} style={{ ...selectStyle, height: 26, width: 130 }} />
          </label>
          <label>
            RS ≥{" "}
            <select value={minRs} onChange={(e) => setMinRs(Number(e.target.value))} style={{ ...selectStyle, height: 26, width: 56 }}>
              {[0, 50, 60, 70, 80, 90].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button type="button" style={{ ...btnStyle, borderColor: "var(--ce-accent)", color: "var(--ce-accent)", fontWeight: 650 }} disabled={!!busy || !code.trim()} onClick={() => void run()}>
            Run scan
          </button>
          <button type="button" style={btnStyle} disabled={!!busy || !code.trim()} onClick={() => void runTest()} title="Every past match over 2 years, bought at the next open">
            Test it
          </button>
          <button
            type="button"
            style={btnStyle}
            disabled={!code.trim()}
            onClick={() => {
              const n = window.prompt("Save scan as", current?.name ?? name ?? "My scan");
              if (!n) return;
              const existing = saved.find((x) => x.name === n);
              const item: SavedScan = { id: existing?.id ?? `sc${Date.now().toString(36)}`, name: n, code, notify: existing?.notify ?? false };
              saveList([item, ...saved.filter((x) => x.id !== item.id)]);
              setName(n);
            }}
          >
            Save
          </button>
          {current && (
            <label style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 12 }} title={isSignedIn ? "After each close, tell me about stocks newly matching" : "Sign in to get new-match alerts"}>
              <input type="checkbox" disabled={!isSignedIn} checked={current.notify} onChange={(e) => saveList(saved.map((x) => (x.id === current.id ? { ...x, notify: e.target.checked } : x)))} />
              Alert new matches
            </label>
          )}
          {current && (
            <button type="button" style={btnStyle} onClick={() => saveList(saved.filter((x) => x.id !== current.id))} title="Delete this saved scan">
              Delete
            </button>
          )}
        </div>
        {current?.error && <div style={{ fontSize: 11, color: "var(--ce-down)" }}>Last check: {current.error}</div>}
        {err && <div style={{ fontSize: 12, color: "var(--ce-down)", whiteSpace: "pre-wrap" }}>{err}</div>}
        {busy && <div style={{ fontSize: 12, color: "var(--ce-muted)" }}>{busy}</div>}
      </div>

      {view === "results" && res && (
        <>
          <div style={{ display: "flex", gap: 4, alignItems: "center", padding: "6px 10px", fontSize: 12 }}>
            <b>
              {res.matches} of {res.universe}
            </b>
            <span style={{ color: "var(--ce-muted)" }}>· {res.asof}</span>
            <span style={{ flex: 1 }} />
            <button type="button" onClick={() => step(-1)} style={btnStyle}>
              ↑
            </button>
            <button type="button" onClick={() => step(1)} style={btnStyle}>
              ↓
            </button>
            <button type="button" disabled={!rows.length} onClick={() => ctx.showList(name || res.title, rows.map((r) => r.symbol))} style={btnStyle}>
              To list
            </button>
          </div>
          {res.after && (
            <div style={{ padding: "0 10px 6px", fontSize: 11.5, color: "var(--ce-text)" }}>
              What happened next (average of these {res.matches}):{" "}
              {Object.entries(res.after).map(([h, a]) => (
                <span key={h} style={{ marginRight: 8 }}>
                  {h} <b style={{ color: (a.avg ?? 0) >= 0 ? "var(--ce-up)" : "var(--ce-down)" }}>{pct(a.avg)}</b> ({a.win_pct}% up, {res.bench_name} {pct(a.bench)})
                </span>
              ))}
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: `1fr ${res.columns.length ? "64px " : ""}52px 34px`, padding: "4px 10px", fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--ce-muted)", borderBottom: "1px solid var(--ce-border)" }}>
            <span>Symbol</span>
            {res.columns.length > 0 && (
              <select aria-label="Sort column" value={typeof sortCol === "number" ? sortCol : ""} onChange={(e) => setSortCol(Number(e.target.value))} style={{ border: 0, background: "transparent", color: "var(--ce-accent)", font: "inherit", textTransform: "inherit", textAlign: "right", padding: 0 }}>
                {res.columns.map((c, i) => (
                  <option key={c} value={i}>
                    {c}
                  </option>
                ))}
              </select>
            )}
            <button type="button" onClick={() => setSortCol(res.after ? "chg" : "chg")} style={headBtn(sortCol === "chg")}>
              {res.after ? "20d" : "Chg"}
            </button>
            <button type="button" onClick={() => setSortCol("rs")} style={headBtn(sortCol === "rs")}>
              RS
            </button>
          </div>
          <div
            ref={listRef}
            tabIndex={0}
            style={{ flex: 1, overflow: "auto", outline: "none" }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                step(e.key === "ArrowDown" ? 1 : -1);
              }
            }}
          >
            {rows.map((r) => {
              const on = r.symbol === ctx.activeSymbol;
              const main = typeof sortCol === "number" ? r.columns[sortCol] : r.columns[0];
              const third = res.after ? r.after?.["20d"] ?? null : r.chg_pct;
              return (
                <div
                  key={r.symbol}
                  data-sym={r.symbol}
                  onClick={() => ctx.openSymbol(r.symbol)}
                  title={`${r.name}\n${res.columns.map((c, i) => `${c}: ${num(r.columns[i])}`).join("\n")}`}
                  style={{ display: "grid", gridTemplateColumns: `1fr ${res.columns.length ? "64px " : ""}52px 34px`, alignItems: "center", minHeight: 34, padding: "3px 10px", cursor: "pointer", fontVariantNumeric: "tabular-nums", background: on ? "var(--ce-selected)" : undefined, fontSize: 12.5 }}
                >
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: on ? "var(--ce-accent)" : undefined }}>
                      {r.symbol}
                      {r.new && <span style={{ marginLeft: 4, fontSize: 9.5, color: "var(--ce-accent)", fontWeight: 700 }}>NEW</span>}
                    </span>
                    <span style={{ display: "block", fontSize: 11, color: "var(--ce-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {res.columns.length > 1 ? res.columns.map((c, i) => (i === (typeof sortCol === "number" ? sortCol : 0) ? null : `${c} ${num(r.columns[i])}`)).filter(Boolean).join(" · ") : r.industry ?? ""}
                    </span>
                  </span>
                  {res.columns.length > 0 && <span style={{ textAlign: "right" }}>{num(main)}</span>}
                  <span style={{ textAlign: "right", color: (third ?? 0) >= 0 ? "var(--ce-up)" : "var(--ce-down)" }}>{pct(third)}</span>
                  <span style={{ textAlign: "right" }}>{r.rs ?? "—"}</span>
                </div>
              );
            })}
          </div>
          {res.note && <div style={{ padding: "4px 10px 8px", fontSize: 11, color: "var(--ce-muted)" }}>{res.note}</div>}
        </>
      )}

      {view === "test" && test && <TestView t={test} onOpen={(s) => ctx.openSymbol(s)} />}
      {!res && !test && !busy && (
        <div style={{ padding: 10, fontSize: 11.5, color: "var(--ce-muted)", lineHeight: 1.5 }}>
          Write a condition in scan(…), or pick a starter scan. Use x[1] for yesterday, security(&quot;W&quot;, …) for weekly, within(cond, 5) for &quot;in the last 5 days&quot;. column(value,
          &quot;Title&quot;) adds a column; a script with only columns lists every stock.
        </div>
      )}
    </div>
  );
}

function TestView({ t, onOpen }: { t: TestResult; onOpen(s: string): void }) {
  const max = Math.max(1, ...t.per_day.map((d) => d.count));
  return (
    <div style={{ flex: 1, overflow: "auto", padding: "8px 10px", display: "grid", gap: 8, alignContent: "start", fontSize: 12 }}>
      <div>
        <b>{t.signals.toLocaleString("en-IN")} signals</b> in {t.universe} stocks, {t.from} → {t.to}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "auto repeat(4, 1fr)", gap: "2px 8px", fontVariantNumeric: "tabular-nums" }}>
        <span />
        <b>Avg</b>
        <b>Median</b>
        <b>Up</b>
        <b title="Average of all stocks on the same days">All stocks</b>
        {Object.entries(t.horizons).map(([h, x]) => (
          <div key={h} style={{ display: "contents" }}>
            <span>{h}</span>
            <span style={{ color: (x.avg ?? 0) >= 0 ? "var(--ce-up)" : "var(--ce-down)" }}>{pct(x.avg)}</span>
            <span>{pct(x.median)}</span>
            <span>{x.win_pct}%</span>
            <span style={{ color: "var(--ce-muted)" }}>{pct(x.all_stocks_avg)}</span>
          </div>
        ))}
      </div>
      <svg viewBox={`0 0 ${t.per_day.length} 30`} preserveAspectRatio="none" style={{ width: "100%", height: 36 }} role="img" aria-label="Signals per day">
        {t.per_day.map((d, i) => (
          <rect key={d.date} x={i} y={30 - (d.count / max) * 30} width={1} height={(d.count / max) * 30} fill="var(--ce-accent)" opacity={0.7}>
            <title>{`${d.date}: ${d.count}`}</title>
          </rect>
        ))}
      </svg>
      {t.by_year.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr 1fr 1fr", gap: "2px 8px", fontVariantNumeric: "tabular-nums" }}>
          <b>Year</b>
          <b>Trades</b>
          <b>Avg 20d</b>
          <b>Up</b>
          {t.by_year.map((y) => (
            <div key={y.year} style={{ display: "contents" }}>
              <span>{y.year}</span>
              <span>{y.trades}</span>
              <span style={{ color: (y.avg_20d ?? 0) >= 0 ? "var(--ce-up)" : "var(--ce-down)" }}>{pct(y.avg_20d)}</span>
              <span>{y.win_pct}%</span>
            </div>
          ))}
        </div>
      )}
      <div>
        <b>Latest signals</b>
        {t.recent.slice(0, 30).map((r) => (
          <div key={`${r.symbol}${r.date}`} onClick={() => onOpen(r.symbol)} style={{ display: "grid", gridTemplateColumns: "1fr 80px 60px", cursor: "pointer", padding: "2px 0", fontVariantNumeric: "tabular-nums" }}>
            <span style={{ fontWeight: 600 }}>{r.symbol}</span>
            <span style={{ color: "var(--ce-muted)" }}>{r.date}</span>
            <span style={{ textAlign: "right", color: (r.after_20d ?? 0) >= 0 ? "var(--ce-up)" : "var(--ce-down)" }}>{r.after_20d == null ? "…" : pct(r.after_20d)}</span>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11, color: "var(--ce-muted)" }}>
        {t.rule} {t.note}
      </div>
    </div>
  );
}

function Builder({ onAdd }: { onAdd(expr: string): void }) {
  const [a, setA] = useState<Side & { kind: "ind" }>({ kind: "ind", ind: "close", len: 50, tf: "D", ago: 0, mult: 1 });
  const [op, setOp] = useState(">");
  const [b, setB] = useState<Side>({ kind: "ind", ind: "sma", len: 50, tf: "D", ago: 0, mult: 1 });
  const [within, setWithin] = useState(1);
  const expr = clauseExpr(a, op, b, within);
  return (
    <div style={{ display: "grid", gap: 4, padding: 6, border: "1px dashed var(--ce-border)", borderRadius: 6, fontSize: 12 }}>
      <SideEditor side={a} onChange={(s) => s.kind === "ind" && setA(s)} allowNumber={false} />
      <select value={op} onChange={(e) => setOp(e.target.value)} style={selectStyle}>
        {OPS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <SideEditor side={b} onChange={setB} allowNumber />
      <label style={{ display: "flex", gap: 4, alignItems: "center" }}>
        True on any of the last
        <input type="number" min={1} max={60} value={within} onChange={(e) => setWithin(Math.max(1, Number(e.target.value) || 1))} style={{ ...selectStyle, height: 24, width: 50 }} />
        day(s)
      </label>
      <code style={{ fontSize: 11, color: "var(--ce-muted)", wordBreak: "break-all" }}>{expr}</code>
      <button type="button" style={{ ...btnStyle, borderColor: "var(--ce-accent)", color: "var(--ce-accent)" }} onClick={() => onAdd(expr)}>
        Add to scan
      </button>
    </div>
  );
}

function SideEditor({ side, onChange, allowNumber }: { side: Side; onChange(s: Side): void; allowNumber: boolean }) {
  if (side.kind === "num")
    return (
      <div style={{ display: "flex", gap: 4 }}>
        <select value="num" onChange={(e) => e.target.value !== "num" && onChange({ kind: "ind", ind: e.target.value, len: INDICATORS.find((i) => i.id === e.target.value)?.len ?? 20, tf: "D", ago: 0, mult: 1 })} style={{ ...selectStyle, flex: 1 }}>
          <option value="num">Number</option>
          {INDICATORS.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
        <input type="number" value={side.value} onChange={(e) => onChange({ kind: "num", value: Number(e.target.value) })} style={{ ...selectStyle, width: 80 }} />
      </div>
    );
  const ind = INDICATORS.find((i) => i.id === side.ind) ?? INDICATORS[0];
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      <select
        value={side.ind}
        onChange={(e) => (e.target.value === "num" ? onChange({ kind: "num", value: 0 }) : onChange({ ...side, ind: e.target.value, len: INDICATORS.find((i) => i.id === e.target.value)?.len ?? side.len }))}
        style={{ ...selectStyle, flex: "1 1 110px" }}
      >
        {allowNumber && <option value="num">Number</option>}
        {INDICATORS.map((i) => (
          <option key={i.id} value={i.id}>
            {i.label}
          </option>
        ))}
      </select>
      {ind.len != null && <input type="number" min={1} title="Length" value={side.len} onChange={(e) => onChange({ ...side, len: Math.max(1, Number(e.target.value) || 1) })} style={{ ...selectStyle, width: 52 }} />}
      <select value={side.tf} title="Timeframe" onChange={(e) => onChange({ ...side, tf: e.target.value as "D" | "W" | "M" })} style={{ ...selectStyle, width: 64 }}>
        <option value="D">Daily</option>
        <option value="W">Weekly</option>
        <option value="M">Monthly</option>
      </select>
      <label title="Bars ago (0 = today)" style={{ display: "flex", gap: 2, alignItems: "center" }}>
        <input type="number" min={0} value={side.ago} onChange={(e) => onChange({ ...side, ago: Math.max(0, Number(e.target.value) || 0) })} style={{ ...selectStyle, width: 44 }} />
        ago
      </label>
      <label title="Multiply, e.g. 1.5 × average volume" style={{ display: "flex", gap: 2, alignItems: "center" }}>
        ×<input type="number" step={0.05} value={side.mult} onChange={(e) => onChange({ ...side, mult: Number(e.target.value) || 1 })} style={{ ...selectStyle, width: 52 }} />
      </label>
    </div>
  );
}

const selectStyle = { height: 28, borderRadius: 6, border: "1px solid var(--ce-border)", background: "var(--ce-panel-alt)", color: "var(--ce-text-strong)", font: "inherit", fontSize: 12, padding: "0 6px" } as const;
const btnStyle = { height: 26, padding: "0 9px", border: "1px solid var(--ce-border)", borderRadius: 6, background: "transparent", color: "var(--ce-text-strong)", font: "inherit", fontSize: 12, cursor: "pointer" } as const;

function headBtn(on: boolean) {
  return { border: 0, background: "transparent", color: on ? "var(--ce-accent)" : "inherit", font: "inherit", textTransform: "inherit" as const, letterSpacing: "inherit", textAlign: "right" as const, cursor: "pointer", padding: 0 };
}
