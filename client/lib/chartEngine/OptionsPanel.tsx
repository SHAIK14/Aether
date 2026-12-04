"use client";

/** Options for swing trading, as a chart side tab (end of day, from the NSE F&O
 * bhavcopy): what the options market expects for the open stock or an index.
 *  - expected move to expiry and for a week, from ATM implied volatility
 *  - IV rank: is volatility cheap or expensive vs the past year
 *  - open interest by strike (call wall / put wall), gamma by strike, IV smile
 *  - the chain around the money */

import { useEffect, useMemo, useState } from "react";
import type { WorkspaceTabContext } from "@/chart-engine";

interface Side {
  price: number | null;
  traded: boolean;
  oi: number;
  oi_chg: number;
  volume: number;
  iv: number | null;
  delta: number | null;
}
interface Strike {
  strike: number;
  gex_cr: number;
  call?: Side;
  put?: Side;
}
interface Daily {
  date: string;
  spot: number | null;
  expiry: string | null;
  dte: number | null;
  atm_strike: number | null;
  atm_iv: number | null;
  straddle: number | null;
  call_wall: number | null;
  put_wall: number | null;
  gamma_strike: number | null;
  net_gex_cr: number | null;
  pcr: number | null;
  max_pain: number | null;
}
interface Chain {
  symbol: string;
  date: string;
  spot: number | null;
  lot: number | null;
  expiries: string[];
  expiry: string;
  dte: number;
  summary: Daily | null;
  strikes: Strike[];
  note: string;
}
interface History {
  latest: Daily;
  iv_rank: number | null;
  iv_percentile: number | null;
  iv_sample: number;
  expected_move: { to_expiry: number; to_expiry_pct: number; week: number; week_pct: number; expiry: string | null } | null;
  history: Daily[];
  note: string;
}

const INDICES = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"];
const fmt = (v: number | null | undefined, d = 0) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d }));
const short = (v: number) => (Math.abs(v) >= 1e7 ? `${(v / 1e7).toFixed(1)}Cr` : Math.abs(v) >= 1e5 ? `${(v / 1e5).toFixed(1)}L` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : String(v));

