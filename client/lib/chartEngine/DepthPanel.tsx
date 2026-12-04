"use client";

/** Five-level market depth for the open stock (admin, live). Polls the server's live
 * hub once a second; asking for depth starts Angel One's snap-quote stream for it. */

import { useEffect, useState } from "react";
import type { WorkspaceTabContext } from "@/chart-engine";
import { useAdminSession } from "@/lib/useAdminSession";

type Level = [number, number, number]; // price, quantity, orders
interface Depth {
  symbol: string;
  streaming: boolean;
  ltp: number | null;
  bid_qty: number | null;
  ask_qty: number | null;
  bids: Level[];
  asks: Level[];
  upper_circuit?: number | null;
  lower_circuit?: number | null;
  time: number | null;
}

export function DepthPanel({ ctx }: { ctx: WorkspaceTabContext }) {
  const { getToken } = useAdminSession();
  const [d, setD] = useState<Depth | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sym = ctx.activeSymbol;

  useEffect(() => {
    if (!sym) return;
    let on = true;
    setD(null);
    const load = async () => {
      try {
        const token = await getToken();
        const r = await fetch(`/api/v1/live/depth?symbol=${encodeURIComponent(sym)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: "no-store" });
        const body = await r.json().catch(() => null);
        if (!on) return;
        if (!r.ok) throw new Error(body?.detail ?? String(r.status));
        setD(body);
        setErr(null);
      } catch (e) {
        if (on) setErr(e instanceof Error ? e.message : String(e));
      }
    };
    void load();
    const t = setInterval(load, 1000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [sym, getToken]);

  const maxQ = Math.max(1, ...(d?.bids ?? []).map((x) => x[1]), ...(d?.asks ?? []).map((x) => x[1]));
  const totB = d?.bid_qty ?? 0;
  const totA = d?.ask_qty ?? 0;
  const share = totB + totA > 0 ? (totB / (totB + totA)) * 100 : 50;
  const spread = d?.bids[0] && d?.asks[0] ? d.asks[0][0] - d.bids[0][0] : null;

  return (
    <div style={{ padding: 10, display: "grid", gap: 8, fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
      <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
        <b style={{ fontSize: 13 }}>{sym ?? "—"}</b>
        <span>{d?.ltp ?? ""}</span>
        <span style={{ flex: 1 }} />
        <span style={{ color: "var(--ce-muted)", fontSize: 11 }}>{d?.time ? new Date(d.time * 1000).toLocaleTimeString("en-IN") : ""}</span>
      </div>
      {err && <div style={{ color: "var(--ce-down)" }}>{err}</div>}
      {d && !d.bids.length && !d.asks.length && (
        <div style={{ color: "var(--ce-muted)" }}>{d.streaming ? "Waiting for the order book… (market hours only)" : "Depth isn't streaming for this stock."}</div>
      )}
      {d && (d.bids.length > 0 || d.asks.length > 0) && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "40px 1fr 70px 70px 1fr 40px", gap: 2, color: "var(--ce-muted)", fontSize: 10.5 }}>
            <span>Orders</span>
            <span style={{ textAlign: "right" }}>Bid qty</span>
            <span style={{ textAlign: "right" }}>Bid</span>
            <span>Ask</span>
            <span>Ask qty</span>
            <span style={{ textAlign: "right" }}>Orders</span>
          </div>
          {Array.from({ length: 5 }, (_, i) => {
            const b = d.bids[i];
            const a = d.asks[i];
            return (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "40px 1fr 70px 70px 1fr 40px", gap: 2, alignItems: "center", height: 20 }}>
                <span style={{ color: "var(--ce-muted)" }}>{b?.[2] ?? ""}</span>
                <div style={{ position: "relative", textAlign: "right" }}>
                  <div style={{ position: "absolute", right: 0, top: 2, bottom: 2, width: `${((b?.[1] ?? 0) / maxQ) * 100}%`, background: "var(--ce-up)", opacity: 0.18, borderRadius: 2 }} />
                  <span style={{ position: "relative" }}>{b?.[1]?.toLocaleString("en-IN") ?? ""}</span>
                </div>
                <b style={{ textAlign: "right", color: "var(--ce-up)" }}>{b?.[0]?.toFixed(2) ?? ""}</b>
                <b style={{ color: "var(--ce-down)" }}>{a?.[0]?.toFixed(2) ?? ""}</b>
                <div style={{ position: "relative" }}>
                  <div style={{ position: "absolute", left: 0, top: 2, bottom: 2, width: `${((a?.[1] ?? 0) / maxQ) * 100}%`, background: "var(--ce-down)", opacity: 0.18, borderRadius: 2 }} />
                  <span style={{ position: "relative" }}>{a?.[1]?.toLocaleString("en-IN") ?? ""}</span>
                </div>
                <span style={{ textAlign: "right", color: "var(--ce-muted)" }}>{a?.[2] ?? ""}</span>
              </div>
            );
          })}
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
              <span>Total bids {Math.round(totB).toLocaleString("en-IN")}</span>
              <span>Total asks {Math.round(totA).toLocaleString("en-IN")}</span>
            </div>
            <div style={{ display: "flex", height: 6, borderRadius: 3, overflow: "hidden", marginTop: 3 }}>
              <div style={{ width: `${share}%`, background: "var(--ce-up)" }} />
              <div style={{ flex: 1, background: "var(--ce-down)" }} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, color: "var(--ce-muted)", fontSize: 11 }}>
            <span>Spread {spread == null ? "—" : spread.toFixed(2)}</span>
            {d.upper_circuit ? <span>Circuit {d.lower_circuit} – {d.upper_circuit}</span> : null}
          </div>
        </>
      )}
      <div style={{ fontSize: 10.5, color: "var(--ce-muted)" }}>Angel One snap quote: best 5 bids and asks. Totals are the whole book. Private use only.</div>
    </div>
  );
}
