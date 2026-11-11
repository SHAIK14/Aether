"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { Badge, Button, Feedback, SegmentedControl, StatBlock, Surface } from "@/components/ui/primitives";
import { api, apiErrorMessage, type DealsResponse } from "@/lib/api";
import { downloadCsv } from "@/lib/exportDesk";
import { useAdminSession } from "@/lib/useAdminSession";

type Kind = "all" | "bulk" | "block";

export default function DealsPage() {
  const { getToken, isAdmin } = useAdminSession();
  const [kind, setKind] = useState<Kind>("all");
  const [hideHft, setHideHft] = useState(false);
  const [data, setData] = useState<DealsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.deals({ kind, hideHft }));
    } catch {
      setError("No deals yet. Sync NSE after 18:00 IST.");
      setData(null);
    }
  }, [kind, hideHft]);

  useEffect(() => {
    void load();
  }, [load]);

  const sync = async () => {
    setSyncing(true);
    try {
      const r = await api.dealsIngest(await getToken());
      setNote(`Pulled ${r.upserted} new rows · ${r.asof ?? "—"}`);
      await load();
    } catch (error) {
      setNote(apiErrorMessage(error, "Sync failed. Retry from the admin scheduler."));
    } finally {
      setSyncing(false);
    }
  };

  const rows = data?.rows ?? [];
  const net = data ? parseFloat(data.net_cr) : 0;

  return (
    <AppShell dense>
      <div className="flex flex-col gap-2">
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="text-sm font-semibold">Bulk / block</h1>
          <SegmentedControl label="Deal type">
            {(["all", "bulk", "block"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={kind === k ? "is-nav-active capitalize" : "capitalize"}
                aria-pressed={kind === k}
              >
                {k}
              </button>
            ))}
          </SegmentedControl>
          <label className="flex items-center gap-1.5 text-xs text-secondary">
            <input type="checkbox" checked={hideHft} onChange={(e) => setHideHft(e.target.checked)} />
            Hide HFT list
          </label>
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
          <DeskActions
            symbols={rows.map((r) => r.symbol)}
            onExport={() =>
              downloadCsv(
                `deals-${data?.asof ?? "asof"}`,
                ["date", "kind", "symbol", "side", "client", "qty", "price", "value_cr", "hft"],
                rows.map((r) => [
                  r.trade_date,
                  r.kind,
                  r.symbol,
                  r.side,
                  r.client_name,
                  r.qty,
                  r.price,
                  r.value_cr,
                  r.hft ? "Y" : "N",
                ])
              )
            }
          />
          <span className="ml-auto font-data text-xs text-muted">{data?.asof ?? "—"}</span>
        </header>

        {note && <Feedback>{note}</Feedback>}
        {error && <Feedback tone="error">{error}</Feedback>}

        {data && (
          <Surface className="grid grid-cols-1 gap-2 p-2 sm:grid-cols-3">
            <StatBlock label="Bought ₹Cr" value={fmtCr(data.buy_cr)} />
            <StatBlock label="Sold ₹Cr" value={fmtCr(data.sell_cr)} />
            <StatBlock label="Net ₹Cr" value={`${net > 0 ? "+" : ""}${fmtCr(data.net_cr)}`} tone={net >= 0 ? "up" : "down"} />
          </Surface>
        )}

        <section className="overflow-hidden ui-surface">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-xs text-muted">
                <th className="px-3 py-2">Sym</th>
                <th className="px-3 py-2">Kind</th>
                <th className="px-3 py-2">Side</th>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2 text-right">Price</th>
                <th className="px-3 py-2 text-right">₹Cr</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.symbol}-${r.client_name}-${i}`} className="border-b border-border/70">
                  <td className="px-3 py-1.5 font-data font-semibold">
                    <StockLink symbol={r.symbol} />
                  </td>
                  <td className="px-3 py-1.5 text-xs capitalize text-secondary">{r.kind}</td>
                  <td className="px-3 py-1.5">
                    {/* Label + tint, not colour alone */}
                    <Badge tone={r.side === "buy" ? "up" : "down"}>{r.side === "buy" ? "Buy" : "Sell"}</Badge>
                  </td>
                  <td className="max-w-[280px] truncate px-3 py-1.5 text-[12px]" title={r.client_name}>
                    {r.client_name}
                    {r.hft && <Badge className="ml-1">HFT</Badge>}
                  </td>
                  <td className="px-3 py-1.5 text-right font-data text-[12px]">{r.qty.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-1.5 text-right font-data text-[12px]">{fmtPrice(r.price)}</td>
                  <td className="px-3 py-1.5 text-right font-data text-[12px]">{fmtCr(r.value_cr)}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-[12px] text-muted">
                    Empty. Bulk prints after ~18:00 IST · block after ~14:30.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
        <p className="text-xs text-muted">{data?.formula}</p>
      </div>
    </AppShell>
  );
}

/** NSE prints prices to 4 decimals ("671.1000"); show 2 like every other price. */
function fmtPrice(raw: string | number) {
  const n = typeof raw === "number" ? raw : parseFloat(raw);
  if (Number.isNaN(n)) return "—";
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtCr(raw: string) {
  const n = parseFloat(raw);
  if (Number.isNaN(n)) return "—";
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}
