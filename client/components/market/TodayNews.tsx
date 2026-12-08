"use client";

/** Today: what companies filed since the last close (by type), and the newest concalls.
 * Both come from the news engine and the concall reader; rules only, no AI wording.
 * A call opens straight into the chart's Concall tab for that stock. */

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { StockLink } from "@/components/stock/StockLink";
import { Card, SectionHead, Segmented } from "@/components/ui/kit";
import { useShariah } from "@/lib/shariah";

type Item = { bucket: string; symbol: string | null; name: string | null; label: string; line: string | null; title: string | null; published_at: string; priority: number; direction: number; url: string | null; story_id: string; confirmed?: boolean };
type Ann = { since: string; count: number; buckets: { key: string; label: string; count: number }[]; items: Item[] };
type Call = { symbol: string; name: string; date: string; url: string | null; headline: string | null; topic: string | null; guidance: "Raised" | "Held" | "Cut" | "Mixed" | null };

const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...(today ? {} : { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit", hour12: false });
};

/** The engine's line without "SYMBOL · " and the label it already shows. */
function text(i: Item): string {
  const parts = (i.line ?? "").split(" · ").filter((p, k) => !(k === 0 && p === i.symbol) && !/^unconfirmed/i.test(p) && p !== i.label);
  const line = parts.join(" · ");
  const t = i.title && i.title.length > line.length + 10 ? i.title : null;
  return t ?? (line || i.title || i.label);
}

export function Announcements() {
  const [d, setD] = useState<Ann | null>(null);
  const [bucket, setBucket] = useState("all");
  const [order, setOrder] = useState<"big" | "new">("big");
  const [more, setMore] = useState(false);
  const shariah = useShariah();
  useEffect(() => {
    fetch("/api/v1/market/announcements")
      .then((r) => (r.ok ? (r.json() as Promise<Ann>) : null))
      .then(setD)
      .catch(() => setD(null));
  }, []);
  const list = useMemo(() => {
    const items = (d?.items ?? []).filter((i) => i.symbol && shariah.allowed(i.symbol) && (bucket === "all" || i.bucket === bucket));
    return [...items].sort((a, b) => (order === "big" ? b.priority - a.priority : b.published_at.localeCompare(a.published_at)));
  }, [d, bucket, order, shariah]);
  if (!d || !d.count) return null;
  const labelOf = Object.fromEntries(d.buckets.map((b) => [b.key, b.label]));
  const shown = list.slice(0, more ? 40 : 10);
  return (
    <section className="flex flex-col gap-4">
      <SectionHead
        title="Today's announcements"
        hint={`What companies filed since the close on ${new Date(d.since).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, 15:30. Routine filings are left out.`}
        actions={<Segmented label="Order" value={order} onChange={setOrder} options={[{ id: "big", label: "Biggest first" }, { id: "new", label: "Latest first" }]} />}
      />
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Type">
        {[{ key: "all", label: "All", count: d.count }, ...d.buckets].map((b) => {
          const on = b.key === bucket;
          return (
            <button
              key={b.key}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!b.count}
              onClick={() => {
                setBucket(b.key);
                setMore(false);
              }}
              className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-[550] transition-colors duration-150 disabled:opacity-40 ${on ? "bg-surface text-primary shadow-[var(--shadow-border-hover)]" : "bg-hover text-secondary hover:text-primary"} ${b.key === "red_flags" && b.count ? "text-down" : ""}`}
            >
              {b.label}
              <span className="num text-[12px] text-muted">{b.count}</span>
            </button>
          );
        })}
      </div>
      <Card className="overflow-hidden">
        <ul>
          {shown.map((i) => (
            <li key={i.story_id} className="grid grid-cols-[110px_1fr_auto] items-start gap-4 px-5 py-3 hover:bg-hover" style={{ boxShadow: "inset 0 -1px 0 var(--border)" }}>
              <div className="min-w-0">
                {i.symbol && <StockLink symbol={i.symbol} className="text-[13px] font-semibold text-primary hover:underline" />}
                <div className="t-caption truncate">{labelOf[i.bucket] ?? i.label}</div>
              </div>
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className={`t-label shrink-0 ${i.direction > 0 ? "text-up" : i.direction < 0 ? "text-down" : "text-secondary"}`}>{i.label}</span>
                  {i.confirmed === false && <span className="t-caption shrink-0 text-warning">news only</span>}
                </div>
                <Link href={`/news?story=${encodeURIComponent(i.story_id)}`} className="t-body line-clamp-2 text-secondary hover:text-primary">
                  {text(i)}
                </Link>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="num text-[12px] text-muted">{when(i.published_at)}</span>
                {i.url && (
                  <a href={i.url} target="_blank" rel="noreferrer" className="t-caption hover:text-primary hover:underline">
                    Source ↗
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between px-5 py-3">
          <span className="t-caption num">
            {shown.length} of {list.length}
          </span>
          <span className="flex gap-4">
            {list.length > shown.length && (
              <button type="button" onClick={() => setMore(true)} className="t-label text-accent hover:underline">
                Show more
              </button>
            )}
            <Link href="/news" className="t-label text-accent hover:underline">
              All news →
            </Link>
          </span>
        </div>
      </Card>
    </section>
  );
}

const GUIDE: Record<string, string> = { Raised: "bg-up-soft text-up", Held: "bg-hover text-secondary", Cut: "bg-down-soft text-down", Mixed: "bg-hover text-warning" };

/** Open the chart on this stock with the Concall tab selected. */
function openCall(symbol: string) {
  try {
    localStorage.setItem("ce-stock-tab", "concall");
  } catch {
    // storage blocked: the chart opens on its last tab
  }
  window.open(`/chart?symbol=${encodeURIComponent(symbol)}`, "_blank");
}

export function LatestCalls() {
  const [calls, setCalls] = useState<Call[] | null>(null);
  useEffect(() => {
    fetch("/api/v1/market/latest-calls?limit=10")
      .then((r) => (r.ok ? (r.json() as Promise<{ calls: Call[] }>) : null))
      .then((x) => setCalls(x?.calls ?? []))
      .catch(() => setCalls([]));
  }, []);
  if (!calls?.length) return null;
  return (
    <section className="flex flex-col gap-4">
      <SectionHead title="Latest concalls" hint="The newest earnings calls read: management's own words on guidance, orders, capacity and margins. Raised, held or cut compares targets with the call before." />
      <Card className="overflow-hidden">
        <ul>
          {calls.map((c) => (
            <li key={`${c.symbol}${c.date}`} className="grid grid-cols-[110px_1fr_auto] items-start gap-4 px-5 py-3 hover:bg-hover" style={{ boxShadow: "inset 0 -1px 0 var(--border)" }}>
              <div className="min-w-0">
                <StockLink symbol={c.symbol} className="text-[13px] font-semibold text-primary hover:underline" />
                <div className="t-caption truncate" title={c.name}>
                  {c.name}
                </div>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {c.topic && <span className="t-label text-secondary">{c.topic}</span>}
                  {c.guidance && <span className={`inline-flex h-5 items-center rounded px-1.5 text-[11px] font-semibold ${GUIDE[c.guidance]}`}>Guidance {c.guidance.toLowerCase()}</span>}
                </div>
                {c.headline && <p className="t-body line-clamp-2 text-secondary">“{c.headline}”</p>}
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="num text-[12px] text-muted">{new Date(`${c.date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                <button type="button" onClick={() => openCall(c.symbol)} className="t-caption hover:text-primary hover:underline">
                  Call in chart ↗
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
