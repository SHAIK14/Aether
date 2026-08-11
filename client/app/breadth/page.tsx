"use client";

import { useEffect, useState } from "react";
import { BreadthChart } from "@/components/market/BreadthChart";
import { AppShell } from "@/components/shell/AppShell";
import { api, type InternalsResponse } from "@/lib/api";

type Uni = "nifty50" | "nifty500" | "niftybank" | "all";

const UNIS: { id: Uni; label: string }[] = [
  { id: "nifty50", label: "50" },
  { id: "nifty500", label: "500" },
  { id: "niftybank", label: "Bank" },
  { id: "all", label: "All EQ" },
];

const WINDOWS = [63, 126, 252] as const;

export default function BreadthPage() {
  const [uni, setUni] = useState<Uni>("nifty500");
  const [sessions, setSessions] = useState<number>(126);
  const [data, setData] = useState<InternalsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void api
      .internals({ universe: uni, sessions })
      .then((r) => {
        if (!live) return;
        setData(r);
        setError(null);
      })
      .catch(() => {
        if (!live) return;
        setData(null);
        setError("Could not load internals. Is the API up?");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [uni, sessions]);

  const t = data?.today;
  const sma200 = data?.ma_lines.find((l) => l.id === "sma200");

  return (
    <AppShell dense>
      <div className="flex flex-col gap-2">
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="text-sm font-semibold">Market breadth</h1>
          <div className="flex rounded-md border border-border p-0.5">
            {UNIS.map((u) => {
              const on = uni === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setUni(u.id)}
                  className="rounded px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    background: on ? "var(--accent)" : "transparent",
                    color: on ? "var(--accent-ink)" : "var(--text-secondary)",
                  }}
                >
                  {u.label}
                </button>
              );
            })}
          </div>
          <div className="flex rounded-md border border-border p-0.5">
            {WINDOWS.map((w) => {
              const on = sessions === w;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => setSessions(w)}
                  className="rounded px-2 py-0.5 font-data text-[11px] font-semibold"
                  style={{
                    background: on ? "var(--accent)" : "transparent",
                    color: on ? "var(--accent-ink)" : "var(--text-secondary)",
                  }}
                >
                  {w}d
                </button>
              );
            })}
          </div>
          <span className="ml-auto font-data text-[10px] text-muted">
            {data?.asof ?? "—"}
            {data ? ` · ${data.universe_n.toLocaleString("en-IN")}` : ""}
          </span>
        </header>

        {error && <p className="rounded-md border border-border px-3 py-2 text-sm text-down">{error}</p>}
        {loading && !data && <p className="text-sm text-secondary">Counting advances…</p>}

        {t && (
          <div
            className="grid grid-cols-4 gap-px overflow-hidden rounded-xl sm:grid-cols-7"
            style={{ background: "var(--charcoal)" }}
          >
            <Stat k="Adv" v={String(t.adv)} />
            <Stat k="Dec" v={String(t.dec)} />
            <Stat k="Unc" v={String(t.unc)} />
            <Stat k="A/D" v={t.ratio ?? "—"} />
            <Stat k="Net" v={`${t.net > 0 ? "+" : ""}${t.net}`} tone={t.net >= 0 ? "up" : "down"} />
            <Stat k="NH" v={String(t.nh)} tone="up" />
            <Stat k="NL" v={String(t.nl)} tone="down" />
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          {data?.series.length ? (
            <BreadthChart series={data.series} />
          ) : (
            !loading && <p className="px-3 py-6 text-[12px] text-muted">No series. Ingest EOD + Nifty members.</p>
          )}
        </section>

        {data && data.ma_lines.length > 0 && (
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex flex-wrap items-baseline gap-2 border-b border-border px-3 py-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">Confirmation</h2>
              <span className="text-[12px] font-semibold">{data.ma_read}</span>
              <span className="font-data text-[10px] text-muted">
                {uni === "all" ? "All EQ" : "Nifty 500"} · % above own MA
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 p-3 sm:grid-cols-4">
              {data.ma_lines.map((ln) => {
                const n = ln.pct != null ? parseFloat(ln.pct) : 0;
                const fill =
                  ln.pct == null
                    ? "var(--track)"
                    : n >= 70
                      ? "var(--up)"
                      : n >= 50
                        ? "var(--text-primary)"
                        : n >= 30
                          ? "var(--text-muted)"
                          : "var(--down)";
                return (
                  <div key={ln.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">{ln.label}</span>
                      <span className="font-data text-[12px] font-semibold">{ln.pct != null ? `${ln.pct}%` : "—"}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-track">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, n))}%`, background: fill }} />
                    </div>
                    <div className="font-data mt-0.5 text-[10px] text-muted">
                      {ln.above}/{ln.total}
                    </div>
                  </div>
                );
              })}
            </div>
            {sma200 && (
              <p className="border-t border-border px-3 py-2 text-[10px] text-muted">
                SMA200 is the regime read. A/D line + NH/NL are the internals. Index can rise on a thin tape.
              </p>
            )}
          </section>
        )}

        <p className="text-[10px] text-muted">{data?.formula}</p>
      </div>
    </AppShell>
  );
}

function Stat({ k, v, tone }: { k: string; v: string; tone?: "up" | "down" }) {
  return (
    <div className="px-3 py-2.5" style={{ background: "var(--charcoal)", color: "#f5f5f2" }}>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">{k}</div>
      <div
        className="font-data text-[20px] font-semibold leading-none"
        style={{ color: tone === "up" ? "var(--up)" : tone === "down" ? "var(--down)" : "#f5f5f2" }}
      >
        {v}
      </div>
    </div>
  );
}
