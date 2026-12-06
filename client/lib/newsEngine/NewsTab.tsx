"use client";

/** The news engine as a chart side tab, for the open stock: its stories with what each
 * did, the earnings cockpit, management's promises and what is coming. */

import { useEffect, useMemo, useState } from "react";
import type { WorkspaceTabContext } from "@/chart-engine";
import { CalendarList, EarningsCockpit, Empty, EventRow, PromiseTable, StoryView, newsTheme as v, type Cockpit, type NewsEvent, type Promises, type CalendarItem } from "@/news-engine";
import { createAetherNewsFeed } from "./aetherNewsFeed";
import { NewsAlertButton } from "./NewsAlertButton";

type View = "stories" | "earnings" | "promises" | "coming";

export function NewsTab({ ctx }: { ctx: WorkspaceTabContext }) {
  return <StockNews symbol={ctx.activeSymbol} onSymbol={ctx.openSymbol} />;
}

/** One stock through the news engine: its stories (with what each did and what such
 * events usually do), the earnings view, management's promises and what is coming.
 * Used by the chart's side tab and the stock page. */
export function StockNews({ symbol, onSymbol, maxHeight }: { symbol: string | null; onSymbol?: (s: string) => void; maxHeight?: number }) {
  const feed = useMemo(() => createAetherNewsFeed(), []);
  const sym = symbol;
  const [view, setView] = useState<View>("stories");
  const [events, setEvents] = useState<NewsEvent[] | null>(null);
  const [upcoming, setUpcoming] = useState<CalendarItem[]>([]);
  const [cockpit, setCockpit] = useState<Cockpit | null | undefined>(undefined);
  const [promises, setPromises] = useState<Promises | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [minP, setMinP] = useState(30);

  useEffect(() => {
    if (!sym) return;
    let on = true;
    setEvents(null);
    setOpen(null);
    setCockpit(undefined);
    setPromises(null);
    feed
      .timeline(sym)
      .then((t) => {
        if (!on) return;
        setEvents(t.events);
        setUpcoming(t.upcoming);
      })
      .catch(() => on && setEvents([]));
    return () => {
      on = false;
    };
  }, [feed, sym]);

  useEffect(() => {
    if (!sym) return;
    let on = true;
    if (view === "earnings" && cockpit === undefined) feed.earnings(sym).then((c) => on && setCockpit(c));
    if (view === "promises" && !promises) feed.promises(sym).then((p) => on && setPromises(p));
    return () => {
      on = false;
    };
  }, [feed, sym, view, cockpit, promises]);

  if (!sym) return <Empty>Open a stock.</Empty>;
  const shown = (events ?? []).filter((e) => e.priority >= minP);
  return (
    <div style={{ display: "grid", gridTemplateRows: "auto 1fr", height: maxHeight ? undefined : "100%", maxHeight, minHeight: 0, color: v.text }}>
      <div style={{ display: "flex", gap: 4, padding: 8, borderBottom: `1px solid ${v.border}`, alignItems: "center", flexWrap: "wrap" }}>
        {(["stories", "earnings", "promises", "coming"] as View[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setView(k);
              setOpen(null);
            }}
            style={{ height: 24, padding: "0 8px", borderRadius: 6, border: `1px solid ${v.border}`, background: view === k ? v.hover : "transparent", color: "inherit", cursor: "pointer", fontSize: 11.5, fontWeight: view === k ? 650 : 500 }}
          >
            {k === "stories" ? "Stories" : k === "earnings" ? "Earnings" : k === "promises" ? "Promises" : `Coming${upcoming.length ? ` (${upcoming.length})` : ""}`}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <NewsAlertButton symbol={sym} />
        {view === "stories" && !open && (
          <label style={{ fontSize: 11, color: v.muted, display: "flex", gap: 4, alignItems: "center" }}>
            min
            <select value={minP} onChange={(e) => setMinP(Number(e.target.value))} style={{ fontSize: 11 }}>
              {[0, 15, 30, 50, 70].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div style={{ overflow: "auto", minHeight: 0 }}>
        {view === "stories" &&
          (open ? (
            <div>
              <button type="button" onClick={() => setOpen(null)} style={{ margin: "8px 10px 0", border: 0, background: "transparent", color: v.accent, cursor: "pointer", fontSize: 12 }}>
                ← All stories
              </button>
              <StoryView feed={feed} storyId={open} onSymbol={onSymbol} />
            </div>
          ) : events == null ? (
            <Empty>Loading…</Empty>
          ) : shown.length ? (
            shown.map((e) => <EventRow key={e.id} e={e} compact onSelect={(x) => setOpen(x.story_id)} />)
          ) : (
            <Empty>No stories at this priority in the last two years.</Empty>
          ))}
        {view === "earnings" && <div style={{ padding: 10 }}>{cockpit === undefined ? <Empty>Loading…</Empty> : <EarningsCockpit data={cockpit} />}</div>}
        {view === "promises" && <div style={{ padding: 10 }}>{promises ? <PromiseTable data={promises} /> : <Empty>Loading…</Empty>}</div>}
        {view === "coming" && <div style={{ padding: 10 }}><CalendarList items={upcoming} /></div>}
      </div>
    </div>
  );
}