export function OptionsPanel({ ctx }: { ctx: WorkspaceTabContext }) {
  const [under, setUnder] = useState<string | null>(null);
  const symbol = under ?? ctx.activeSymbol;
  const [expiry, setExpiry] = useState<string | null>(null);
  const [chain, setChain] = useState<Chain | null>(null);
  const [hist, setHist] = useState<History | null>(null);
  const [state, setState] = useState<"loading" | "idle" | "none" | "error">("loading");
  const [view, setView] = useState<"oi" | "chain" | "gamma">("oi");

  useEffect(() => setExpiry(null), [symbol]);

  useEffect(() => {
    if (!symbol) return;
    let live = true;
    setState("loading");
    const q = expiry ? `?expiry=${expiry}` : "";
    Promise.all([
      fetch(`/api/v1/options/${encodeURIComponent(symbol)}/chain${q}`, { cache: "no-store" }),
      fetch(`/api/v1/options/${encodeURIComponent(symbol)}/history?days=400`, { cache: "no-store" }),
    ])
      .then(async ([a, b]) => {
        if (!live) return;
        if (a.status === 404) {
          setChain(null);
          setHist(null);
          return setState("none");
        }
        if (!a.ok) throw new Error(String(a.status));
        setChain(await a.json());
        setHist(b.ok ? await b.json() : null);
        setState("idle");
      })
      .catch(() => live && setState("error"));
    return () => {
      live = false;
    };
  }, [symbol, expiry]);

  const near = useMemo(() => {
    if (!chain?.spot) return [];
    const i = chain.strikes.reduce((best, s, k) => (Math.abs(s.strike - chain.spot!) < Math.abs(chain.strikes[best].strike - chain.spot!) ? k : best), 0);
    return chain.strikes.slice(Math.max(0, i - 12), i + 13);
  }, [chain]);
  const atm = chain?.summary?.atm_strike ?? null;

  const chips = (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {ctx.activeSymbol && !INDICES.includes(ctx.activeSymbol) && (
        <button type="button" onClick={() => setUnder(null)} style={chip(under == null)}>
          {ctx.activeSymbol}
        </button>
      )}
      {INDICES.map((s) => (
        <button key={s} type="button" onClick={() => setUnder(s)} style={chip(under === s)}>
          {s}
        </button>
      ))}
    </div>
  );

  if (state === "none" || state === "error" || !chain)
    return (
      <div style={{ padding: 10, display: "grid", gap: 8 }}>
        {chips}
        <div style={{ fontSize: 12, color: "var(--ce-muted)" }}>
          {state === "loading" ? "Loading…" : state === "error" ? "Could not load options." : `${symbol} has no options (not an F&O stock), or chains are not loaded yet.`}
        </div>
      </div>
    );

  const s = chain.summary;
  const em = hist?.expected_move;
  const ivs = (hist?.history ?? []).filter((d) => d.atm_iv != null);
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1, overflow: "auto" }}>
      <div style={{ padding: "8px 10px", display: "grid", gap: 6, borderBottom: "1px solid var(--ce-border)" }}>
        {chips}
        <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
          <b style={{ fontSize: 13 }}>{chain.symbol}</b>
          <span>{fmt(chain.spot, 2)}</span>
          <span style={{ color: "var(--ce-muted)" }}>· {chain.date}</span>
          <span style={{ flex: 1 }} />
          <select aria-label="Expiry" value={chain.expiry} onChange={(e) => setExpiry(e.target.value)} style={selectStyle}>
            {chain.expiries.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </div>
        {em && (
          <div style={{ fontSize: 12.5, lineHeight: 1.5 }}>
            Options expect <b>±{em.to_expiry_pct.toFixed(1)}%</b> by {em.expiry} ({fmt((chain.spot ?? 0) - em.to_expiry)} – {fmt((chain.spot ?? 0) + em.to_expiry)}), <b>±{em.week_pct.toFixed(1)}%</b> in a week.
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "4px 8px", fontSize: 11.5 }}>
          <Stat k="ATM IV" v={s?.atm_iv == null ? "—" : `${s.atm_iv.toFixed(1)}%`} />
          <Stat k="IV rank" v={hist?.iv_rank == null ? "—" : `${Math.round(hist.iv_rank)}`} tone={hist?.iv_rank == null ? undefined : hist.iv_rank > 75 ? "var(--ce-warn, #d97706)" : hist.iv_rank < 25 ? "var(--ce-up)" : undefined} title={hist?.note} />
          <Stat k="Straddle" v={fmt(s?.straddle, 1)} />
          <Stat k="Call wall" v={fmt(s?.call_wall)} tone="var(--ce-down)" />
          <Stat k="Put wall" v={fmt(s?.put_wall)} tone="var(--ce-up)" />
          <Stat k="Max pain" v={fmt(s?.max_pain)} />
          <Stat k="PCR (OI)" v={s?.pcr == null ? "—" : s.pcr.toFixed(2)} />
          <Stat k="Gamma strike" v={fmt(s?.gamma_strike)} />
          <Stat k="Dealer gamma" v={s?.net_gex_cr == null ? "—" : s.net_gex_cr > 0 ? "damping" : "adding"} title="Positive: dealers' hedging tends to calm moves. Negative: it tends to add to them." />
        </div>
        {ivs.length > 5 && <IvSpark days={ivs} />}
      </div>
      <div style={{ display: "flex", gap: 4, padding: "6px 10px" }}>
        {(
          [
            ["oi", "OI by strike"],
            ["chain", "Chain"],
            ["gamma", "Gamma & IV"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setView(k)} style={chip(view === k)}>
            {l}
          </button>
        ))}
      </div>
      {view === "oi" && <OiButterfly strikes={near} spot={chain.spot} atm={atm} />}
      {view === "chain" && <ChainTable strikes={near} atm={atm} />}
      {view === "gamma" && <GammaSmile strikes={near} spot={chain.spot} />}
      <div style={{ padding: "6px 10px 10px", fontSize: 10.5, color: "var(--ce-muted)" }}>
        {chain.note} {chain.lot ? `Lot ${chain.lot}.` : ""} End of day, not live.
      </div>
    </div>
  );
}

function Stat({ k, v, tone, title }: { k: string; v: string; tone?: string; title?: string }) {
  return (
    <div title={title}>
      <div style={{ color: "var(--ce-muted)", fontSize: 10.5 }}>{k}</div>
      <b style={{ color: tone, fontVariantNumeric: "tabular-nums" }}>{v}</b>
    </div>
  );
}

