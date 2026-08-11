"use client";

import { useEffect, useState } from "react";
import { api, type MaBreadthResponse } from "@/lib/api";

type Uni = "nifty500" | "all";

export function MarketHealth({ compact }: { compact?: boolean }) {
  const [uni, setUni] = useState<Uni>("nifty500");
  const [data, setData] = useState<MaBreadthResponse | null>(null);

  useEffect(() => {
    let live = true;
    void api
      .maBreadth(uni)
      .then((r) => {
        if (live) setData(r);
      })
      .catch(() => {
        if (live) setData(null);
      });
    return () => {
      live = false;
    };
  }, [uni]);

  const sma200 = data?.lines.find((l) => l.id === "sma200");
  const pct = sma200?.pct != null ? parseFloat(sma200.pct) : null;

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">Market health</h2>
        <div className="flex rounded-md border border-border p-0.5">
          {(
            [
              ["nifty500", "Nifty 500"],
              ["all", "All EQ"],
            ] as const
          ).map(([id, label]) => {
            const on = uni === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setUni(id)}
                className="rounded px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  background: on ? "var(--accent)" : "transparent",
                  color: on ? "var(--accent-ink)" : "var(--text-secondary)",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
        <span className="ml-auto font-data text-[10px] text-muted">
          {data?.asof ?? "—"}
          {data ? ` · ${data.universe_n.toLocaleString("en-IN")}` : ""}
        </span>
      </div>

      {!data?.lines.length ? (
        <p className="px-3 py-3 text-[12px] text-muted">Need EOD metrics{uni === "nifty500" ? " + Nifty 500 members" : ""}.</p>
      ) : (
        <div className={compact ? "p-3" : "grid gap-3 p-3 lg:grid-cols-[200px_1fr]"}>
          <div
            className="rounded-lg px-3 py-2.5"
            style={{ background: "var(--charcoal)", color: "#f5f5f2" }}
          >
            <div className="text-[10px] font-semibold uppercase tracking-wide text-white/50">Above SMA200</div>
            <div className="font-data text-[28px] font-semibold leading-none text-accent">
              {pct != null ? `${pct.toFixed(1)}%` : "—"}
            </div>
            <div className="mt-1 text-[12px] font-semibold">{data.read}</div>
            <div className="font-data mt-0.5 text-[10px] text-white/40">
              {sma200 ? `${sma200.above} / ${sma200.total}` : ""}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
            {data.lines.map((ln) => (
              <MaMeter key={ln.id} line={ln} />
            ))}
          </div>

          {!compact && data.sectors.length > 0 && (
            <div className="col-span-full grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-2 sm:grid-cols-5">
              {data.sectors.map((s) => (
                <div key={s.sector} className="min-w-0">
                  <div className="truncate text-[10px] text-muted">{s.sector}</div>
                  <div className="font-data text-[12px] font-semibold">{s.sma200_pct != null ? `${s.sma200_pct}%` : "—"}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function MaMeter({ line }: { line: MaBreadthResponse["lines"][number] }) {
  const n = line.pct != null ? parseFloat(line.pct) : 0;
  const fill =
    line.pct == null ? "var(--track)" : n >= 70 ? "var(--up)" : n >= 50 ? "var(--text-primary)" : n >= 30 ? "var(--text-muted)" : "var(--down)";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">{line.label}</span>
        <span className="font-data text-[12px] font-semibold">{line.pct != null ? `${line.pct}%` : "—"}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-track">
        <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, n))}%`, background: fill }} />
      </div>
      <div className="font-data mt-0.5 text-[10px] text-muted">
        {line.above}/{line.total}
      </div>
    </div>
  );
}
