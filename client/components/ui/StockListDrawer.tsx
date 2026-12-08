"use client";

/** A side drawer listing stocks (name, industry, day move, RS) with the list actions:
 * open all in the chart, copy. Used wherever a count opens its stocks. Esc closes. */

import { useEffect, useMemo, useState } from "react";
import { ListActions } from "@/components/ui/ListActions";
import { StockLink } from "@/components/stock/StockLink";
import { signed, type Tone } from "@/components/ui/kit";
import { useShariah } from "@/lib/shariah";

export type DrawerRow = { symbol: string; name: string | null; industry?: string | null; rs_rating?: number | null; change_pct?: number | null };
/** Optional custom columns (default: day move and RS). */
export type DrawerCol<R> = { label: string; value(r: R): { text: string; tone?: Tone } };
const TONE_CLS: Record<Tone, string> = { up: "text-up", down: "text-down", neutral: "text-secondary", accent: "text-accent", warn: "text-warning" };

export function StockListDrawer<R extends DrawerRow = DrawerRow>({ title, note, load, onClose, columns }: { title: string; note?: string; load: () => Promise<{ count: number; rows: R[] }>; onClose: () => void; columns?: DrawerCol<R>[] }) {
  const [d, setD] = useState<{ count: number; rows: R[] } | null>(null);
  const [err, setErr] = useState(false);
  const shariah = useShariah();
  useEffect(() => {
    load().then(setD).catch(() => setErr(true));
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
    // load is a fresh closure each render; the list is fetched once per open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rows = useMemo(() => (d?.rows ?? []).filter((r) => shariah.allowed(r.symbol)), [d, shariah]);
  const items = useMemo(() => rows.map((r) => ({ symbol: r.symbol, line: [r.industry, r.rs_rating != null ? `RS ${r.rs_rating}` : null].filter(Boolean).join(" · ") })), [rows]);
  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-[var(--overlay)]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-labelledby="stock-list-title" className="flex h-full w-[min(520px,100vw)] flex-col bg-surface shadow-[var(--shadow-popover)]">
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
          <div className="min-w-0">
            <h2 id="stock-list-title" className="t-heading text-primary">
              {title}
            </h2>
            <p className="t-caption mt-0.5">{d ? `${rows.length.toLocaleString("en-IN")} stocks${note ? ` · ${note}` : ""}` : "Loading…"}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {items.length > 0 && <ListActions name={title} items={items} />}
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-primary">
              ✕
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4" style={{ boxShadow: "inset 0 1px 0 var(--border)" }}>
          {columns && rows.length > 0 && (
            <div className="t-eyebrow sticky top-0 z-[1] flex gap-3 bg-surface px-2 py-2">
              <span className="flex-1">Company</span>
              {columns.map((c) => (
                <span key={c.label} className="w-16 whitespace-normal text-right">
                  {c.label}
                </span>
              ))}
            </div>
          )}
          {err && <p className="t-body px-2 py-4 text-secondary">Could not load this list.</p>}
          {d && rows.length === 0 && <p className="t-body px-2 py-4 text-secondary">No stocks here.</p>}
          <ul>
            {rows.map((r) => (
              <li key={r.symbol} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-hover">
                <div className="min-w-0 flex-1">
                  <StockLink symbol={r.symbol} className="text-[13px] font-semibold text-primary hover:underline" />
                  <div className="truncate text-[12px] text-muted" title={[r.name, r.industry].filter(Boolean).join(" · ")}>
                    {[r.name, r.industry].filter(Boolean).join(" · ")}
                  </div>
                </div>
                {columns ? (
                  columns.map((c) => {
                    const v = c.value(r);
                    return (
                      <span key={c.label} className={`num w-16 text-right text-[13px] font-semibold ${v.tone ? TONE_CLS[v.tone] : "text-primary"}`} title={c.label}>
                        {v.text}
                      </span>
                    );
                  })
                ) : (
                  <>
                    <span className={`num w-16 text-right text-[13px] font-semibold ${r.change_pct == null ? "text-muted" : r.change_pct >= 0 ? "text-up" : "text-down"}`}>{signed(r.change_pct, 2, "%")}</span>
                    <span className="num w-12 text-right text-[12px] text-muted">{r.rs_rating != null ? `RS ${r.rs_rating}` : "—"}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
