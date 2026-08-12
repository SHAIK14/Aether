"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { DeskActions } from "@/components/ui/DeskActions";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type CorpDoc, type EarningsEvent } from "@/lib/api";
import { downloadCsv } from "@/lib/exportDesk";
import { StockLink } from "@/components/stock/StockLink";
import { Q_COLOR, ymdLocal } from "@/lib/earnings";
import { changeClass, fmtPct } from "@/lib/format";

const QUALITY = ["excellent", "great", "good", "ok", "weak"] as const;

function monthBounds(anchor: Date): { from: string; to: string; label: string } {
  const y = anchor.getFullYear();
  const m = anchor.getMonth();
  const from = new Date(y, m, 1);
  const to = new Date(y, m + 1, 0);
  return {
    from: ymdLocal(from),
    to: ymdLocal(to),
    label: from.toLocaleString("en-IN", { month: "short", year: "numeric" }),
  };
}

function QualityBar({ counts }: { counts: Record<string, number> }) {
  const total = QUALITY.reduce((s, k) => s + (counts[k] ?? 0), 0);
  if (!total) return null;
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-page">
      {QUALITY.map((k) => {
        const n = counts[k] ?? 0;
        if (!n) return null;
        return (
          <div
            key={k}
            title={`${k}: ${n}`}
            style={{ width: `${(n / total) * 100}%`, background: Q_COLOR[k] }}
          />
        );
      })}
    </div>
  );
}

function DayHeat({ events }: { events: EarningsEvent[] }) {
  if (!events.length) return null;
  const counts: Record<string, number> = {};
  for (const e of events) {
    const k = e.status === "scheduled" ? "upcoming" : (e.quality ?? "unrated");
    counts[k] = (counts[k] ?? 0) + 1;
  }
  const total = events.length;
  return (
    <div className="mt-1.5 flex h-1 w-full overflow-hidden rounded-full">
      {[...QUALITY, "unrated", "upcoming"].map((k) => {
        const n = counts[k] ?? 0;
        if (!n) return null;
        return (
          <div
            key={k}
            style={{
              width: `${(n / total) * 100}%`,
              background:
                k === "upcoming" ? "var(--text-muted)" : k === "unrated" ? "var(--border)" : Q_COLOR[k],
              opacity: k === "upcoming" ? 0.6 : 1,
            }}
          />
        );
      })}
    </div>
  );
}

function yoyPct(raw: string | null): string {
  if (raw == null) return "—";
  return fmtPct(parseFloat(raw) * 100);
}

