"use client";

import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { api, type SectorOverviewResponse, type SectorOverviewRow } from "@/lib/api";
import { deskParam } from "@/lib/deskQuery";
import { changeClass } from "@/lib/format";

const LEVEL_LABEL: Record<string, string> = { sector: "Sector", industry: "Industry" };
const LEVEL_LABEL_PLURAL: Record<string, string> = { sector: "sectors", industry: "industries" };

function pillStyle(on: boolean) {
  return {
    background: on ? "var(--accent)" : "transparent",
    color: on ? "var(--accent-ink)" : "rgba(255,255,255,0.72)",
  };
}

function n(v: string | null, d = 1): string {
  if (v == null) return "—";
  return parseFloat(v).toFixed(d);
}

function pct(v: string | null, d = 2): string {
  if (v == null) return "—";
  const f = parseFloat(v);
  return `${f >= 0 ? "+" : ""}${f.toFixed(d)}%`;
}

function isAccelerating(r: SectorOverviewRow): boolean {
  if (r.conviction_score_5d == null || r.conviction_score_22d == null) return false;
  const rate5 = parseFloat(r.conviction_score_5d) / 5;
  const rate22 = parseFloat(r.conviction_score_22d) / 22;
  return rate5 > rate22 && rate5 > 0;
}

