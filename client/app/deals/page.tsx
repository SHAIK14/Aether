"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { api, type DealsResponse } from "@/lib/api";
import { downloadCsv } from "@/lib/exportDesk";

type Kind = "all" | "bulk" | "block";

export default function DealsPage() {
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
      const r = await api.dealsIngest();
      setNote(`Pulled ${r.upserted} new rows · ${r.asof ?? "—"}`);
      await load();
    } catch {
      setNote("NSE blocked the pull. Retry from terminal.");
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
          <div className="flex rounded-md border border-border p-0.5">
            {(["all", "bulk", "block"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded px-2 py-0.5 text-[11px] font-semibold capitalize ${
                  kind === k ? "is-selected-slab" : ""
                }`}
                style={kind === k ? undefined : { color: "var(--text-secondary)" }}
              >
                {k}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-secondary">
            <input type="checkbox" checked={hideHft} onChange={(e) => setHideHft(e.target.checked)} />
            Hide HFT list
          </label>
          <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing}
            className="rounded-lg is-cta-charcoal px-3 py-1.5 text-[12px] font-semibold disabled:opacity-50"
          >
            {syncing ? "Pulling…" : "Sync NSE"}
          </button>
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
          <span className="ml-auto font-data text-[10px] text-muted">{data?.asof ?? "—"}</span>
        </header>

        {note && <p className="text-[12px] text-muted">{note}</p>}
        {error && <p className="text-sm text-down">{error}</p>}

        {data && (
          <div className="grid grid-cols-3 gap-px overflow-hidden rounded-xl" style={{ background: "var(--charcoal)" }}>
            <Stat k="Buy ₹Cr" v={fmtCr(data.buy_cr)} tone="up" />
            <Stat k="Sell ₹Cr" v={fmtCr(data.sell_cr)} tone="down" />
            <Stat k="Net ₹Cr" v={fmtCr(data.net_cr)} tone={net >= 0 ? "up" : "down"} />
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted">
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
                  <td className="px-3 py-1.5 text-[11px] uppercase text-muted">{r.kind}</td>
                  <td className={`px-3 py-1.5 font-data text-[11px] uppercase ${r.side === "buy" ? "text-up" : "text-down"}`}>
                    {r.side}
                  </td>
                  <td className="max-w-[280px] truncate px-3 py-1.5 text-[12px]" title={r.client_name}>
                    {r.client_name}
                    {r.hft && <span className="ml-1 text-[10px] text-muted">HFT</span>}
                  </td>
                  <td className="px-3 py-1.5 text-right font-data text-[12px]">{r.qty.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-1.5 text-right font-data text-[12px]">{r.price}</td>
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
        <p className="text-[10px] text-muted">{data?.formula}</p>
      </div>
    </AppShell>
  );
}

function fmtCr(raw: string) {
  const n = parseFloat(raw);
  if (Number.isNaN(n)) return "—";
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function Stat({ k, v, tone }: { k: string; v: string; tone?: "up" | "down" }) {
  return (
    <div className="px-3 py-2.5" style={{ background: "var(--charcoal)", color: "#f5f5f2" }}>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">{k}</div>
      <div
        className="font-data text-[20px] font-semibold leading-none"
        style={{ color: tone === "up" ? "var(--up)" : tone === "down" ? "var(--down)" : "#f5f5f2" }}
      >
        {v}
      </div>
    </div>
  );
}
