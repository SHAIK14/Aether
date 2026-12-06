"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { EngineGrid } from "@/components/charts/EngineGrid";
import { IconCandles, IconTable } from "@/components/charts/LayoutIcons";
import { StoryLine } from "@/components/market/Shortlist";
import { StockLink } from "@/components/stock/StockLink";
import { ListActions } from "@/components/ui/ListActions";
import { useWhy } from "@/lib/newsEngine/useWhy";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { Badge, Feedback, SegmentedControl } from "@/components/ui/primitives";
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
  const why = useWhy(list.map((m) => m.symbol), 4, 30);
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
        <div className="flex flex-wrap items-center gap-1.5 ui-surface px-2 py-1.5 text-[12px]">
          <h1 className="px-1 text-base font-semibold text-primary">Movers</h1>
          <SegmentedControl label="Mover direction">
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
                className={side === s ? "is-nav-active capitalize" : "capitalize"}
                aria-pressed={side === s}
              >
                {s}
              </button>
            ))}
          </SegmentedControl>
          <label className="flex items-center gap-1 text-muted">
            Min vol
            <select
              value={minVolume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setMinVolume(v);
                void load(tradingDate, v, limit);
              }}
              className="rounded-md border border-border bg-page px-1.5 py-0.5 font-data text-xs text-primary"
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
              className="rounded-md border border-border bg-page px-1.5 py-0.5 font-data text-xs text-primary"
            >
              {[25, 40, 60].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {data && (
            <span className="ml-auto font-data text-xs text-muted">
              {fmtDateShort(data.trading_date)} · EOD (close−prev)/prev
            </span>
          )}
        </div>

        {data && (
          <div className="flex flex-wrap gap-1.5">
            <Badge>Adv <strong>{data.breadth.advancers}</strong></Badge>
            <Badge>Dec <strong>{data.breadth.decliners}</strong></Badge>
            <Badge>Flat <strong>{data.breadth.unchanged}</strong></Badge>
            <Badge
              tone={parseFloat(data.breadth.avg_change_pct) >= 0 ? "up" : "down"}
            >Avg <strong>{fmtPct(data.breadth.avg_change_pct)}</strong></Badge>
          </div>
        )}

        {error && <Feedback tone="error">{error}</Feedback>}
        {loading && !data && <DeskLoader label="Loading movers" />}

        <div className={`grid gap-2 ${viewMode === "table" ? "lg:grid-cols-[minmax(0,1.6fr)_minmax(240px,0.7fr)]" : ""}`}>
          <section className="flex max-h-[calc(100vh-170px)] flex-col overflow-hidden ui-surface">
            <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
              <button
                type="button"
                title="Table"
                aria-label="Show table"
                aria-pressed={viewMode === "table"}
                onClick={() => setViewMode("table")}
                className={`flex items-center justify-center rounded-md px-2.5 py-1.5 ${viewMode === "table" ? "is-selected-slab" : ""}`}
              >
                <IconTable />
              </button>
              <button
                type="button"
                title="Charts"
                aria-label="Show charts"
                aria-pressed={viewMode === "charts"}
                onClick={() => setViewMode("charts")}
                className={`flex items-center justify-center rounded-md px-2.5 py-1.5 ${viewMode === "charts" ? "is-selected-slab" : ""}`}
              >
                <IconCandles />
              </button>
              <span className="flex-1" />
              <ListActions
                name={`Movers · ${side}`}
                items={list.map((m) => ({ symbol: m.symbol, line: `${fmtPct(m.change_pct)}${why[m.symbol] ? ` · ${why[m.symbol].label}: ${why[m.symbol].line}` : ""}` }))}
              />
            </div>
            {viewMode === "charts" ? (
              <div className="min-h-0 flex-1 overflow-hidden">
                <EngineGrid items={list.map((m) => ({ symbol: m.symbol, label: fmtPct(m.change_pct) }))} />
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
                      <th>Why (news engine)</th>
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
                          <td className="max-w-[320px] truncate text-xs" title={why[m.symbol] ? `${why[m.symbol].label}: ${why[m.symbol].line}${why[m.symbol].base_rate ? ` — ${why[m.symbol].base_rate}` : ""}` : undefined}>
                            {why[m.symbol] ? (
                              <>
                                <span className={`font-medium ${why[m.symbol].direction > 0 ? "text-up" : why[m.symbol].direction < 0 ? "text-down" : "text-primary"}`}>{why[m.symbol].label}</span>{" "}
                                <span className="text-secondary">{why[m.symbol].line}</span>
                                {!why[m.symbol].confirmed && <span className="text-warning"> · unconfirmed</span>}
                              </>
                            ) : (
                              <span className="text-muted">No filing or headline</span>
                            )}
                          </td>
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
          <aside className="ui-surface self-start p-4">
            {focus ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold">
                      <StockLink symbol={focus.symbol} className="hover:underline" />
                    </h2>
                    <p className="truncate text-sm text-secondary" title={focus.name}>{focus.name}</p>
                  </div>
                  {focus.circuit && <Badge tone="warning">At circuit limit</Badge>}
                </div>
                <p className={`mt-3 font-data text-3xl font-semibold tracking-tight ${parseFloat(focus.change_pct) >= 0 ? "text-up" : "text-down"}`}>
                  {fmtPct(focus.change_pct)}
                </p>
                <p className="text-xs text-muted">Session move</p>
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted">Close</dt>
                    <dd className="font-data font-medium">₹{fmtPrice(focus.close)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Volume</dt>
                    <dd className="font-data font-medium">{fmtVolume(focus.volume)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Delivery</dt>
                    <dd className="font-data font-medium">{focus.delivery_pct != null ? `${parseFloat(focus.delivery_pct).toFixed(1)}%` : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Rank</dt>
                    <dd className="font-data font-medium">#{focus.rank}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-muted">Sector · Industry</dt>
                    <dd className="font-medium">{[focus.sector, focus.industry].filter(Boolean).join(" · ") || "—"}</dd>
                  </div>
                </dl>
                {why[focus.symbol] && (
                  <div className="mt-4 border-t border-border pt-3">
                    <h3 className="text-xs text-muted">Why it moved</h3>
                    <StoryLine s={why[focus.symbol]} />
                    {why[focus.symbol].base_rate && <p className="mt-1 text-xs text-muted">{why[focus.symbol].base_rate}</p>}
                  </div>
                )}
                <Link href={`/stock/${encodeURIComponent(focus.symbol)}`} className="ui-button mt-4 w-full" data-variant="secondary">
                  Open stock page →
                </Link>
              </>
            ) : (
              <p className="text-sm text-secondary">Select a row to see its details.</p>
            )}
          </aside>
          )}
        </div>
      </div>
    </AppShell>
  );
}
