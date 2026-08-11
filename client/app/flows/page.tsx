"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { api, type FlowsResponse } from "@/lib/api";

export default function FlowsPage() {
  const [data, setData] = useState<FlowsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.flows(63));
      setError(null);
    } catch {
      setError("No FII tape yet. Sync NSE after the cash session.");
      setData(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sync = async () => {
    setSyncing(true);
    try {
      const r = await api.flowsIngest();
      setNote(`NSE ${r.asof ?? "—"}`);
      await load();
    } catch {
      setNote("NSE blocked the pull.");
    } finally {
      setSyncing(false);
    }
  };

  const t = data?.today;
  const fii = t?.fii_net_cr != null ? parseFloat(t.fii_net_cr) : null;
  const dii = t?.dii_net_cr != null ? parseFloat(t.dii_net_cr) : null;

  return (
    <AppShell dense>
      <div className="flex flex-col gap-2">
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="text-sm font-semibold">FII / DII</h1>
          <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing}
            className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-accent-ink disabled:opacity-50"
          >
            {syncing ? "Pulling…" : "Sync NSE"}
          </button>
          <span className="ml-auto font-data text-[10px] text-muted">
            {data?.asof ?? "—"}
            {t?.provisional ? " · provisional" : ""}
          </span>
        </header>
        {note && <p className="text-[12px] text-muted">{note}</p>}
        {error && <p className="text-sm text-down">{error}</p>}

        {t && (
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl sm:grid-cols-4" style={{ background: "var(--charcoal)" }}>
            <Stat k="FII net" v={fmtCr(t.fii_net_cr)} tone={tone(fii)} />
            <Stat k="DII net" v={fmtCr(t.dii_net_cr)} tone={tone(dii)} />
            <Stat k="FII buy" v={fmtCr(t.fii_buy_cr)} />
            <Stat k="FII sell" v={fmtCr(t.fii_sell_cr)} />
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-baseline justify-between px-3 pt-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">FII net ₹Cr</span>
            <span className="text-[10px] text-muted">bars · last {data?.series.length ?? 0} prints</span>
          </div>
          {data && data.series.length > 1 ? <NetBars series={data.series} /> : <p className="px-3 py-8 text-[12px] text-muted">Need more sessions.</p>}
        </section>
        <p className="text-[10px] text-muted">{data?.formula}</p>
      </div>
    </AppShell>
  );
}

function NetBars({ series }: { series: FlowsResponse["series"] }) {
  const vals = series.map((d) => (d.fii_net_cr != null ? parseFloat(d.fii_net_cr) : 0));
  const max = Math.max(1, ...vals.map((v) => Math.abs(v)));
  const W = 920;
  const H = 140;
  const mid = H / 2;
  const n = vals.length;
  const w = Math.max(1.2, (W / n) * 0.7);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" preserveAspectRatio="none">
      <line x1={0} x2={W} y1={mid} y2={mid} stroke="currentColor" strokeOpacity={0.12} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {vals.map((v, i) => {
        const h = (Math.abs(v) / max) * (mid - 8);
        const x = (i + 0.5) * (W / n) - w / 2;
        const y = v >= 0 ? mid - h : mid;
        return <rect key={series[i].trade_date} x={x} y={y} width={w} height={Math.max(0.8, h)} fill={v >= 0 ? "var(--up)" : "var(--down)"} opacity={0.88} />;
      })}
    </svg>
  );
}

function fmtCr(raw: string | null | undefined) {
  if (raw == null) return "—";
  const n = parseFloat(raw);
  if (Number.isNaN(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function tone(n: number | null): "up" | "down" | undefined {
  if (n == null) return undefined;
  return n >= 0 ? "up" : "down";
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