function pp(raw: string | null): string {
  if (raw == null) return "—";
  const n = parseFloat(raw);
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(1)}pp`;
}

export default function EarningsPage() {
  const [anchor, setAnchor] = useState(() => new Date());
  const [events, setEvents] = useState<EarningsEvent[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [formula, setFormula] = useState("");
  const [tab, setTab] = useState<"filed" | "docs">("filed");
  const [docs, setDocs] = useState<CorpDoc[]>([]);
  const [qFilter, setQFilter] = useState<string>("all");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  const bounds = useMemo(() => monthBounds(anchor), [anchor]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, docsRes] = await Promise.all([
        api.earningsCalendar({ from: bounds.from, to: bounds.to }),
        api.documents({ from: bounds.from, to: bounds.to }).catch(() => ({ rows: [] as CorpDoc[] })),
      ]);
      setEvents(res.events);
      setCounts(res.counts);
      setFormula(res.formula);
      setDocs(docsRes.rows);
    } catch {
      setError("Could not load earnings calendar.");
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [bounds.from, bounds.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    if (qFilter === "all") return events;
    if (qFilter === "upcoming") return events.filter((e) => e.status === "scheduled");
    if (qFilter === "unrated") return events.filter((e) => !e.quality && e.status !== "scheduled");
    return events.filter((e) => e.quality === qFilter);
  }, [events, qFilter]);

  const byDay = useMemo(() => {
    const map = new Map<string, EarningsEvent[]>();
    for (const e of shown) {
      const list = map.get(e.broadcast_date) ?? [];
      list.push(e);
      map.set(e.broadcast_date, list);
    }
    return map;
  }, [shown]);

  const grid = useMemo(() => {
    const start = new Date(`${bounds.from}T00:00:00`);
    const pad = (start.getDay() + 6) % 7; // Monday first
    const days: Array<{ iso: string; n: number } | null> = [];
    for (let i = 0; i < pad; i++) days.push(null);
    const last = new Date(`${bounds.to}T00:00:00`).getDate();
    for (let d = 1; d <= last; d++) {
      const iso = `${bounds.from.slice(0, 8)}${String(d).padStart(2, "0")}`;
      days.push({ iso, n: d });
    }
    return days;
  }, [bounds.from, bounds.to]);

  const shiftMonth = (dir: number) => {
    setSelectedDay(null);
    setAnchor((a) => new Date(a.getFullYear(), a.getMonth() + dir, 1));
  };

  const tableRows = useMemo(
    () => (selectedDay ? shown.filter((e) => e.broadcast_date === selectedDay) : shown),
    [shown, selectedDay]
  );

  const sync = async () => {
    setSyncing(true);
    setSyncNote(null);
    try {
      const [r, d] = await Promise.all([
        api.earningsIngest({ days: 21 }),
        api.documentsIngest({ days: 14 }).catch(() => null),
      ]);
      setSyncNote(
        `Filings ${r.listed} · new ${r.new_filings} · saved ${r.upserted}` +
          (d ? ` · docs ${d.upserted} · join ${d.joins}` : "")
      );
      await load();
    } catch {
      setSyncNote("Ingest failed — NSE may be blocking. Retry from terminal.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <AppShell dense>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="button" className="rounded-lg border border-border px-2 py-1 text-sm" onClick={() => shiftMonth(-1)}>
            ←
          </button>
          <span className="font-mono text-sm font-semibold">{bounds.label}</span>
          <button type="button" className="rounded-lg border border-border px-2 py-1 text-sm" onClick={() => shiftMonth(1)}>
            →
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border p-0.5">
            {(
              [
                ["filed", "Filed"],
                ["docs", "PPT / call"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="rounded px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  background: tab === id ? "var(--accent)" : "transparent",
                  color: tab === id ? "var(--accent-ink)" : "var(--text-secondary)",
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing}
            className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink disabled:opacity-50"
          >
            {syncing ? "Pulling NSE…" : "Pull filings"}
          </button>
          <DeskActions
            symbols={shown.map((e) => e.symbol)}
            onExport={() =>
              downloadCsv(
                `earnings-${bounds.from}`,
                ["symbol", "date", "quality", "sales_yoy", "opm_yoy_pp", "sales_cr", "pat_cr", "sector"],
                shown.map((e) => [
                  e.symbol,
                  e.broadcast_date,
                  e.quality,
                  e.sales_yoy,
                  e.opm_yoy_pp,
                  e.sales_cr,
                  e.pat_cr,
                  e.sector,
                ])
              )
            }
          />
        </div>
      </div>

      {tab === "docs" && (
        <section className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted">
                <th className="px-3 py-2">Symbol</th>
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Kind</th>
                <th className="px-3 py-2">Title</th>
                <th className="px-3 py-2">Links</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.nse_url} className="border-b border-border/70">
                  <td className="px-3 py-1.5 font-data font-semibold">
                    <StockLink symbol={d.symbol} />
                  </td>
                  <td className="px-3 py-1.5 font-data text-[11px] text-muted">
                    {d.broadcast_at ? d.broadcast_at.slice(0, 16).replace("T", " ") : "—"}
                  </td>
                  <td className="px-3 py-1.5 text-[11px] uppercase text-muted">{d.kind}</td>
                  <td className="max-w-[420px] truncate px-3 py-1.5 text-[12px]" title={d.title}>
                    {d.title}
                  </td>
                  <td className="px-3 py-1.5 text-[11px]">
                    <a href={d.nse_url} target="_blank" rel="noreferrer" className="text-secondary hover:text-primary">
                      NSE
                    </a>
                    {d.join_url && (
                      <>
                        {" · "}
                        <a href={d.join_url} target="_blank" rel="noreferrer" className="text-secondary hover:text-primary">
                          Join
                        </a>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!docs.length && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-[12px] text-muted">
                    No presentations / calls this month. Pull filings to scan announcements.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {syncNote && <p className="mt-2 text-[12px] text-muted">{syncNote}</p>}
      {error && <p className="mt-2 text-sm text-down">{error}</p>}

      {tab === "filed" && (
      <>
      <div className="mt-3 rounded-xl border border-border bg-surface p-3">
        <div className="flex items-baseline justify-between">
          <span className="font-mono text-[11px] uppercase tracking-wide text-muted">
            {bounds.label} print quality
          </span>
          <span className="font-mono text-[11px] text-muted">
            {counts.filed ?? 0} filed
            {(counts.upcoming ?? 0) > 0 && ` · ${counts.upcoming} upcoming`}
          </span>
        </div>
        <div className="mt-2">
          <QualityBar counts={counts} />
        </div>
        <div className="mt-2.5 flex flex-wrap gap-2 text-[12px] font-mono">
          <button
            type="button"
            onClick={() => setQFilter("all")}
            className="rounded-md border border-border px-2 py-0.5"
            style={{
              background: qFilter === "all" ? "var(--accent)" : "transparent",
              color: qFilter === "all" ? "var(--accent-ink)" : undefined,
            }}
          >
            all
          </button>
          {QUALITY.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setQFilter(k)}
              className="rounded-md border px-2 py-0.5 capitalize"
              style={{
                borderColor: Q_COLOR[k],
                color: qFilter === k ? "var(--accent-ink)" : Q_COLOR[k],
                background: qFilter === k ? Q_COLOR[k] : "transparent",
              }}
            >
              {k} {counts[k] ?? 0}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setQFilter("unrated")}
            className="rounded-md border border-border px-2 py-0.5 text-muted"
            style={{
              background: qFilter === "unrated" ? "var(--border)" : "transparent",
            }}
          >
            no YoY {counts.unrated ?? 0}
          </button>
          <button
            type="button"
            onClick={() => setQFilter("upcoming")}
            className="rounded-md border border-dashed px-2 py-0.5 text-muted"
            style={{
              borderColor: "var(--text-muted)",
              background: qFilter === "upcoming" ? "var(--border)" : "transparent",
            }}
          >
            upcoming {counts.upcoming ?? 0}
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-1.5">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="px-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
            {d}
          </div>
        ))}
        {grid.map((cell, i) => {
          if (!cell) return <div key={`p${i}`} />;
          const dayEvents = byDay.get(cell.iso) ?? [];
          const isSelected = selectedDay === cell.iso;
          const preview = dayEvents.slice(0, 3);
          return (
            <button
              type="button"
              key={cell.iso}
              onClick={() => setSelectedDay(isSelected ? null : cell.iso)}
              disabled={dayEvents.length === 0}
              className="min-h-[80px] rounded-lg border p-1.5 text-left transition-colors disabled:cursor-default"
              style={{
                borderColor: isSelected ? "var(--accent)" : "var(--border)",
                borderWidth: isSelected ? 2 : 1,
                background: isSelected ? "var(--bg-selected)" : "var(--surface)",
              }}
            >
              <div className="flex justify-between font-mono text-[11px] text-muted">
                <span>{cell.n}</span>
                {dayEvents.length > 0 && (
                  <span className={isSelected ? "font-semibold text-primary" : ""}>
                    {dayEvents.length}
                  </span>
                )}
              </div>
              <DayHeat events={dayEvents} />
              {preview.length > 0 && (
                <div className="mt-1.5 flex flex-col gap-0.5">
                  {preview.map((e, i) => (
                    <span
                      key={`${e.symbol}-${e.broadcast_at ?? e.broadcast_date}-${e.period_end}-${i}`}
                      className="truncate font-mono text-[10px] font-medium"
                      style={{
                        color: e.quality ? Q_COLOR[e.quality] : "var(--text-muted)",
                        opacity: e.status === "scheduled" ? 0.65 : 1,
                        fontStyle: e.status === "scheduled" ? "italic" : "normal",
                      }}
                    >
                      {e.symbol}
                    </span>
                  ))}
                  {dayEvents.length > preview.length && (
                    <span className="font-mono text-[10px] text-muted">
                      +{dayEvents.length - preview.length} more — click to open
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-5 overflow-x-auto">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] uppercase tracking-wide text-muted">
            {selectedDay
              ? `${selectedDay} · ${tableRows.length}`
              : `${bounds.label} · ${tableRows.length}`}
          </span>
          {selectedDay && (
            <button
              type="button"
              onClick={() => setSelectedDay(null)}
              className="rounded-md border border-border px-2 py-0.5 font-mono text-[11px] text-secondary hover:text-primary"
            >
              Clear day ×
            </button>
          )}
        </div>
        <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wide text-muted">
              <th className="py-2 pr-3">Symbol</th>
              <th className="py-2 pr-3">Date</th>
              <th className="py-2 pr-3">Period</th>
              <th className="py-2 pr-3">Tag</th>
              <th className="py-2 pr-3">Sales YoY</th>
              <th className="py-2 pr-3">OPM YoY</th>
              <th className="py-2 pr-3">Sales ₹Cr</th>
              <th className="py-2 pr-3">PAT ₹Cr</th>
              <th className="py-2 pr-3">Src</th>
              <th className="py-2 pr-3">Sector</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={10} className="py-10">
                  <DeskLoader label="Loading filings" variant="inline" className="justify-center" />
                </td>
              </tr>
            )}
            {!loading && tableRows.length === 0 && (
              <tr>
                <td colSpan={10} className="py-6 text-muted">
                  {selectedDay
                    ? "No filings match this filter on the selected day."
                    : "No NSE broadcasts in this month. Pull filings (last 21 days) while results week is live."}
                </td>
              </tr>
            )}
            {tableRows.map((e, i) => (
              <tr
                key={`${e.symbol}-${e.broadcast_at ?? e.broadcast_date}-${e.period_end}-${e.source}-${i}`}
                className="border-b border-border/70"
              >
                <td className="py-1.5 pr-3 font-mono font-semibold">
                  <StockLink symbol={e.symbol} />
                </td>
                <td className="py-1.5 pr-3 font-mono text-muted">
                  {e.status === "scheduled" ? "due " : ""}
                  {e.broadcast_date.slice(5)}
                </td>
                <td className="py-1.5 pr-3 font-mono text-muted">
                  {e.status === "scheduled" ? "—" : (e.fiscal_quarter ?? e.period_end.slice(0, 7))}
                </td>
                <td className="py-1.5 pr-3">
                  <span
                    className="rounded px-1.5 py-0.5 text-[11px] capitalize"
                    style={{
                      color: e.quality ? Q_COLOR[e.quality] : "var(--text-muted)",
                      border: `1px ${e.status === "scheduled" ? "dashed" : "solid"} ${
                        e.quality ? Q_COLOR[e.quality] : "var(--border)"
                      }`,
                    }}
                  >
                    {e.status === "scheduled" ? "upcoming" : (e.quality ?? "—")}
                  </span>
                </td>
                <td className={`py-1.5 pr-3 font-mono ${e.sales_yoy ? changeClass(e.sales_yoy) : ""}`}>
                  {yoyPct(e.sales_yoy)}
                </td>
                <td className={`py-1.5 pr-3 font-mono ${e.opm_yoy_pp ? changeClass(e.opm_yoy_pp) : ""}`}>
                  {pp(e.opm_yoy_pp)}
                </td>
                <td className="py-1.5 pr-3 font-mono">{e.sales_cr ?? "—"}</td>
                <td className="py-1.5 pr-3 font-mono">{e.pat_cr ?? "—"}</td>
                <td className="py-1.5 pr-3 font-mono text-[11px] text-muted">{e.source}</td>
                <td className="py-1.5 pr-3 text-muted">{e.sector ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {formula && <p className="mt-3 max-w-3xl text-[11px] leading-relaxed text-muted">{formula}</p>}
      </>
      )}
    </AppShell>
  );
}
