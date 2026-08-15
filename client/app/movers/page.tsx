"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ChartGrid } from "@/components/charts/ChartGrid";
import { IconCandles, IconTable } from "@/components/charts/LayoutIcons";
import { StockLink } from "@/components/stock/StockLink";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type Mover, type PulseResponse } from "@/lib/api";
import { changeClass, fmtDateShort, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";

export default function MoversPage() {
  const [data, setData] = useState<PulseResponse | null>(null);
  const [dates, setDates] = useState<string[]>([]);
  const [tradingDate, setTradingDate] = useState<string | undefined>();
  const [minVolume, setMinVolume] = useState(100_000);
  const [limit, setLimit] = useState(40);
  const [selected, setSelected] = useState<Mover | null>(null);
  const [side, setSide] = useState<"gainers" | "losers">("gainers");
  const [viewMode, setViewMode] = useState<"table" | "charts">("table");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (date?: string, vol = minVolume, lim = limit) => {
      setLoading(true);
      setError(null);
      try {
        const [pulse, d] = await Promise.all([
          api.movers({ date, limit: lim, minVolume: vol }),
          api.dates(),
        ]);
        setData(pulse);
        setDates(d.dates);
        setTradingDate(pulse.trading_date);
        const list = side === "gainers" ? pulse.gainers : pulse.losers;
        setSelected((prev) => {
          if (!prev) return list[0] ?? null;
          return list.find((m) => m.symbol === prev.symbol) ?? list[0] ?? null;
        });
      } catch {
        setError("Could not load movers. Is the API up with EOD prices?");
        setData(null);
      } finally {
        setLoading(false);
      }
    },
    [minVolume, limit, side]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const list = data ? (side === "gainers" ? data.gainers : data.losers) : [];
  const focus = selected && list.find((m) => m.symbol === selected.symbol) ? selected : list[0] ?? null;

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
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface px-2 py-1.5 text-[12px]">
          <span className="px-1 text-[10px] font-semibold uppercase text-muted">Movers</span>
          <div className="flex rounded-md border border-border p-0.5">
            {(["gainers", "losers"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSide(s);
                  if (data) {
                    const next = s === "gainers" ? data.gainers : data.losers;
                    setSelected(next[0] ?? null);
                  }
                }}
                className={`rounded px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                  side === s ? "is-selected-slab" : ""
                }`}
                style={side === s ? undefined : { color: "var(--text-secondary)" }}
              >
                {s}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1 text-muted">
            Min vol
            <select
              value={minVolume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setMinVolume(v);
                void load(tradingDate, v, limit);
              }}
              className="rounded-md border border-border bg-page px-1.5 py-0.5 font-data text-[11px] text-primary"
            >
              <option value={0}>Any</option>
              <option value={100000}>1L+</option>
              <option value={500000}>5L+</option>
              <option value={1000000}>10L+</option>
            </select>
          </label>
          <label className="flex items-center gap-1 text-muted">
            Limit
            <select
              value={limit}
              onChange={(e) => {
                const v = Number(e.target.value);
                setLimit(v);
                void load(tradingDate, minVolume, v);
              }}
              className="rounded-md border border-border bg-page px-1.5 py-0.5 font-data text-[11px] text-primary"
            >
              {[25, 40, 60].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {data && (
            <span className="ml-auto font-data text-[10px] text-muted">
              {fmtDateShort(data.trading_date)} · EOD (close−prev)/prev
            </span>
          )}
        </div>

        {data && (
          <div className="flex flex-wrap gap-1.5">
            <BChip k="Adv" v={String(data.breadth.advancers)} />
            <BChip k="Dec" v={String(data.breadth.decliners)} />
            <BChip k="Flat" v={String(data.breadth.unchanged)} />
            <BChip
              k="Avg"
              v={fmtPct(data.breadth.avg_change_pct)}
              tone={parseFloat(data.breadth.avg_change_pct) >= 0 ? "up" : "down"}
            />
          </div>
        )}

        {error && <p className="text-sm text-down">{error}</p>}
        {loading && !data && <DeskLoader label="Loading movers" />}

        <div className={`grid gap-2 ${viewMode === "table" ? "lg:grid-cols-[minmax(0,1.6fr)_minmax(240px,0.7fr)]" : ""}`}>
          <section className="flex max-h-[calc(100vh-170px)] flex-col overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
              <button
                type="button"
                title="Table"
                onClick={() => setViewMode("table")}
                className="flex items-center justify-center rounded-md px-2.5 py-1.5"
                style={{
                  background: viewMode === "table" ? "var(--accent)" : "transparent",
                  color: viewMode === "table" ? "var(--accent-ink)" : "var(--text-secondary)",
                }}
              >
                <IconTable />
              </button>
              <button
                type="button"
                title="Charts"
                onClick={() => setViewMode("charts")}
                className="flex items-center justify-center rounded-md px-2.5 py-1.5"
                style={{
                  background: viewMode === "charts" ? "var(--accent)" : "transparent",
                  color: viewMode === "charts" ? "var(--accent-ink)" : "var(--text-secondary)",
                }}
              >
                <IconCandles />
              </button>
            </div>
            {viewMode === "charts" ? (
              <div className="min-h-0 flex-1 overflow-hidden">
                <ChartGrid items={list.map((m) => ({ symbol: m.symbol, label: fmtPct(m.change_pct) }))} />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="desk-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Symbol</th>
                      <th>Name</th>
                      <th>Sector</th>
                      <th>Industry</th>
                      <th className="num">Close</th>
                      <th className="num">Chg%</th>
                      <th className="num">Vol</th>
                      <th className="num">Deliv%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((m) => {
                      const on = focus?.symbol === m.symbol;
                      return (
                        <tr
                          key={m.symbol}
                          className={on ? "selected" : ""}
                          onClick={() => setSelected(m)}
                        >
                          <td className="font-data text-muted">{m.rank}</td>
                          <td>
                            <StockLink symbol={m.symbol} />
                          </td>
                          <td className="max-w-[160px] truncate text-secondary">{m.name}</td>
                          <td className="max-w-[110px] truncate text-muted">{m.sector ?? "—"}</td>
                          <td className="max-w-[120px] truncate text-muted">{m.industry ?? "—"}</td>
                          <td className="num font-data">{fmtPrice(m.close)}</td>
                          <td className={`num font-data font-semibold ${on ? "" : changeClass(m.change_pct)}`}>
                            {fmtPct(m.change_pct)}
                          </td>
                          <td className="num font-data text-secondary">{fmtVolume(m.volume)}</td>
                          <td className="num font-data text-secondary">
                            {m.delivery_pct != null ? `${parseFloat(m.delivery_pct).toFixed(1)}` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {viewMode === "table" && (
          <aside className="rounded-xl border border-border bg-surface p-3">
            {focus ? (
              <>
                <p className="text-[10px] font-semibold uppercase text-muted">Focus</p>
                <h3 className="font-data text-xl font-bold">
                  <StockLink symbol={focus.symbol} className="font-data text-xl font-bold hover:underline" />
                </h3>
                <p className="text-[12px] text-secondary">{focus.name}</p>
                <p className="mt-1 text-[11px] text-muted">
                  {[focus.sector, focus.industry].filter(Boolean).join(" · ") || "—"}
                </p>
                <div
                  className="mt-3 rounded-lg px-3 py-3"
                  style={{ background: "var(--charcoal)", color: "#fff" }}
                >
                  <div className="font-data text-2xl font-semibold text-accent">
                    {fmtPct(focus.change_pct)}
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-white/60">
                    <span>₹{fmtPrice(focus.close)}</span>
                    <span>Vol {fmtVolume(focus.volume)}</span>
                  </div>
                  {focus.delivery_pct != null && (
                    <div className="mt-1 text-[11px] text-white/60">
                      Delivery {parseFloat(focus.delivery_pct).toFixed(1)}%
                    </div>
                  )}
                </div>
                {focus.circuit && (
                  <p className="mt-2 text-[11px] font-medium text-down">Near / on circuit</p>
                )}
              </>
            ) : (
              <p className="text-sm text-secondary">Select a row.</p>
            )}
          </aside>
          )}
        </div>
      </div>
    </AppShell>
  );
}

function BChip({
  k,
  v,
  tone,
}: {
  k: string;
  v: string;
  tone?: "up" | "down";
}) {
  return (
    <div className="rounded-md border border-border bg-surface px-2.5 py-1">
      <span className="mr-1.5 text-[10px] uppercase text-muted">{k}</span>
      <span
        className={`font-data text-[12px] font-semibold ${
          tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""
        }`}
      >
        {v}
      </span>
    </div>
  );
}
