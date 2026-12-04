"use client";

/** Finding stocks inside the chart workspace (a host side tab):
 *  - Scans: Aether's scanner presets
 *  - Formula: any AetherScript condition over every liquid stock (FormulaScanner.tsx)
 *  - Near pivot / Breakouts: stocks in a base close to the buy point, or just broken out
 *  - Like this chart: stocks whose last 60 sessions have the same shape as the open chart
 * Flip through the hits with ↑/↓ while the chart follows, or send them to the watchlist. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WorkspaceTabContext } from "@/chart-engine";
import { api } from "@/lib/api";
import { FormulaScanner } from "./FormulaScanner";
import { PRESET_FOLDERS, PRESETS } from "@/lib/scanPresets";
import { shariahClauseValue, useShariah } from "@/lib/shariah";

const LAST_KEY = "aether-chart-screener-preset";
const MODE_KEY = "aether-chart-screener-mode";

type Mode = "scan" | "formula" | "near" | "breakout" | "similar";
const MODES: { id: Mode; label: string; title: string }[] = [
  { id: "scan", label: "Scans", title: "Aether scanner presets" },
  { id: "formula", label: "Formula", title: "Write any condition (Chartink-style), run it on today or a past date, test it, get new-match alerts" },
  { id: "near", label: "Near pivot", title: "In a base, within 5% under the buy point" },
  { id: "breakout", label: "Breakouts", title: "Broke out of a base and still in the buy range" },
  { id: "similar", label: "Like this chart", title: "Same shape over the last 60 sessions as the open chart" },
];

interface Row {
  symbol: string;
  name: string;
  sub: string;
  value: number | null;
  valueText: string;
  rs: number | null;
}

type PatternRow = { symbol: string; name: string; pattern: string; base_number: number; depth_pct: number; weeks: number; pivot: number; dist_pct: number; rs: number | null; industry: string | null; breakout_volume_x: number | null };
type SimilarRow = { symbol: string; name: string; sector: string | null; rs: number | null; corr: number; change_pct: number };

const read = (k: string, d: string) => {
  try {
    return localStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private window */
  }
};