export default function SectorIndicesPage() {
  const [level, setLevel] = useState("sector");
  const [data, setData] = useState<SectorOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [methodHover, setMethodHover] = useState(false);
  const [sortKey, setSortKey] = useState<keyof SectorOverviewRow>("conviction_score_5d");
  const [sortDir, setSortDir] = useState<1 | -1>(-1);
  const [focusName, setFocusName] = useState<string | null>(null);
  const focusRef = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    setFocusName(deskParam("name"));
  }, []);

  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "center" });
  }, [focusName, data]);

  useEffect(() => {
    let on = true;
    setLoading(true);
    void api
      .sectorOverview({ level })
      .then((r) => {
        if (!on) return;
        setData(r);
        setError(null);
      })
      .catch(() => on && setError("Could not load sector indices."))
      .finally(() => on && setLoading(false));
    return () => {
      on = false;
    };
  }, [level]);

  const rows = [...(data?.sectors ?? [])].sort((a, b) => {
    const av = a[sortKey];
    const bv = b[sortKey];
    const af = av == null ? -Infinity : typeof av === "number" ? av : parseFloat(av as string);
    const bf = bv == null ? -Infinity : typeof bv === "number" ? bv : parseFloat(bv as string);
    return (af - bf) * sortDir;
  });

  function sortBy(key: keyof SectorOverviewRow) {
    if (sortKey === key) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortKey(key);
      setSortDir(-1);
    }
  }

  const th = (label: string, key: keyof SectorOverviewRow) => (
    <th className="num cursor-pointer select-none" onClick={() => sortBy(key)}>
      {label}
      {sortKey === key ? (sortDir === 1 ? " ↑" : " ↓") : ""}
    </th>
  );

  return (
    <AppShell dense>
      <div
        className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2.5"
        style={{ background: "var(--charcoal)", color: "#fff" }}
      >
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">
            Sector Indices
          </div>
          <div className="font-data text-[12px] text-accent">Breadth · Conviction Score · Turnover</div>
        </div>

        <div className="flex overflow-hidden rounded-md border border-white/15">
          {["sector", "industry"].map((lvl) => (
            <button
              key={lvl}
              type="button"
              className="px-2.5 py-1.5 font-data text-[11px] font-semibold"
              style={pillStyle(level === lvl)}
              onClick={() => setLevel(lvl)}
            >
              {LEVEL_LABEL[lvl]}
            </button>
          ))}
        </div>

        <div
          className="relative ml-auto"
          onMouseEnter={() => setMethodHover(true)}
          onMouseLeave={() => setMethodHover(false)}
        >
          <span className="cursor-help rounded-md border border-white/15 px-2.5 py-1.5 font-data text-[11px] font-semibold text-white/72">
            ? What&apos;s Score
          </span>
          {methodHover && data?.methodology && (
            <div
              className="absolute right-0 top-[calc(100%+6px)] z-10 w-80 rounded-lg border border-white/15 p-3 text-[11px] leading-relaxed shadow-lg"
              style={{ background: "var(--charcoal)", color: "rgba(255,255,255,0.85)" }}
            >
              {data.methodology}
            </div>
          )}
        </div>

        <span className="font-data text-[11px] text-white/45">
          {data?.asof ? `As of ${data.asof}` : "—"} · {rows.length} {LEVEL_LABEL_PLURAL[level]}
        </span>
      </div>

      {error && <p className="mt-2 text-sm text-down">{error}</p>}

      {loading && (
        <div className="mt-6 rounded-xl border border-border bg-surface py-16">
          <DeskLoader label="Loading sector indices" variant="inline" className="justify-center" />
        </div>
      )}

      {!loading && rows.length > 0 && (
        <section className="mt-3 overflow-hidden rounded-xl border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>{LEVEL_LABEL[level]}</th>
                  <th className="num">Stocks</th>
                  <th className="num">Close</th>
                  <th className="num">1D%</th>
                  <th className="num">5D%</th>
                  <th className="num">22D%</th>
                  <th className="num">66D%</th>
                  <th className="num">RSI</th>
                  <th className="num">PE</th>
                  <th className="num" title="This sector's PE rank vs every other sector today — 0 = cheapest, 100 = priciest">
                    PE Pctl
                  </th>
                  <th className="num">5D Turn (Cr)</th>
                  <th className="num">22D Turn (Cr)</th>
                  <th className="num">Surge%</th>
                  <th className="num">Deliv%</th>
                  <th className="num" title="% of rated constituents with our A/B accumulation rating">
                    Acc A/B%
                  </th>
                  <th className="num">Breadth 5D</th>
                  {th("Score 5D", "conviction_score_5d")}
                  {th("Score 22D", "conviction_score_22d")}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const accel = isAccelerating(r);
                  const on = focusName === r.sector;
                  return (
                    <tr
                      key={r.sector}
                      ref={on ? focusRef : undefined}
                      className={on ? "selected" : undefined}
                    >
                      <td className="max-w-40 truncate font-medium">
                        {r.sector}
                        {accel && (
                          <span
                            className="ml-1.5 rounded px-1 py-0.5 font-data text-[9px] font-semibold text-up"
                            title="5D conviction rate exceeds the 22D rate — recent activity is accelerating vs the trailing-month baseline"
                          >
                            ▲ accel
                          </span>
                        )}
                      </td>
                      <td className="num font-data text-muted">{r.member_count}</td>
                      <td className="num font-data font-semibold">{n(r.close, 1)}</td>
                      <td className={`num font-data font-semibold ${r.chg_1d_pct ? changeClass(r.chg_1d_pct) : ""}`}>
                        {pct(r.chg_1d_pct)}
                      </td>
                      <td className={`num font-data font-semibold ${r.chg_5d_pct ? changeClass(r.chg_5d_pct) : ""}`}>
                        {pct(r.chg_5d_pct)}
                      </td>
                      <td className={`num font-data font-semibold ${r.chg_22d_pct ? changeClass(r.chg_22d_pct) : ""}`}>
                        {pct(r.chg_22d_pct)}
                      </td>
                      <td className={`num font-data font-semibold ${r.chg_66d_pct ? changeClass(r.chg_66d_pct) : ""}`}>
                        {pct(r.chg_66d_pct)}
                      </td>
                      <td className="num font-data text-secondary">{n(r.rsi14, 1)}</td>
                      <td className="num font-data text-secondary">{n(r.pe_median, 1)}</td>
                      <td className="num font-data text-muted">{n(r.pe_percentile, 0)}</td>
                      <td className="num font-data text-muted">{n(r.avg_turnover_5d_cr, 0)}</td>
                      <td className="num font-data text-muted">{n(r.avg_turnover_22d_cr, 0)}</td>
                      <td
                        className={`num font-data font-semibold ${
                          r.turnover_surge_pct ? changeClass(r.turnover_surge_pct) : ""
                        }`}
                      >
                        {pct(r.turnover_surge_pct, 1)}
                      </td>
                      <td className="num font-data text-secondary">{n(r.avg_delivery_pct, 1)}</td>
                      <td className="num font-data text-secondary" title={`${r.acc_dis_rated} rated`}>
                        {n(r.acc_dis_ab_pct, 0)}
                      </td>
                      <td className="num font-data text-secondary">
                        {r.breadth_5d_up}/{r.breadth_5d_total}
                      </td>
                      <td className="num font-data font-semibold text-primary">{n(r.conviction_score_5d, 0)}</td>
                      <td className="num font-data text-muted">{n(r.conviction_score_22d, 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </AppShell>
  );
}
