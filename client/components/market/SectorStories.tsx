"use client";

/** "Several companies in one sector with the same kind of news within a few days"
 * (news engine sector clusters), for the sector, industry and rotation pages. */

import { useEffect, useState } from "react";
import { StockLink } from "@/components/stock/StockLink";

type Cluster = { sector: string; type: string; label: string; symbols: string[]; from: string; to: string };

export function SectorStories({ days = 10, filter }: { days?: number; filter?: (sector: string) => boolean }) {
  const [rows, setRows] = useState<Cluster[] | null>(null);
  useEffect(() => {
    let live = true;
    void fetch(`/api/v1/news/clusters?days=${days}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((d: Cluster[]) => live && setRows(d))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [days]);
  const shown = (rows ?? []).filter((c) => !filter || filter(c.sector));
  if (rows == null || shown.length === 0) return null;
  return (
    <section className="ui-surface shrink-0 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[12px] font-medium text-muted">Sector stories · same kind of news at several companies in {days} days</h2>
        <a href="/news" className="text-xs text-muted hover:text-primary hover:underline">
          News
        </a>
      </div>
      <ul className="mt-1.5 grid gap-x-6 gap-y-1.5 text-[12px] lg:grid-cols-2">
        {shown.slice(0, 8).map((c) => (
          <li key={`${c.sector}-${c.type}-${c.from}`} className="min-w-0">
            <div className="font-medium text-primary">{c.label}</div>
            <div className="flex flex-wrap gap-x-2 font-data text-xs text-muted">
              {c.symbols.slice(0, 10).map((s) => (
                <StockLink key={s} symbol={s} className="hover:text-primary hover:underline" />
              ))}
              {c.symbols.length > 10 && <span>+{c.symbols.length - 10}</span>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
