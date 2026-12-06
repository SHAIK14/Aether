"use client";

/** Right-bottom panel: the active symbol's details and recent events, from the ContextFeed. */

import { useEffect, useState } from "react";
import type { ChartEvent, ContextFeed, SymbolDetails } from "../connectors";
import s from "./workspace.module.css";

const COLORS: Record<string, string> = {
  catalyst: "#7c3aed",
  results: "#2563eb",
  news: "#64748b",
  insider: "#d97706",
  deal: "#0d9488",
  corporate: "#6b7280",
  price: "#6b7280",
  signal: "#0891b2",
  other: "#6b7280",
};

const DAY = 86400;

/** The user's data-panel choice: keys of the rows to show, in order (null = host default). */
export type PanelPrefs = { shown: string[] } | null;

export function DetailsPanel({ contextFeed, symbol, prefs = null, onPrefs }: { contextFeed?: ContextFeed; symbol: string | null; prefs?: PanelPrefs; onPrefs?(p: PanelPrefs): void }) {
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState<SymbolDetails | null>(null);
  const [events, setEvents] = useState<ChartEvent[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!contextFeed || !symbol) return;
    let live = true;
    setError(null);
    const now = Math.floor(Date.now() / 1000);
    void Promise.allSettled([contextFeed.getDetails?.(symbol) ?? Promise.resolve(null), contextFeed.getEvents(symbol, now - 120 * DAY, now + DAY)]).then(
      ([d, e]) => {
        if (!live) return;
        setDetails(d.status === "fulfilled" ? d.value : null);
        setEvents(e.status === "fulfilled" ? [...e.value].sort((a, b) => b.time - a.time) : []);
        if (d.status === "rejected") setError(d.reason instanceof Error ? d.reason.message : "Details unavailable");
      }
    );
    return () => {
      live = false;
    };
  }, [contextFeed, symbol]);

  if (!contextFeed) return <div className={s.empty}>No details source connected.</div>;
  if (!symbol) return null;
  const shown = details?.symbol === symbol ? details : null;

  return (
    <div className={s.details}>
      <div className={s.detailsTitle}>{shown?.name ?? symbol}</div>
      {shown?.subtitle && <div className={s.muted}>{shown.subtitle}</div>}
      {shown?.tags && shown.tags.length > 0 && (
        <div className={s.tags}>
          {shown.tags.map((t) => (
            <span key={t} className={s.tag}>
              {t}
            </span>
          ))}
        </div>
      )}
      {error && !shown && <div className={s.muted}>{error}</div>}
      {shown && onPrefs && (
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, padding: "2px 0" }}>
          {editing && prefs && (
            <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => onPrefs(null)} title="Back to the default rows">
              Reset
            </button>
          )}
          <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => setEditing((x) => !x)}>
            {editing ? "Done" : "Customise"}
          </button>
        </div>
      )}
      {shown && editing && onPrefs ? (
        <PanelEditor details={shown} prefs={prefs} onPrefs={onPrefs} />
      ) : (
        arrange(shown, prefs).map((sec) => (
          <div key={sec.title} className={s.section}>
            <div className={s.sectionTitle}>{sec.title}</div>
            {sec.rows.map((r) => (
              <div key={r.key ?? r.label} className={s.kv} title={r.hint}>
                <span style={r.hint ? { textDecoration: "underline dotted", textUnderlineOffset: 3, textDecorationColor: "var(--ce-border)" } : undefined}>{r.label}</span>
                <b className={r.tone === "up" ? s.up : r.tone === "down" ? s.down : ""}>{r.value}</b>
              </div>
            ))}
          </div>
        ))
      )}
      {events.length > 0 && (
        <div className={s.section}>
          <div className={s.sectionTitle}>Why it moved · last 120 days</div>
          {events.slice(0, 40).map((e, i) => (
            <div key={i} className={s.event}>
              <span className={s.muted}>{new Date(e.time * 1000).toISOString().slice(0, 10)}</span>
              <span>
                <span className={s.badge} style={{ background: COLORS[e.category] ?? COLORS.other }}>
                  {e.badge}
                </span>
                {e.url ? (
                  <a href={e.url} target="_blank" rel="noreferrer">
                    {e.label}
                  </a>
                ) : (
                  e.label
                )}
                {e.note && <div className={s.muted}>{e.note}</div>}
              </span>
            </div>
          ))}
        </div>
      )}
      {shown?.links && shown.links.length > 0 && (
        <div className={s.section}>
          {shown.links.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className={`${s.btn} ${s.btnSmall}`}>
              {l.label} ↗
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** Sections to show: the host's default (rows not marked optional), or the user's
 * chosen keys in their order (rows without a key always stay, in place). */
function arrange(d: SymbolDetails | null, prefs: PanelPrefs): SymbolDetails["sections"] {
  if (!d) return [];
  if (!prefs) return d.sections.map((sec) => ({ ...sec, rows: sec.rows.filter((r) => !r.optional) })).filter((sec) => sec.rows.length);
  const rank = new Map(prefs.shown.map((k, i) => [k, i]));
  return d.sections
    .map((sec) => ({
      ...sec,
      rows: sec.rows.filter((r) => !r.key || rank.has(r.key)).sort((a, b) => (a.key && b.key ? (rank.get(a.key) ?? 0) - (rank.get(b.key) ?? 0) : 0)),
    }))
    .filter((sec) => sec.rows.length);
}

/** Tick the rows you want; move them up and down. Saved for this user on every change. */
function PanelEditor({ details, prefs, onPrefs }: { details: SymbolDetails; prefs: PanelPrefs; onPrefs(p: PanelPrefs): void }) {
  const all = details.sections.flatMap((sec) => sec.rows.filter((r) => r.key).map((r) => ({ ...r, section: sec.title })));
  const shown = prefs?.shown ?? all.filter((r) => !r.optional).map((r) => r.key!);
  const set = (next: string[]) => onPrefs({ shown: next });
  const move = (k: string, dir: -1 | 1) => {
    const i = shown.indexOf(k);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= shown.length) return;
    const next = [...shown];
    [next[i], next[j]] = [next[j], next[i]];
    set(next);
  };
  const sections = [...new Set(all.map((r) => r.section))];
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className={s.muted} style={{ fontSize: 11 }}>
        Tick the numbers you want; ↑ ↓ sets their order within a group. Hover a name for what it means.
      </div>
      {sections.map((sec) => (
        <div key={sec} className={s.section}>
          <div className={s.sectionTitle}>{sec}</div>
          {all
            .filter((r) => r.section === sec)
            .sort((a, b) => {
              const ia = shown.indexOf(a.key!);
              const ib = shown.indexOf(b.key!);
              return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib);
            })
            .map((r) => {
              const on = shown.includes(r.key!);
              return (
                <div key={r.key} className={s.kv} title={r.hint} style={{ alignItems: "center" }}>
                  <label style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
                    <input type="checkbox" checked={on} onChange={() => set(on ? shown.filter((k) => k !== r.key) : [...shown, r.key!])} />
                    {r.label}
                  </label>
                  {on ? (
                    <span style={{ display: "flex", gap: 2 }}>
                      <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => move(r.key!, -1)} aria-label={`Move ${r.label} up`}>
                        ↑
                      </button>
                      <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => move(r.key!, 1)} aria-label={`Move ${r.label} down`}>
                        ↓
                      </button>
                    </span>
                  ) : (
                    <span className={s.muted}>{r.value}</span>
                  )}
                </div>
              );
            })}
        </div>
      ))}
    </div>
  );
}
