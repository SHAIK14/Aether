"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { DeskActions } from "@/components/ui/DeskActions";
import { api, type GroupRankRow, type IndustryDayStock } from "@/lib/api";
import { exportPulseCsv } from "@/lib/exportDesk";
import { changeClass, fmtDateShort, fmtPct, fmtPrice } from "@/lib/format";

export default function GroupsPage() {
  const [groups, setGroups] = useState<GroupRankRow[]>([]);
  const [selected, setSelected] = useState<GroupRankRow | null>(null);
  const [tradingDate, setTradingDate] = useState<string | undefined>();
  const [dates, setDates] = useState<string[]>([]);
  const [formula, setFormula] = useState("");
  const [minStocks, setMinStocks] = useState(5);
  const [minMcap, setMinMcap] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (opts?: { date?: string; min?: number; mcap?: number }) => {
      const date = opts?.date ?? tradingDate;
      const min = opts?.min ?? minStocks;
      const mcap = opts?.mcap ?? minMcap;
      setLoading(true);
      setError(null);
      try {
        const [res, d] = await Promise.all([
          api.groupRank({
            date,
            minStocks: min,
            minMarketCapCr: mcap,
            limit: 80,
            leaders: 10,
          }),
          api.dates(),
        ]);
        setGroups(res.groups);
        setFormula(res.formula);
        setDates(d.dates);
        setTradingDate(res.trading_date);
        setSelected((prev) => {
          if (!prev) return res.groups[0] ?? null;
          return res.groups.find((g) => g.industry === prev.industry) ?? res.groups[0] ?? null;
        });
      } catch {
        setError("Could not load group ranks. Need ~6 months of EOD prices.");
        setGroups([]);
        setSelected(null);
      } finally {
        setLoading(false);
      }
    },
    [tradingDate, minStocks, minMcap]
  );

  useEffect(() => {
    void load({ date: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const focus = selected ?? groups[0] ?? null;
  const leaders = useMemo(() => {
    const rows = [...(focus?.leaders ?? [])];
    rows.sort((a, b) => {
      const ra = a.rs_rating ?? -1;
      const rb = b.rs_rating ?? -1;
      return rb - ra;
    });
    return rows;
  }, [focus]);

  const nGroups = focus?.group_count ?? groups.length;
  const top40 = focus ? focus.rank <= 40 : false;

  return (
    <AppShell
      dense
      tradingDate={tradingDate}
      dates={dates}
      onDateChange={(d) => {
        setTradingDate(d);
        void load({ date: d });
      }}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {tradingDate && (
            <span className="font-data text-[12px] text-secondary">
              As of {fmtDateShort(tradingDate)} · 6-month window (126 sessions)
            </span>
          )}
          <DeskActions
            symbols={leaders.map((s) => s.symbol)}
            onExport={() =>
              exportPulseCsv(
                `aether-groups-${focus?.industry ?? "none"}-${tradingDate ?? "asof"}.csv`,
                leaders,
                "6M"
              )
            }
          />
        </div>

        <div className="rounded-xl border border-border bg-surface px-3 py-2.5">
          <p className="text-[12px] leading-relaxed text-secondary">
            <span className="font-semibold text-primary">Groups</span> ranks industries by the{" "}
            <span className="text-primary">typical (median) member’s 6-month return</span>. Rank 1 =
            strongest group. This is not Pulse (today’s cluster) and not Sector RS (one stock vs the
            universe).
          </p>
          <div className="mt-2.5 flex flex-wrap items-end gap-4 text-[12px]">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-secondary">
                Min names
              </span>
              <select
                value={minStocks}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMinStocks(v);
                  void load({ min: v });
                }}
                className="rounded-md border border-border bg-page px-2 py-1.5 font-data"
              >
                {[3, 5, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}+
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-secondary">
                Market cap ₹Cr
              </span>
              <select
                value={minMcap}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMinMcap(v);
                  void load({ mcap: v });
                }}
                className="rounded-md border border-border bg-page px-2 py-1.5 font-data"
              >
                <option value={0}>Any</option>
                <option value={1000}>≥ 1000</option>
                <option value={5000}>≥ 5000</option>
              </select>
            </label>
          </div>
        </div>

        {error && <p className="text-sm text-down">{error}</p>}
        {loading && !groups.length && <p className="text-sm text-secondary">Loading 6m ranks…</p>}

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(300px,0.8fr)]">
          <section className="max-h-[calc(100vh-220px)] overflow-auto rounded-xl border border-border bg-surface">
            <div className="sticky top-0 z-[2] border-b border-border bg-surface px-3 py-2.5">
              <h2 className="text-sm font-semibold text-primary">
                Industry rank · {nGroups} groups
              </h2>
              <p className="text-[11px] text-secondary">
                Focus research on ranks 1–40 (MarketSmith public rule of thumb)
              </p>
            </div>
            <table className="desk-table">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Industry</th>
                  <th>Sector</th>
                  <th className="num">6M med</th>
                  <th className="num">n</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const on = focus?.industry === g.industry;
                  return (
                    <tr
                      key={g.industry}
                      className={on ? "selected" : ""}
                      onClick={() => setSelected(g)}
                      style={
                        on
                          ? { background: "var(--accent)", color: "var(--accent-ink)" }
                          : undefined
                      }
                    >
                      <td className="num font-data font-semibold">{g.rank}</td>
                      <td className="font-medium">{g.industry}</td>
                      <td className="max-w-[140px] truncate text-secondary">{g.sector ?? "—"}</td>
                      <td className={`num font-data ${on ? "" : changeClass(g.median_return_pct)}`}>
                        {fmtPct(g.median_return_pct)}
                      </td>
                      <td className="num font-data">{g.stock_count}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <aside className="flex max-h-[calc(100vh-220px)] flex-col gap-2 overflow-hidden">
            {focus && (
              <div className="shrink-0 rounded-xl border border-border bg-surface p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-lg font-semibold leading-tight">{focus.industry}</h3>
                  <span className="font-data text-sm font-semibold">
                    #{focus.rank}
                    <span className="text-secondary"> / {focus.group_count}</span>
                  </span>
                </div>
                <p className="text-[12px] text-secondary">{focus.sector}</p>
                <p className="mt-2 text-[13px] text-primary">
                  Typical name returned {fmtPct(focus.median_return_pct)} over 6 months.
                  {top40
                    ? " Inside the top-40 band."
                    : " Outside top 40 — weaker group leadership."}
                </p>
              </div>
            )}

            <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-surface">
              <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
                <div>
                  <h2 className="text-sm font-semibold">Leaders in this group</h2>
                  <p className="text-[11px] text-secondary">Sorted by stock RS · 6M return shown</p>
                </div>
                <DeskActions
                  symbols={leaders.map((s) => s.symbol)}
                  onExport={() =>
                    exportPulseCsv(
                      `aether-group-leaders-${focus?.industry ?? "x"}.csv`,
                      leaders,
                      "6M"
                    )
                  }
                  dense
                />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {!leaders.length ? (
                  <p className="px-3 py-6 text-center text-[12px] text-secondary">
                    No leaders for this group.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {leaders.map((r: IndustryDayStock) => (
                      <li
                        key={r.symbol}
                        className="flex items-baseline justify-between gap-2 px-3 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="font-data text-[13px] font-bold">{r.symbol}</div>
                          <div className="truncate text-[10px] text-secondary">{r.name}</div>
                        </div>
                        <div className="shrink-0 text-right font-data text-[11px]">
                          <div className="flex items-baseline justify-end gap-2">
                            <span className={changeClass(r.change_pct)}>
                              6M {fmtPct(r.change_pct)}
                            </span>
                            <span className="text-secondary">RS {r.rs_rating ?? "—"}</span>
                          </div>
                          <div className="text-[10px] text-secondary">
                            {r.close != null ? fmtPrice(r.close) : "—"}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </aside>
        </div>
        {formula && (
          <p className="font-data text-[10px] text-muted">{formula}</p>
        )}
      </div>
    </AppShell>
  );
}
