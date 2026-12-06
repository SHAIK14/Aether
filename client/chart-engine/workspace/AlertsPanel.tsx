"use client";

/** Alerts tab: price alerts (create, re-arm, delete), script alerts (from alert() in a
 * script, made in the script editor) and the alert log. Price alerts are checked in the
 * Workspace on every quote refresh or live tick; script alerts on open daily charts and
 * by the host's server after the close. */

import { useEffect, useState, type ReactNode } from "react";
import type { Quote } from "../types";
import { INDICATOR_ALERTS, alertText, newId, type AlertKind, type AlertLogEntry, type PriceAlert, type ScriptAlert } from "./model";
import s from "./workspace.module.css";

const KINDS: { value: AlertKind; label: string }[] = [
  { value: "above", label: "Price above" },
  { value: "below", label: "Price below" },
  { value: "changeUp", label: "Day change ≥ +%" },
  { value: "changeDown", label: "Day change ≤ −%" },
];

export function AlertsPanel({
  alerts,
  symbol,
  quote,
  onChange,
  scriptAlerts = [],
  onScriptAlertsChange,
  log = [],
  onClearLog,
  onReload,
  onOpenSymbol,
  footer,
}: {
  alerts: PriceAlert[];
  symbol: string | null;
  quote: Quote | undefined;
  onChange(next: PriceAlert[]): void;
  scriptAlerts?: ScriptAlert[];
  onScriptAlertsChange?(next: ScriptAlert[]): void;
  log?: AlertLogEntry[];
  onClearLog?(): void;
  /** Re-read the log and script alerts (the server may have added to them). */
  onReload?(): void;
  onOpenSymbol?(symbol: string): void;
  footer?: ReactNode;
}) {
  const [view, setView] = useState<"price" | "script" | "log">("price");
  useEffect(() => {
    if (view !== "price") onReload?.();
    // Refresh when switching to the script or log view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  const [kind, setKind] = useState<AlertKind>("above");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");

  function add() {
    const v = Number(value || (kind === "above" || kind === "below" ? quote?.last : 3));
    if (!symbol || !Number.isFinite(v) || v <= 0) return;
    onChange([{ id: newId("a"), symbol, kind, value: v, note: note.trim() || undefined, active: true, createdAt: Date.now() }, ...alerts]);
    setValue("");
    setNote("");
  }

  const tabs = (
    <div style={{ display: "flex", gap: 4, padding: "8px 8px 0" }}>
      {(
        [
          ["price", `Price ${alerts.filter((a) => a.active).length || ""}`],
          ["script", `Script ${scriptAlerts.filter((a) => a.active).length || ""}`],
          ["log", `Log ${log.length || ""}`],
        ] as const
      ).map(([k, label]) => (
        <button key={k} type="button" className={`${s.btn} ${s.btnSmall} ${view === k ? s.btnOn : ""}`} onClick={() => setView(k)}>
          {label.trim()}
        </button>
      ))}
    </div>
  );

  if (view === "script")
    return (
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
        {tabs}
        <IndicatorAlertForm
          symbol={symbol}
          onAdd={(name, code) =>
            onScriptAlertsChange?.([{ id: newId("sa"), scriptId: `preset:${name}`, name: `${name} · ${symbol}`, code, symbols: symbol ? [symbol] : null, active: true, createdAt: Date.now() }, ...scriptAlerts])
          }
        />
        <div className={s.muted} style={{ fontSize: 11, padding: 8 }}>
          Or from a script with alert(cond, &quot;text&quot;) or scan(cond): open the script editor and press &quot;Alert on …&quot;. Checked on open daily charts and after every close.
        </div>
        <div className={s.rows}>
          {scriptAlerts.length === 0 && <div className={s.empty}>No script alerts yet.</div>}
          {scriptAlerts.map((a) => (
            <div key={a.id} className={s.alertRow}>
              <div>
                <div style={{ fontWeight: 600 }}>{a.name}</div>
                <div className={s.muted}>{a.symbols ? a.symbols.join(", ") : "All liquid stocks"}</div>
                <div className={s.muted} style={{ fontSize: 11 }}>
                  {a.active ? "Active" : "Paused"}
                  {a.lastRun ? ` · checked ${a.lastRun}${a.lastHits != null ? `, ${a.lastHits} hit${a.lastHits === 1 ? "" : "s"}` : ""}` : ""}
                </div>
                {a.error && <div className={s.down} style={{ fontSize: 11 }}>{a.error}</div>}
              </div>
              <div style={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
                <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => onScriptAlertsChange?.(scriptAlerts.map((x) => (x.id === a.id ? { ...x, active: !x.active } : x)))}>
                  {a.active ? "Pause" : "Resume"}
                </button>
                <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => onScriptAlertsChange?.(scriptAlerts.filter((x) => x.id !== a.id))}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
        {footer && <div style={{ padding: 8 }}>{footer}</div>}
      </div>
    );

  if (view === "log")
    return (
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
        {tabs}
        <div style={{ display: "flex", padding: 8, gap: 4 }}>
          <span className={s.muted} style={{ flex: 1, fontSize: 11 }}>
            Every alert that fired, newest first (price, script and scan).
          </span>
          <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => onReload?.()}>
            Refresh
          </button>
          <button type="button" className={`${s.btn} ${s.btnSmall}`} disabled={!log.length} onClick={() => onClearLog?.()}>
            Clear
          </button>
        </div>
        <div className={s.rows}>
          {log.length === 0 && <div className={s.empty}>Nothing has fired yet.</div>}
          {log.map((e, i) => (
            <div key={`${e.time}-${i}`} className={s.alertRow} style={{ cursor: onOpenSymbol ? "pointer" : undefined }} onClick={() => onOpenSymbol?.(e.symbol)}>
              <div>
                <div style={{ fontWeight: 600 }}>{e.text}</div>
                <div className={s.muted} style={{ fontSize: 11 }}>
                  {new Date(e.time).toLocaleString("en-IN")} · {e.source === "price" ? "Price alert" : e.source === "scan" ? `Scan: ${e.name ?? ""}` : `Script: ${e.name ?? ""}`}
                  {e.note ? ` · ${e.note}` : ""}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
      {tabs}
      <div style={{ padding: 8, display: "grid", gap: 6, borderBottom: "1px solid var(--ce-border)" }}>
        <div className={s.muted}>New alert on <b style={{ color: "var(--ce-text-strong)" }}>{symbol ?? "—"}</b>{quote ? ` · last ${quote.last}` : ""}</div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {KINDS.map((k) => (
            <button key={k.value} type="button" className={`${s.btn} ${s.btnSmall} ${kind === k.value ? s.btnOn : ""}`} onClick={() => setKind(k.value)}>
              {k.label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <input
            className={s.input}
            style={{ flex: 1 }}
            inputMode="decimal"
            placeholder={kind === "above" || kind === "below" ? `Price (${quote?.last ?? ""})` : "Percent, e.g. 3"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <input className={s.input} style={{ flex: 1 }} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={add} disabled={!symbol}>
            Add
          </button>
        </div>
        <div className={s.muted} style={{ fontSize: 11 }}>
          Checked on every price refresh while this page is open{footer ? ", and by the server after the close and on live ticks" : ""}.
        </div>
        {footer}
      </div>
      <div className={s.rows}>
        {alerts.length === 0 && <div className={s.empty}>No alerts yet.</div>}
        {alerts.map((a) => (
          <div key={a.id} className={s.alertRow}>
            <div>
              <div style={{ fontWeight: 600 }}>{alertText(a)}</div>
              {a.note && <div className={s.muted}>{a.note}</div>}
              <div className={s.muted} style={{ fontSize: 11 }}>
                {a.active ? "Active" : a.triggeredAt ? `Triggered ${new Date(a.triggeredAt).toLocaleString("en-IN")} at ${a.triggeredPrice}` : "Paused"}
              </div>
            </div>
            <div style={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
              <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => onChange(alerts.map((x) => (x.id === a.id ? { ...x, active: !x.active, triggeredAt: x.active ? x.triggeredAt : undefined } : x)))}>
                {a.active ? "Pause" : "Re-arm"}
              </button>
              <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => onChange(alerts.filter((x) => x.id !== a.id))}>
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One-click indicator alerts: pick a preset, set its numbers, done (no script to write). */
function IndicatorAlertForm({ symbol, onAdd }: { symbol: string | null; onAdd(name: string, code: string): void }) {
  const [id, setId] = useState(INDICATOR_ALERTS[0].id);
  const preset = INDICATOR_ALERTS.find((p) => p.id === id) ?? INDICATOR_ALERTS[0];
  const [vals, setVals] = useState<Record<string, number>>({});
  const params = Object.fromEntries(preset.params.map((p) => [p.key, vals[`${preset.id}.${p.key}`] ?? p.default]));
  return (
    <div style={{ display: "grid", gap: 6, padding: 8, borderBottom: "1px solid var(--ce-border)" }}>
      <div style={{ fontWeight: 600, fontSize: 12 }}>Indicator alert on {symbol ?? "—"}</div>
      <select className={s.input} value={id} onChange={(e) => setId(e.target.value)}>
        {INDICATOR_ALERTS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      {preset.params.length > 0 && (
        <div style={{ display: "flex", gap: 6 }}>
          {preset.params.map((p) => (
            <label key={p.key} style={{ display: "grid", gap: 2, fontSize: 11, flex: 1 }} className={s.muted}>
              {p.label}
              <input
                className={s.input}
                type="number"
                value={params[p.key]}
                onChange={(e) => setVals((v) => ({ ...v, [`${preset.id}.${p.key}`]: Number(e.target.value) }))}
              />
            </label>
          ))}
        </div>
      )}
      <button
        type="button"
        className={`${s.btn} ${s.btnSmall}`}
        disabled={!symbol}
        onClick={() => {
          const b = preset.build(params);
          onAdd(b.name, b.code);
        }}
      >
        Add alert
      </button>
    </div>
  );
}
