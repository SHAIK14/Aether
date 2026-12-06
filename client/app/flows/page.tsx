"use client";

import { PageIntro } from "@/components/ui/PageIntro";
import { useCallback, useEffect, useState } from "react";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { AppShell } from "@/components/shell/AppShell";
import { Button, Feedback, StatBlock, Surface } from "@/components/ui/primitives";
import { api, apiErrorMessage, type FlowsResponse } from "@/lib/api";
import { useAdminSession } from "@/lib/useAdminSession";

export default function FlowsPage() {
  const { getToken, isAdmin } = useAdminSession();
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
      const r = await api.flowsIngest(await getToken());
      setNote(`NSE ${r.asof ?? "—"}`);
      await load();
    } catch (error) {
      setNote(apiErrorMessage(error, "Sync failed. Retry from the admin scheduler."));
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
        <PageIntro>
          Money foreign (FII) and Indian (DII) institutions put into or took out
          of NSE cash stocks each day, in ₹ crore. Green = they bought more than
          they sold.
        </PageIntro>
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="text-sm font-semibold">FII / DII</h1>
          {isAdmin && (
            <Button
              type="button"
              onClick={() => void sync()}
              disabled={syncing}
              variant="primary"
            >
              {syncing ? "Pulling…" : "Sync NSE"}
            </Button>
          )}
          <span className="ml-auto font-data text-xs text-muted">
            {data?.asof ?? "—"}
            {t?.provisional ? " · provisional" : ""}
          </span>
        </header>
        {note && <Feedback>{note}</Feedback>}
        {error && <Feedback tone="error">{error}</Feedback>}
        {!data && !error && (
          <DeskLoader variant="inline" label="Loading FII / DII flows…" />
        )}

        {t && (
          <Surface className="grid grid-cols-1 gap-2 p-2 sm:grid-cols-2 lg:grid-cols-4">
            <StatBlock label="FII net ₹Cr" value={fmtCr(t.fii_net_cr)} tone={tone(fii) ?? "neutral"} />
            <StatBlock label="DII net ₹Cr" value={fmtCr(t.dii_net_cr)} tone={tone(dii) ?? "neutral"} />
            <StatBlock label="FII bought ₹Cr" value={fmtCr(t.fii_buy_cr, false)} />
            <StatBlock label="FII sold ₹Cr" value={fmtCr(t.fii_sell_cr, false)} />
          </Surface>
        )}

        <section className="ui-surface overflow-hidden">
          <div className="flex items-baseline justify-between px-4 pt-3">
            <h2 className="text-sm font-semibold text-primary">FII net, ₹ Cr</h2>
            <span className="text-xs text-muted">Last {data?.series.length ?? 0} sessions</span>
          </div>
          {data && data.series.length > 1 ? <NetBars series={data.series} /> : <p className="px-4 py-8 text-xs text-muted">Need more sessions.</p>}
        </section>

        {data && data.series.length > 0 && (
          <section className="ui-surface overflow-hidden">
            <h2 className="px-4 pb-2 pt-3 text-sm font-semibold text-primary">Daily prints, ₹ Cr</h2>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="num">FII bought</th>
                    <th className="num">FII sold</th>
                    <th className="num">FII net</th>
                    <th className="num">DII bought</th>
                    <th className="num">DII sold</th>
                    <th className="num">DII net</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.series].reverse().map((d, _i, rows) => {
                    const allProvisional = rows.every((r) => r.provisional);
                    const fn = d.fii_net_cr != null ? parseFloat(d.fii_net_cr) : null;
                    const dn = d.dii_net_cr != null ? parseFloat(d.dii_net_cr) : null;
                    return (
                      <tr key={d.trade_date} className="cursor-default">
                        <td className="font-data text-secondary">
                          {d.trade_date}
                          {d.provisional && !allProvisional && <span className="ml-2 text-xs text-muted">provisional</span>}
                        </td>
                        <td className="num font-data">{fmtCr(d.fii_buy_cr, false)}</td>
                        <td className="num font-data">{fmtCr(d.fii_sell_cr, false)}</td>
                        <td className={`num font-data font-semibold ${fn == null ? "" : fn >= 0 ? "text-up" : "text-down"}`}>{fmtCr(d.fii_net_cr)}</td>
                        <td className="num font-data">{fmtCr(d.dii_buy_cr, false)}</td>
                        <td className="num font-data">{fmtCr(d.dii_sell_cr, false)}</td>
                        <td className={`num font-data font-semibold ${dn == null ? "" : dn >= 0 ? "text-up" : "text-down"}`}>{fmtCr(d.dii_net_cr)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <p className="text-xs text-muted">
          NSE cash-market FII/DII flows in ₹ crore.{" "}
          {data && data.series.length > 0 && data.series.every((d) => d.provisional)
            ? "All sessions shown are provisional figures."
            : "The latest session is provisional until NSE finalises it."}
        </p>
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

/** Net figures are signed; gross buy/sell totals are not (a sale is not "+"). */
function fmtCr(raw: string | null | undefined, signed = true) {
  if (raw == null) return "—";
  const n = parseFloat(raw);
  if (Number.isNaN(n)) return "—";
  const sign = signed && n > 0 ? "+" : "";
  return `${sign}${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function tone(n: number | null): "up" | "down" | undefined {
  if (n == null) return undefined;
  return n >= 0 ? "up" : "down";
}
