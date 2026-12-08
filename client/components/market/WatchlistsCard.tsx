"use client";

/** Today: how each of your chart watchlists did. Lists come from the same storage the
 * chart uses (your account when signed in, this browser otherwise). Per list: up / down,
 * the median move, and the biggest movers either way. Opens the list in the chart. */

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { StockLink } from "@/components/stock/StockLink";
import { Card, signed } from "@/components/ui/kit";
import { createAetherStorage } from "@/lib/chartEngine/aetherStorage";
import { openInChart } from "@/lib/chartEngine/handoff";
import { useAdminSession } from "@/lib/useAdminSession";

type Watchlist = { id: string; name: string; symbols: string[] };
type Q = { symbol: string; change_pct: number };

const isSection = (s: string) => s.startsWith("###");

export function WatchlistsCard() {
  const { getToken } = useAdminSession();
  const [lists, setLists] = useState<Watchlist[] | null>(null);
  const [quotes, setQuotes] = useState<Map<string, number>>(new Map());

  useEffect(() => {
    let live = true;
    const storage = createAetherStorage(getToken);
    void storage
      .load<Watchlist[]>("watchlists")
      .then((l) => live && setLists((l ?? []).filter((x) => x.symbols.some((s) => !isSection(s)))))
      .catch(() => live && setLists([]));
    return () => {
      live = false;
    };
  }, [getToken]);

  useEffect(() => {
    const syms = [...new Set((lists ?? []).flatMap((l) => l.symbols.filter((s) => !isSection(s))))];
    if (!syms.length) return;
    let live = true;
    (async () => {
      const m = new Map<string, number>();
      for (let i = 0; i < syms.length; i += 300) {
        const r = await fetch(`/api/v1/quotes?symbols=${encodeURIComponent(syms.slice(i, i + 300).join(","))}`)
          .then((x) => (x.ok ? (x.json() as Promise<{ quotes: Q[] }>) : { quotes: [] }))
          .catch(() => ({ quotes: [] as Q[] }));
        r.quotes.forEach((q) => m.set(q.symbol, q.change_pct));
      }
      if (live) setQuotes(m);
    })();
    return () => {
      live = false;
    };
  }, [lists]);

  const rows = useMemo(
    () =>
      (lists ?? []).map((l) => {
        const syms = l.symbols.filter((s) => !isSection(s));
        const moves = syms.map((s) => ({ s, v: quotes.get(s) })).filter((x): x is { s: string; v: number } => x.v != null);
        const sorted = [...moves].sort((a, b) => b.v - a.v);
        const med = sorted.length ? sorted[Math.floor(sorted.length / 2)].v : null;
        return { l, syms, up: moves.filter((x) => x.v > 0).length, down: moves.filter((x) => x.v < 0).length, med, best: sorted.slice(0, 2), worst: sorted.slice(-2).reverse().filter((x) => x.v < 0) };
      }),
    [lists, quotes],
  );

  return (
    <Card className="flex flex-col gap-4 p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="t-heading text-primary">Your watchlists</h2>
        <Link href="/chart" className="t-label text-accent hover:underline">
          Manage →
        </Link>
      </div>
      {lists == null ? (
        <p className="t-caption">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="t-body text-secondary">
          No watchlists yet. Make one in the{" "}
          <Link href="/chart" className="text-accent hover:underline">
            chart
          </Link>{" "}
          with the + button, and it shows here every day.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {rows.slice(0, 5).map(({ l, syms, up, down, med, best, worst }) => (
            <li key={l.id} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-3">
                <button type="button" onClick={() => openInChart(l.name, syms)} className="t-label truncate text-left text-primary hover:underline" title="Open in the chart">
                  {l.name} <span className="num font-normal text-muted">{syms.length}</span>
                </button>
                <span className="num shrink-0 text-[12px] text-secondary">
                  <span className="text-up">{up} up</span> · <span className="text-down">{down} down</span>
                  {med != null && (
                    <>
                      {" · median "}
                      <span className={med >= 0 ? "text-up" : "text-down"}>{signed(med, 2, "%")}</span>
                    </>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
                {[...best, ...worst].map((x) => (
                  <span key={x.s} className="flex items-baseline gap-1">
                    <StockLink symbol={x.s} className="font-semibold text-primary hover:underline" />
                    <span className={`num ${x.v >= 0 ? "text-up" : "text-down"}`}>{signed(x.v, 2, "%")}</span>
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