function IvSpark({ days }: { days: Daily[] }) {
  const v = days.map((d) => d.atm_iv as number);
  const min = Math.min(...v);
  const max = Math.max(...v);
  const span = max - min || 1;
  const path = v.map((x, i) => `${i ? "L" : "M"}${((i / (v.length - 1)) * 300).toFixed(1)} ${(38 - ((x - min) / span) * 34).toFixed(1)}`).join(" ");
  return (
    <div>
      <div style={{ fontSize: 10.5, color: "var(--ce-muted)" }}>
        ATM IV, {days.length} sessions ({min.toFixed(1)}–{max.toFixed(1)}%)
      </div>
      <svg viewBox="0 0 300 40" preserveAspectRatio="none" style={{ width: "100%", height: 40 }} role="img" aria-label="ATM IV history">
        <path d={path} fill="none" stroke="#a855f7" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

function OiButterfly({ strikes, spot, atm }: { strikes: Strike[]; spot: number | null; atm: number | null }) {
  const max = Math.max(1, ...strikes.flatMap((s) => [s.call?.oi ?? 0, s.put?.oi ?? 0]));
  return (
    <div style={{ padding: "0 10px", fontSize: 11, fontVariantNumeric: "tabular-nums" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 64px 1fr", color: "var(--ce-muted)", fontSize: 10.5, paddingBottom: 2 }}>
        <span>Call OI (resistance)</span>
        <span style={{ textAlign: "center" }}>Strike</span>
        <span style={{ textAlign: "right" }}>Put OI (support)</span>
      </div>
      {[...strikes].reverse().map((s) => {
        const c = s.call?.oi ?? 0;
        const p = s.put?.oi ?? 0;
        const isAtm = s.strike === atm;
        const spotHere = spot != null && strikes.length > 1 && Math.abs(s.strike - spot) <= Math.abs(strikes[1].strike - strikes[0].strike) / 2;
        return (
          <div key={s.strike} style={{ display: "grid", gridTemplateColumns: "1fr 64px 1fr", alignItems: "center", height: 16 }} title={`Call OI ${c.toLocaleString("en-IN")} (${(s.call?.oi_chg ?? 0) >= 0 ? "+" : ""}${(s.call?.oi_chg ?? 0).toLocaleString("en-IN")}) · Put OI ${p.toLocaleString("en-IN")} (${(s.put?.oi_chg ?? 0) >= 0 ? "+" : ""}${(s.put?.oi_chg ?? 0).toLocaleString("en-IN")})`}>
            <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 3 }}>
              <span style={{ color: "var(--ce-muted)", fontSize: 9.5 }}>{c ? short(c) : ""}</span>
              <div style={{ height: 10, width: `${(c / max) * 100}%`, background: "var(--ce-down)", opacity: 0.75, borderRadius: "2px 0 0 2px" }} />
            </div>
            <span style={{ textAlign: "center", fontWeight: isAtm ? 700 : 500, color: spotHere ? "var(--ce-accent)" : undefined }}>{s.strike.toLocaleString("en-IN")}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
              <div style={{ height: 10, width: `${(p / max) * 100}%`, background: "var(--ce-up)", opacity: 0.75, borderRadius: "0 2px 2px 0" }} />
              <span style={{ color: "var(--ce-muted)", fontSize: 9.5 }}>{p ? short(p) : ""}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ChainTable({ strikes, atm }: { strikes: Strike[]; atm: number | null }) {
  const cell = (x: Side | undefined, k: "oi" | "iv" | "price") => {
    if (!x) return "—";
    if (k === "oi") return short(x.oi);
    if (k === "iv") return x.iv == null ? "—" : x.iv.toFixed(1);
    return x.price == null ? "—" : x.price.toFixed(2);
  };
  const cols = "1fr 0.8fr 1fr 64px 1fr 0.8fr 1fr";
  return (
    <div style={{ padding: "0 10px", fontSize: 11, fontVariantNumeric: "tabular-nums" }}>
      <div style={{ display: "grid", gridTemplateColumns: cols, color: "var(--ce-muted)", fontSize: 10, textAlign: "right", paddingBottom: 2 }}>
        <span>OI</span>
        <span>IV</span>
        <span>Call</span>
        <span style={{ textAlign: "center" }}>Strike</span>
        <span>Put</span>
        <span>IV</span>
        <span>OI</span>
      </div>
      {strikes.map((s) => (
        <div key={s.strike} style={{ display: "grid", gridTemplateColumns: cols, textAlign: "right", height: 18, alignItems: "center", background: s.strike === atm ? "var(--ce-selected)" : undefined }}>
          <span>{cell(s.call, "oi")}</span>
          <span>{cell(s.call, "iv")}</span>
          <span style={{ opacity: s.call?.traded ? 1 : 0.5 }} title={s.call?.traded ? "Traded" : "Not traded: NSE settlement price"}>
            {cell(s.call, "price")}
          </span>
          <b style={{ textAlign: "center" }}>{s.strike.toLocaleString("en-IN")}</b>
          <span style={{ opacity: s.put?.traded ? 1 : 0.5 }} title={s.put?.traded ? "Traded" : "Not traded: NSE settlement price"}>
            {cell(s.put, "price")}
          </span>
          <span>{cell(s.put, "iv")}</span>
          <span>{cell(s.put, "oi")}</span>
        </div>
      ))}
    </div>
  );
}

function GammaSmile({ strikes, spot }: { strikes: Strike[]; spot: number | null }) {
  const W = 300;
  const H = 90;
  const ks = strikes.map((s) => s.strike);
  if (ks.length < 3) return null;
  const x = (k: number) => ((k - ks[0]) / (ks[ks.length - 1] - ks[0] || 1)) * W;
  const maxG = Math.max(1e-9, ...strikes.map((s) => Math.abs(s.gex_cr)));
  const ivs = strikes.flatMap((s) => [s.call?.iv, s.put?.iv]).filter((v): v is number => v != null);
  const lo = Math.min(...ivs);
  const hi = Math.max(...ivs);
  const y = (v: number) => H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 12);
  const line = (k: "call" | "put") =>
    strikes
      .filter((s) => s[k]?.iv != null)
      .map((s, i) => `${i ? "L" : "M"}${x(s.strike).toFixed(1)} ${y(s[k]!.iv!).toFixed(1)}`)
      .join(" ");
  const bw = Math.max(2, W / strikes.length - 2);
  return (
    <div style={{ padding: "0 10px", display: "grid", gap: 8, fontSize: 10.5, color: "var(--ce-muted)" }}>
      <div>Gamma exposure by strike (₹ Cr per 1% move; up = calls, down = puts)</div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: H }} role="img" aria-label="Gamma by strike">
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="var(--ce-border)" />
        {spot != null && <line x1={x(spot)} x2={x(spot)} y1={0} y2={H} stroke="var(--ce-accent)" strokeDasharray="3 3" />}
        {strikes.map((s) => {
          const h = (Math.abs(s.gex_cr) / maxG) * (H / 2 - 4);
          return (
            <rect key={s.strike} x={x(s.strike) - bw / 2} y={s.gex_cr >= 0 ? H / 2 - h : H / 2} width={bw} height={h} fill={s.gex_cr >= 0 ? "var(--ce-up)" : "var(--ce-down)"} opacity={0.7}>
              <title>{`${s.strike}: ${s.gex_cr.toFixed(2)} Cr`}</title>
            </rect>
          );
        })}
      </svg>
      <div>
        IV smile (<span style={{ color: "var(--ce-down)" }}>calls</span> / <span style={{ color: "var(--ce-up)" }}>puts</span>, {lo.toFixed(0)}–{hi.toFixed(0)}%)
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: H }} role="img" aria-label="IV smile">
        {spot != null && <line x1={x(spot)} x2={x(spot)} y1={0} y2={H} stroke="var(--ce-accent)" strokeDasharray="3 3" />}
        <path d={line("call")} fill="none" stroke="var(--ce-down)" strokeWidth={1.5} />
        <path d={line("put")} fill="none" stroke="var(--ce-up)" strokeWidth={1.5} />
      </svg>
    </div>
  );
}

const selectStyle = { height: 26, borderRadius: 6, border: "1px solid var(--ce-border)", background: "var(--ce-panel-alt)", color: "var(--ce-text-strong)", font: "inherit", fontSize: 12, padding: "0 6px" } as const;

function chip(on: boolean) {
  return { height: 24, padding: "0 9px", border: `1px solid ${on ? "var(--ce-accent)" : "var(--ce-border)"}`, borderRadius: 12, background: on ? "var(--ce-selected)" : "transparent", color: on ? "var(--ce-accent)" : "var(--ce-text)", font: "inherit", fontSize: 11.5, fontWeight: on ? 600 : 500, cursor: "pointer" } as const;
}
