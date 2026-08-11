"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { InternalsStrip } from "@/components/market/InternalsStrip";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { api, type EarningsEvent, type IndexTapeRow, type IndustryDay, type Mover, type PulseResponse } from "@/lib/api";
import { Q_COLOR, ymdLocal } from "@/lib/earnings";
import { changeClass, fmtDateShort, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";

export default function DashboardPage() {
  const [pulse, setPulse] = useState<PulseResponse | null>(null);
  const [industries, setIndustries] = useState<IndustryDay[]>([]);
  const [filed, setFiled] = useState<EarningsEvent[]>([]);
  const [indices, setIndices] = useState<IndexTapeRow[]>([]);
  const [dates, setDates] = useState<string[]>([]);
  const [tradingDate, setTradingDate] = useState<string | undefined>();
  const [selected, setSelected] = useState<IndustryDay | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (date?: string) => {
    setLoading(true);
    setError(null);
    try {
      const today = ymdLocal(new Date());
      const [movers, day, d, cal, tape] = await Promise.all([
        api.movers({ date, limit: 12, minVolume: 100_000 }),
        api.industryDay({
          date,
          window: "1d",
          minPct: 5,
          rankBy: "hot",
          minStocks: 3,
          limit: 12,
          top: 6,
          minTradedValueCr: 0,
          minMarketCapCr: 1000,
        }),
        api.dates(),
        api.earningsCalendar({ from: today, to: today }).catch(() => null),
        api.indices({ kind: "broad", window: "1d" }).catch(() => null),
      ]);
      setPulse(movers);
      setIndices((tape?.rows ?? []).slice(0, 8));
      setIndustries(day.industries);
      setFiled(cal?.events ?? []);
      setDates(d.dates);
      setTradingDate(movers.trading_date);
      setSelected((prev) => {
        if (!prev) return day.industries[0] ?? null;
        return day.industries.find((r) => r.industry === prev.industry) ?? day.industries[0] ?? null;
      });
    } catch {
      setError("Could not reach Aether API. Is uvicorn on 8001?");
      setPulse(null);
      setIndustries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const notables = useMemo(() => {
    if (!pulse) return [];
    return [...pulse.gainers.slice(0, 5), ...pulse.losers.slice(0, 1)];
  }, [pulse]);

  const lead = selected ?? industries[0] ?? null;
  const ad =
    pulse && pulse.breadth.decliners > 0
      ? (pulse.breadth.advancers / pulse.breadth.decliners).toFixed(2)
      : "—";

  return (
    <AppShell
      dense
      tradingDate={tradingDate}
      dates={dates}
      onDateChange={(d) => {
        setTradingDate(d);
        void load(d);
      }}
    >
      {error && (
        <p className="mb-2 rounded-md border border-border px-3 py-2 text-sm text-down">{error}</p>
      )}
      {loading && !pulse && <p className="text-sm text-secondary">Loading cockpit…</p>}

      {pulse && (
        <div className="flex flex-col gap-2">
          <FiledToday rows={filed} />

          <InternalsStrip />

          {indices.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">
                  Broad tape
                </h2>
                <Link href="/indices" className="text-[11px] font-medium text-secondary hover:text-primary">
                  All indices
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4 lg:grid-cols-8">
                {indices.map((r) => (
                  <Link
                    key={r.code}
                    href="/indices"
                    className="bg-surface px-3 py-2 hover:bg-hover"
                  >
                    <div className="truncate text-[10px] font-semibold text-muted">{r.name}</div>
                    <div className={`font-data text-sm font-semibold ${changeClass(r.change_pct)}`}>
                      {fmtPct(r.change_pct)}
                    </div>
                    <div className="font-data text-[10px] text-muted">{fmtPrice(r.close)}</div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Breadth */}
          <div className="flex flex-wrap gap-1.5">
            <Chip label="Adv" value={String(pulse.breadth.advancers)} />
            <Chip label="Dec" value={String(pulse.breadth.decliners)} />
            <Chip label="A/D" value={ad} />
            <Chip
              label="Avg"
              value={fmtPct(pulse.breadth.avg_change_pct)}
              tone={parseFloat(pulse.breadth.avg_change_pct) >= 0 ? "up" : "down"}
            />
            <Chip label="As of" value={fmtDateShort(pulse.trading_date)} />
            <Link
              href="/industries"
              className="rounded-md px-2.5 py-1 text-[11px] font-semibold"
              style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
            >
              Open Pulse →
            </Link>
          </div>

          {/* Notables */}
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">
                Session notables
              </h2>
              <Link href="/movers" className="text-[11px] font-medium text-secondary hover:text-primary">
                All movers
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3 lg:grid-cols-6">
              {notables.map((m, i) => (
                <NotableTile key={`${m.symbol}-${i}`} m={m} lead={i === 0} />
              ))}
            </div>
          </section>

          {/* Mid: lead + drivers */}
          <div className="grid gap-2 lg:grid-cols-[1.1fr_1fr]">
            <section className="rounded-xl border border-border bg-surface p-3">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-secondary">
                    Lead industry
                  </p>
                  <h3 className="text-lg font-semibold tracking-tight">
                    {lead?.industry ?? "—"}
                  </h3>
                  <p className="text-[11px] text-muted">{lead?.sector ?? ""}</p>
                </div>
                {lead && (
                  <div
                    className="rounded-lg px-3 py-2 text-right"
                    style={{ background: "var(--charcoal)", color: "#fff" }}
                  >
                    <div className="font-data text-xl font-semibold text-accent">
                      {fmtPct(lead.hot_pct).replace("+", "")}
                    </div>
                    <div className="text-[10px] text-white/60">hot breadth</div>
                  </div>
                )}
              </div>
              {lead && (
                <div className="mb-3 grid grid-cols-4 gap-1.5">
                  <Metric label="Median" value={fmtPct(lead.median_change_pct)} />
                  <Metric label="Avg" value={fmtPct(lead.avg_change_pct)} />
                  <Metric label="Hot" value={`${lead.hot_count}/${lead.stock_count}`} />
                  <Metric label="A/D" value={`${lead.advancers}/${lead.decliners}`} />
                </div>
              )}
              <div className="grid max-h-[220px] grid-cols-2 gap-2 overflow-auto">
                <Drivers title="Top in group" rows={lead?.top_gainers ?? []} />
                <Drivers title="Weak in group" rows={lead?.top_losers ?? []} />
              </div>
            </section>

            <section className="rounded-xl border border-border bg-surface p-3">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">
                  Industry heat
                </h3>
                <span className="font-data text-[10px] text-muted">hot% · median</span>
              </div>
              <div className="space-y-1">
                {industries.map((row) => {
                  const on = lead?.industry === row.industry;
                  const hot = parseFloat(row.hot_pct) || 0;
                  return (
                    <button
                      key={row.industry}
                      type="button"
                      onClick={() => setSelected(row)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors"
                      style={{
                        background: on ? "var(--accent)" : "transparent",
                        color: on ? "var(--accent-ink)" : undefined,
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                        {row.industry}
                      </span>
                      <span className="font-data text-[11px]">{fmtPct(row.median_change_pct)}</span>
                      <div className="h-1.5 w-16 overflow-hidden rounded-full" style={{ background: on ? "rgba(0,0,0,0.15)" : "var(--track)" }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, hot)}%`,
                            background: on ? "var(--accent-ink)" : "var(--accent)",
                          }}
                        />
                      </div>
                      <span className="w-10 text-right font-data text-[11px]">
                        {hot.toFixed(0)}%
                      </span>
                    </button>
                  );
                })}
                {!industries.length && !loading && (
                  <p className="py-6 text-center text-sm text-secondary">No industry heat for filters.</p>
                )}
              </div>
            </section>
          </div>

          {/* Bottom watchlist proxy = session movers */}
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">
                Session watch · top liquidity movers
              </h2>
              <span className="text-[10px] text-muted">min vol 1L · EOD</span>
            </div>
            <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Symbol</th>
                    <th>Name</th>
                    <th>Sector</th>
                    <th className="num">Close</th>
                    <th className="num">Chg%</th>
                    <th className="num">Vol</th>
                  </tr>
                </thead>
                <tbody>
                  {pulse.gainers.map((m) => (
                    <tr key={m.symbol}>
                      <td className="font-data text-muted">{m.rank}</td>
                      <td>
                        <StockLink symbol={m.symbol} />
                      </td>
                      <td className="max-w-[180px] truncate text-secondary">{m.name}</td>
                      <td className="text-muted">{m.sector ?? "—"}</td>
                      <td className="num font-data">{fmtPrice(m.close)}</td>
                      <td className={`num font-data ${changeClass(m.change_pct)}`}>
                        {fmtPct(m.change_pct)}
                      </td>
                      <td className="num font-data text-secondary">{fmtVolume(m.volume)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}

function FiledToday({ rows }: { rows: EarningsEvent[] }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-secondary">
          Filed today · NSE
        </h2>
        <Link href="/earnings" className="text-[11px] font-medium text-secondary hover:text-primary">
          Calendar
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="px-3 py-2 text-[12px] text-muted">No broadcasts yet today. Header shows last NSE pull.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5 px-3 py-2">
          {rows.slice(0, 24).map((e) => (
            <span
              key={`${e.symbol}-${e.period_end}`}
              className="rounded-md border px-2 py-1 font-mono text-[11px]"
              style={{
                borderColor: e.quality ? Q_COLOR[e.quality] : "var(--border)",
                color: "var(--text-primary)",
              }}
              title={`${e.symbol} ${e.quality ?? "no YoY"} ${e.sales_cr ?? ""}`}
            >
              {e.symbol}
              {e.quality ? (
                <span className="ml-1 capitalize" style={{ color: Q_COLOR[e.quality] }}>
                  {e.quality}
                </span>
              ) : null}
            </span>
          ))}
          {rows.length > 24 && (
            <span className="self-center text-[11px] text-muted">+{rows.length - 24}</span>
          )}
        </div>
      )}
    </section>
  );
}

function Chip({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "up" | "down";
}) {
  return (
    <div
      className="flex items-baseline gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1"
    >
      <span className="text-[10px] font-medium uppercase text-muted">{label}</span>
      <span
        className={`font-data text-[12px] font-semibold ${
          tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-primary"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-page px-2 py-1.5">
      <div className="text-[9px] uppercase text-muted">{label}</div>
      <div className="font-data text-[12px] font-semibold">{value}</div>
    </div>
  );
}

function NotableTile({ m, lead }: { m: Mover; lead?: boolean }) {
  const up = parseFloat(m.change_pct) >= 0;
  return (
    <div
      className="bg-surface p-2.5"
      style={
        lead
          ? { background: "var(--accent)", color: "var(--accent-ink)" }
          : undefined
      }
    >
      <div className="flex items-center justify-between gap-1">
        <StockLink
          symbol={m.symbol}
          className={`font-data text-[13px] font-bold ${lead ? "" : "hover:underline"}`}
        />
        <span
          className={`font-data text-[12px] font-semibold ${
            lead ? "" : up ? "text-up" : "text-down"
          }`}
        >
          {fmtPct(m.change_pct)}
        </span>
      </div>
      <div className={`mt-0.5 truncate text-[10px] ${lead ? "opacity-70" : "text-muted"}`}>
        {m.name}
      </div>
      <div className={`mt-1 flex justify-between font-data text-[10px] ${lead ? "opacity-70" : "text-secondary"}`}>
        <span>₹{fmtPrice(m.close)}</span>
        <span>{fmtVolume(m.volume)}</span>
      </div>
    </div>
  );
}

function Drivers({
  title,
  rows,
}: {
  title: string;
  rows: { symbol: string; name: string; change_pct: string; volume?: number | null }[];
}) {
  return (
    <div>
      <p className="mb-1 text-[10px] font-semibold uppercase text-muted">{title}</p>
      <ul className="space-y-0.5">
        {rows.slice(0, 5).map((r) => (
          <li key={r.symbol} className="flex items-center justify-between gap-1 text-[11px]">
            <span className="font-data font-medium">{r.symbol}</span>
            <span className={`font-data ${changeClass(r.change_pct)}`}>{fmtPct(r.change_pct)}</span>
          </li>
        ))}
        {!rows.length && <li className="text-secondary">—</li>}
      </ul>
    </div>
  );
}
