"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SparkAd } from "@/components/market/BreadthChart";
import { api, type InternalsResponse } from "@/lib/api";

export function InternalsStrip({
  compact,
  data: injected,
  waiting,
}: {
  compact?: boolean;
  data?: InternalsResponse | null;
  waiting?: boolean;
}) {
  const [fetched, setFetched] = useState<InternalsResponse | null>(null);
  const [done, setDone] = useState(injected !== undefined);

  useEffect(() => {
    if (injected !== undefined) {
      setDone(true);
      return;
    }
    let live = true;
    void api
      .internals({ universe: "nifty500", sessions: compact ? 63 : 126 })
      .then((r) => {
        if (live) {
          setFetched(r);
          setDone(true);
        }
      })
      .catch(() => {
        if (live) {
          setFetched(null);
          setDone(true);
        }
      });
    return () => {
      live = false;
    };
  }, [compact, injected]);

  const data = injected !== undefined ? injected : fetched;
  const t = data?.today;
  const sma200 = data?.ma_lines.find((l) => l.id === "sma200");

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">Internals</h2>
        <span className="font-data text-[10px] text-muted">Nifty 500 · {data?.asof ?? "—"}</span>
        <Link href="/breadth" className="ml-auto text-[11px] font-medium text-secondary hover:text-primary">
          Full desk
        </Link>
      </div>

      {!t ? (
        <p className="px-3 py-3 text-[12px] text-muted">
          {waiting || !done ? "Loading internals…" : "Need EOD + Nifty 500 members."}
        </p>
      ) : compact ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-2 px-3 py-2">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className={`font-data text-[26px] font-semibold leading-none tabular-nums ${t.net >= 0 ? "text-up" : "text-down"}`}>
              {t.net > 0 ? "+" : ""}
              {t.net}
            </span>
            <span className="font-data text-[13px] text-secondary">
              {t.adv} <span className="text-muted">/</span> {t.dec}
            </span>
            <span className="font-data text-[11px] text-muted">
              NH {t.nh} · NL {t.nl}
            </span>
          </div>
          {data && <SparkAd series={data.series} className="h-12 min-w-0 w-full" />}
          {data && data.series.length > 0 && (
            <p className="font-data text-[11px] text-muted">
              {t.net > 0 ? "+" : ""}
              {t.net} net · {data.series.filter((d) => d.net > 0).length} of {data.series.length} sessions
              advancing
            </p>
          )}
        </div>
      ) : (
        <div className="grid gap-3 p-3 lg:grid-cols-[1fr_200px]">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
            <Num k="Net" v={`${t.net > 0 ? "+" : ""}${t.net}`} tone={t.net >= 0 ? "up" : "down"} hero />
            <Num k="Adv" v={String(t.adv)} />
            <Num k="Dec" v={String(t.dec)} />
            <Num k="A/D" v={t.ratio ?? "—"} />
            <Num k="NH" v={String(t.nh)} tone="up" />
            <Num k="NL" v={String(t.nl)} tone="down" />
            {data && <SparkAd series={data.series} className="mb-0.5 h-8 w-36" />}
          </div>
          <div className="rounded-lg px-3 py-2" style={{ background: "var(--charcoal)", color: "#f5f5f2" }}>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-white/50">Above SMA200</div>
            <div className="font-data text-[22px] font-semibold leading-none text-accent">
              {sma200?.pct != null ? `${sma200.pct}%` : "—"}
            </div>
            <div className="mt-1 text-[11px] font-semibold">{data?.ma_read}</div>
          </div>
        </div>
      )}
    </section>
  );
}

function Num({ k, v, tone, hero }: { k: string; v: string; tone?: "up" | "down"; hero?: boolean }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">{k}</div>
      <div
        className={`font-data font-semibold leading-none tabular-nums ${hero ? "text-[24px]" : "text-[18px]"} ${
          tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""
        }`}
      >
        {v}
      </div>
    </div>
  );
}
