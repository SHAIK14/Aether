"use client";

import { useEffect, useState } from "react";
import { api, type FuelRead, type TimelineEvent } from "@/lib/api";
import { fmtDateShort } from "@/lib/format";
import { FUEL_TONE } from "@/lib/scanColumns";

const SHOWN = 12;

type EventView = { label: string; tone: string };

function signed(v: string | null | undefined, digits = 1): string {
  const n = v == null ? NaN : parseFloat(v);
  if (!Number.isFinite(n)) return "";
  return `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
}

function crore(v: string | null | undefined): string {
  const n = v == null ? NaN : parseFloat(v);
  return Number.isFinite(n) ? `₹${n.toFixed(n >= 100 ? 0 : 1)} Cr` : "";
}

function viewOf(e: TimelineEvent): EventView {
  switch (e.kind) {
    case "burst_up":
      return { label: `Burst ${signed(e.value)}`, tone: "text-up" };
    case "burst_dn":
      return { label: `Drop ${signed(e.value)}`, tone: "text-down" };
    case "gap_up":
      return { label: `Gap up ${signed(e.value)}`, tone: "text-up" };
    case "high_52w":
      return { label: "New 52W high", tone: "text-up" };
    case "insider_buy":
      return { label: `Insider buy ${crore(e.value)}`, tone: "text-up" };
    case "insider_sell":
      return { label: `Insider sell ${crore(e.value)}`, tone: "text-down" };
    case "deal_buy":
      return { label: `Bulk / block buy ${crore(e.value)}`, tone: "text-up" };
    case "deal_sell":
      return { label: `Bulk / block sell ${crore(e.value)}`, tone: "text-down" };
    case "results":
      return { label: "Results filed", tone: "text-primary" };
    case "doc_transcript":
      return { label: "Call transcript", tone: "text-secondary" };
    case "doc_ppt":
      return { label: "Investor presentation", tone: "text-secondary" };
    case "doc_audio":
      return { label: "Call recording", tone: "text-secondary" };
    default:
      if (e.kind.startsWith("corp_")) {
        const kind = e.kind.slice(5);
        return { label: kind.charAt(0).toUpperCase() + kind.slice(1), tone: "text-secondary" };
      }
      return { label: e.kind, tone: "text-secondary" };
  }
}

function Stat({ label, value, title }: { label: string; value: string; title: string }) {
  return (
    <div title={title}>
      <div className="text-xs text-muted">{label}</div>
      <div className="font-data text-[14px] font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function num(v: string | null | undefined, digits: number, suffix = ""): string {
  const n = v == null ? NaN : parseFloat(v);
  return Number.isFinite(n) ? `${n.toFixed(digits)}${suffix}` : "—";
}

export function FuelCard({ symbol, fuel }: { symbol: string; fuel: FuelRead | null | undefined }) {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let live = true;
    setEvents([]);
    setShowAll(false);
    api
      .stockTimeline(symbol, 365)
      .then((r) => live && setEvents(r?.events ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [symbol]);

  if (!fuel && events.length === 0) return null;
  const rows = showAll ? events : events.slice(0, SHOWN);
  const rsChg = fuel?.rs_chg_1m;

  return (
    <section className="ui-surface p-3">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {fuel && (
          <div>
            <h2 className="text-xs font-semibold text-secondary">Fuel</h2>
            <div className={`mt-1 text-lg font-semibold ${fuel.state ? FUEL_TONE[fuel.state] : ""}`}>
              {fuel.label ?? "Not enough history"}
            </div>
            <ul className="mt-1 space-y-0.5 text-[12px] text-secondary">
              {fuel.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
              {fuel.rs_line_leads && <li className="text-up">RS line at a new high before price</li>}
              {fuel.rs_line_high && !fuel.rs_line_leads && <li className="text-up">RS line at a new high</li>}
            </ul>
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
              <Stat
                label="RS 1M"
                value={fuel.rs_1m != null ? String(fuel.rs_1m) : "—"}
                title="1–99 percentile of the 21-session return"
              />
              <Stat
                label="RS change"
                value={rsChg != null ? `${rsChg > 0 ? "+" : ""}${rsChg}` : "—"}
                title="RS today minus RS 21 sessions ago"
              />
              <Stat
                label="Extension"
                value={num(fuel.ext_atr, 1, " ATR")}
                title="(close − SMA50) ÷ ATR14. Under 4 is not stretched; 7 or more is extended"
              />
              <Stat
                label="Down-capture"
                value={num(fuel.down_capture, 2, "×")}
                title="Average return ÷ average Nifty 500 return on index down-days over 6 months. Under 1 falls less than the market"
              />
            </div>
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-xs font-semibold text-secondary">What happened · 12 months</h2>
          {events.length === 0 ? (
            <p className="mt-2 text-[12px] text-muted">No dated events on file.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-[12px]">
              {rows.map((e, i) => {
                const v = viewOf(e);
                return (
                  <li key={`${e.date}-${e.kind}-${i}`} className="flex items-baseline gap-2">
                    <span className="w-[5.5rem] shrink-0 whitespace-nowrap font-data text-xs tabular-nums text-muted">
                      {fmtDateShort(e.date)}
                    </span>
                    {e.url ? (
                      <a href={e.url} target="_blank" rel="noreferrer" className={`shrink-0 font-medium hover:underline ${v.tone}`}>
                        {v.label}
                      </a>
                    ) : (
                      <span className={`shrink-0 font-medium ${v.tone}`}>{v.label}</span>
                    )}
                    {e.detail && <span className="min-w-0 truncate text-muted">{e.detail}</span>}
                  </li>
                );
              })}
            </ul>
          )}
          {events.length > SHOWN && (
            <button
              type="button"
              onClick={() => setShowAll((s) => !s)}
              className="mt-2 text-xs font-medium text-muted hover:text-primary"
            >
              {showAll ? "Show fewer" : `Show all ${events.length}`}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
