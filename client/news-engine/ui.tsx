/** Shared bits of the news kit: theme tokens (CSS variables with fallbacks, so the kit
 * follows the chart engine's --ce-* or the host's own colours), formatters and chips. */

import type { CSSProperties, ReactNode } from "react";

export const v = {
  text: "var(--ne-text, var(--ce-text, var(--text-primary, #1f2328)))",
  strong: "var(--ne-strong, var(--ce-text-strong, var(--text-primary, #0b0d10)))",
  muted: "var(--ne-muted, var(--ce-muted, var(--text-muted, #6b7280)))",
  border: "var(--ne-border, var(--ce-border, var(--border, #e5e7eb)))",
  panel: "var(--ne-panel, var(--ce-panel, var(--bg-surface, #ffffff)))",
  alt: "var(--ne-alt, var(--ce-panel-alt, var(--bg-raised, #f6f7f9)))",
  hover: "var(--ne-hover, var(--ce-hover, var(--bg-hover, #f1f3f5)))",
  up: "var(--ne-up, var(--ce-up, var(--up, #16a34a)))",
  down: "var(--ne-down, var(--ce-down, var(--down, #dc2626)))",
  warn: "var(--ne-warn, var(--warning, #d97706))",
  accent: "var(--ne-accent, var(--ce-accent, var(--accent, #2563eb)))",
};

export const tone = (n: number | null | undefined) => (n == null ? v.muted : n > 0 ? v.up : n < 0 ? v.down : v.muted);

export function pct(n: number | null | undefined, digits = 1): string {
  return n == null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
}

export function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  return same
    ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "2-digit" });
}

export function ago(s: number | null | undefined): string {
  if (s == null) return "—";
  if (s < 90) return `${Math.round(s)} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  if (s < 172800) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} d`;
}

export const SOURCE: Record<string, string> = {
  nse_ann: "NSE filing",
  bse_ann: "BSE filing",
  nse_pit: "NSE insider",
  nse_deals: "NSE deals",
  nse_board: "NSE board",
  nse_shp: "Shareholding",
  nse_fno_ban: "F&O ban",
  nse_surv: "Surveillance",
  news_rss: "News",
  google_news: "Google News",
  bing_news: "Bing News",
  nifty_idx: "Index changes",
  ipo_lockin: "IPO lock-ins",
  gov: "Government",
  sebi: "SEBI",
  db_board: "Board meetings",
  db_deals: "Bulk / block deals",
  db_docs: "Concall documents",
  db_fno_ban: "F&O ban list",
  db_insider: "Insider trades",
  db_pledge: "Promoter pledges",
};

export function Chip({ children, color, title, style }: { children: ReactNode; color?: string; title?: string; style?: CSSProperties }) {
  return (
    <span
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 3,
        padding: "0 6px",
        height: 18,
        borderRadius: 9,
        fontSize: 10.5,
        fontWeight: 600,
        whiteSpace: "nowrap",
        color: color ?? v.muted,
        border: `1px solid ${v.border}`,
        background: v.alt,
        ...style,
      }}
    >
      {children}
    </span>
  );
}

export function Priority({ p }: { p: number }) {
  const c = p >= 70 ? v.down : p >= 50 ? v.warn : p >= 30 ? v.accent : v.muted;
  return (
    <span title="Priority 0-100: base for the type, plus size, source trust and novelty" style={{ minWidth: 24, textAlign: "center", fontSize: 11, fontWeight: 700, color: c, fontVariantNumeric: "tabular-nums" }}>
      {p}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div style={{ padding: 16, color: v.muted, fontSize: 12 }}>{children}</div>;
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <b style={{ fontSize: 12, color: v.strong }}>{title}</b>
        <span style={{ flex: 1 }} />
        {right}
      </div>
      {children}
    </div>
  );
}
