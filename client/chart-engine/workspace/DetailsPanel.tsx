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

export function DetailsPanel({ contextFeed, symbol }: { contextFeed?: ContextFeed; symbol: string | null }) {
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
      {shown?.sections.map((sec) => (
        <div key={sec.title} className={s.section}>
          <div className={s.sectionTitle}>{sec.title}</div>
          {sec.rows.map((r) => (
            <div key={r.label} className={s.kv}>
              <span>{r.label}</span>
              <b className={r.tone === "up" ? s.up : r.tone === "down" ? s.down : ""}>{r.value}</b>
            </div>
          ))}
        </div>
      ))}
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