export function ScreenerPanel({ ctx }: { ctx: WorkspaceTabContext }) {
  const shariah = useShariah();
  const shariahClause = shariah.settings.enabled ? shariahClauseValue(shariah.settings) : "";
  const [mode, setMode] = useState<Mode>(() => read(MODE_KEY, "scan") as Mode);
  const [presetId, setPresetId] = useState<string>(() => read(LAST_KEY, PRESETS[0].id));
  const [rows, setRows] = useState<Row[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [note, setNote] = useState("");
  const [sort, setSort] = useState<"rs" | "value">("rs");
  const [minRs, setMinRs] = useState(70);
  const listRef = useRef<HTMLDivElement>(null);
  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  // "Like this chart" follows the chart only when asked (otherwise flipping through hits would re-run it).
  const [similarTo, setSimilarTo] = useState<string | null>(null);

  const run = useCallback(async () => {
    if (mode === "formula") return;
    setState("loading");
    try {
      if (mode === "scan") {
        const res = await api.scanRun({
          groups: [
            ...preset.groups().map((g) => ({ mode: g.mode, clauses: g.clauses.map((c) => ({ id: c.id, value: c.value })) })),
            ...(shariahClause ? [{ mode: "all" as const, clauses: [{ id: "shariah", value: shariahClause }] }] : []),
          ],
          limit: 300,
        });
        setRows(res.rows.map((r) => ({ symbol: r.symbol, name: r.name, sub: r.industry ?? "", value: Number(r.change_pct ?? 0), valueText: pctText(Number(r.change_pct ?? 0)), rs: r.rs_rating })));
        setNote(preset.note);
      } else if (mode === "near" || mode === "breakout") {
        const r = await fetch(`/api/v1/insight/scan/patterns?status=${mode}&within=5&min_rs=${minRs}`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const res = (await r.json()) as { rows: PatternRow[]; universe: number; asof: string };
        setRows(
          res.rows.map((x) => ({
            symbol: x.symbol,
            name: x.name,
            sub: `${x.pattern} ${x.base_number} · ${x.depth_pct}% · ${x.weeks}w${x.breakout_volume_x ? ` · ${x.breakout_volume_x}× vol` : ""}`,
            value: x.dist_pct,
            valueText: pctText(x.dist_pct),
            rs: x.rs,
          }))
        );
        setNote(`${mode === "near" ? "In a base, within 5% under the pivot" : "Broke out, still within 5% of the pivot"} · RS ≥ ${minRs} · ${res.universe} liquid stocks checked · ${res.asof}. Value = distance from the pivot.`);
      } else {
        const sym = similarTo ?? ctx.activeSymbol;
        if (!sym) return setState("idle");
        const r = await fetch(`/api/v1/insight/similar/${encodeURIComponent(sym)}?sessions=60`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const res = (await r.json()) as { rows: SimilarRow[]; change_pct: number };
        setRows(res.rows.map((x) => ({ symbol: x.symbol, name: x.name, sub: `${x.sector ?? ""} · 60d ${pctText(x.change_pct)}`, value: x.corr, valueText: x.corr.toFixed(2), rs: x.rs })));
        setNote(`Shaped like ${sym} over 60 sessions (${pctText(res.change_pct)}). Value = similarity (1 = same shape).`);
        setSimilarTo(sym);
      }
      setState("idle");
    } catch {
      setRows([]);
      setState("error");
    }
    // ctx.activeSymbol is read on purpose only when the mode runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, preset, shariahClause, minRs, similarTo]);

  useEffect(() => {
    void run();
    write(LAST_KEY, preset.id);
    write(MODE_KEY, mode);
  }, [run, preset.id, mode]);

  const sorted = useMemo(
    () => (mode === "similar" && sort === "value" ? rows : [...rows].sort((a, b) => (sort === "rs" ? (b.rs ?? 0) - (a.rs ?? 0) : (b.value ?? 0) - (a.value ?? 0)))),
    [rows, sort, mode]
  );
  const idx = sorted.findIndex((r) => r.symbol === ctx.activeSymbol);

  const step = (d: number) => {
    if (!sorted.length) return;
    const next = sorted[Math.max(0, Math.min(sorted.length - 1, (idx < 0 ? -1 : idx) + d))];
    ctx.openSymbol(next.symbol);
    listRef.current?.querySelector(`[data-sym="${next.symbol}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const valueLabel = mode === "scan" ? "Chg%" : mode === "similar" ? "Like" : "Pivot";
  const modeChips = (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          title={m.title}
          onClick={() => {
            if (m.id === "similar") setSimilarTo(ctx.activeSymbol);
            setMode(m.id);
            setSort(m.id === "similar" ? "value" : "rs");
          }}
          style={chip(mode === m.id)}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
  if (mode === "formula")
    return (
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
        <div style={{ padding: "8px 10px 0" }}>{modeChips}</div>
        <FormulaScanner ctx={ctx} />
      </div>
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
      <div style={{ display: "grid", gap: 6, padding: "8px 10px", borderBottom: "1px solid var(--ce-border)" }}>
        {modeChips}
        {mode === "scan" && (
          <select value={preset.id} onChange={(e) => setPresetId(e.target.value)} style={selectStyle} aria-label="Scan">
            {PRESET_FOLDERS.map((f) => (
              <optgroup key={f} label={f}>
                {PRESETS.filter((p) => p.folder === f).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
        {(mode === "near" || mode === "breakout") && (
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
            RS at least
            <select value={minRs} onChange={(e) => setMinRs(Number(e.target.value))} style={{ ...selectStyle, height: 26, width: 70 }}>
              {[0, 50, 60, 70, 80, 90].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        {mode === "similar" && ctx.activeSymbol && ctx.activeSymbol !== similarTo && (
          <button type="button" onClick={() => setSimilarTo(ctx.activeSymbol)} style={btnStyle}>
            Find charts like {ctx.activeSymbol}
          </button>
        )}
        <div style={{ fontSize: 11.5, color: "var(--ce-muted)", lineHeight: 1.4 }}>{note}</div>
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <b style={{ fontSize: 12 }}>{state === "loading" ? "Searching…" : state === "error" ? "Search failed" : `${rows.length} stocks`}</b>
          {shariahClause && mode === "scan" && <span style={{ fontSize: 11, color: "var(--ce-muted)" }}>· Shariah filter on</span>}
          <span style={{ flex: 1 }} />
          <button type="button" onClick={() => step(-1)} title="Previous (↑ in the list)" style={btnStyle}>
            ↑
          </button>
          <button type="button" onClick={() => step(1)} title="Next (↓ in the list)" style={btnStyle}>
            ↓
          </button>
          <button type="button" onClick={() => ctx.showList(listName(mode, preset.name, similarTo), sorted.map((r) => r.symbol))} title="Show these in the watchlist tab" disabled={!rows.length} style={{ ...btnStyle, opacity: rows.length ? 1 : 0.5 }}>
            To list
          </button>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 60px 40px", padding: "4px 10px", fontSize: 10.5, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--ce-muted)", borderBottom: "1px solid var(--ce-border)" }}>
        <span>Symbol</span>
        <button type="button" onClick={() => setSort("value")} style={headBtn(sort === "value")}>
          {valueLabel}
        </button>
        <button type="button" onClick={() => setSort("rs")} style={headBtn(sort === "rs")}>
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
        {sorted.map((r) => {
          const on = r.symbol === ctx.activeSymbol;
          const tone = mode === "similar" ? "var(--ce-text-strong)" : (r.value ?? 0) >= 0 ? "var(--ce-up)" : "var(--ce-down)";
          return (
            <div
              key={r.symbol}
              data-sym={r.symbol}
              onClick={() => ctx.openSymbol(r.symbol)}
              title={r.name}
              style={{ display: "grid", gridTemplateColumns: "1fr 60px 40px", alignItems: "center", minHeight: 34, padding: "3px 10px", cursor: "pointer", fontVariantNumeric: "tabular-nums", background: on ? "var(--ce-selected)" : undefined }}
            >
              <span style={{ minWidth: 0 }}>
                <span style={{ display: "block", fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: on ? "var(--ce-accent)" : undefined }}>{r.symbol}</span>
                {r.sub && <span style={{ display: "block", fontSize: 11, color: "var(--ce-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.sub}</span>}
              </span>
              <span style={{ textAlign: "right", color: tone }}>{r.valueText}</span>
              <span style={{ textAlign: "right", color: "var(--ce-text)" }}>{r.rs ?? "—"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const pctText = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
const listName = (mode: Mode, preset: string, sym: string | null) => (mode === "scan" || mode === "formula" ? preset : mode === "near" ? "Near pivot" : mode === "breakout" ? "Breakouts" : `Like ${sym ?? "this chart"}`);

const selectStyle = { height: 30, borderRadius: 6, border: "1px solid var(--ce-border)", background: "var(--ce-panel-alt)", color: "var(--ce-text-strong)", font: "inherit", padding: "0 6px" } as const;
const btnStyle = { height: 24, padding: "0 8px", border: "1px solid var(--ce-border)", borderRadius: 6, background: "transparent", color: "var(--ce-text-strong)", font: "inherit", fontSize: 12, cursor: "pointer" } as const;

function chip(on: boolean) {
  return { height: 26, padding: "0 10px", border: `1px solid ${on ? "var(--ce-accent)" : "var(--ce-border)"}`, borderRadius: 13, background: on ? "var(--ce-selected)" : "transparent", color: on ? "var(--ce-accent)" : "var(--ce-text)", font: "inherit", fontSize: 12, fontWeight: on ? 600 : 500, cursor: "pointer" } as const;
}

function headBtn(on: boolean) {
  return { border: 0, background: "transparent", color: on ? "var(--ce-accent)" : "inherit", font: "inherit", textTransform: "inherit" as const, letterSpacing: "inherit", textAlign: "right" as const, cursor: "pointer", padding: 0 };
}
