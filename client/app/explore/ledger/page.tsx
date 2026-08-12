"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ExploreTabs } from "@/components/explore/ExploreTabs";
import { DeskLoaderBlock } from "@/components/ui/DeskLoader";
import { api, type BrowseResponse } from "@/lib/api";

export default function ExploreLedgerPage() {
  const [data, setData] = useState<BrowseResponse | null>(null);
  const [sectorFilter, setSectorFilter] = useState<string>("all");
  const [tab, setTab] = useState<"sectors" | "industries">("sectors");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.browse();
      setData(res);
    } catch {
      setError("Could not reach Aether API.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filteredIndustries = useMemo(() => {
    if (!data) return [];
    if (sectorFilter === "all") return data.industries;
    return data.industries.filter((i) => i.sector === sectorFilter);
  }, [data, sectorFilter]);

  const mappedTotal = useMemo(
    () => data?.sectors.reduce((sum, s) => sum + s.total, 0) ?? 0,
    [data]
  );

  return (
    <AppShell>
      <ExploreTabs />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <p className="text-sm text-secondary">
          Full sector & industry list
          <span className="ml-2">· {mappedTotal.toLocaleString("en-IN")} NSE symbols</span>
        </p>
        <div className="flex rounded-lg border border-border bg-surface p-0.5 shadow-sm">
          {(["sectors", "industries"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-md px-4 py-1.5 text-sm font-medium capitalize transition-colors ${
                  tab === t ? "is-selected-slab" : "text-secondary hover:text-primary"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-down/30 bg-down/5 px-4 py-2 text-sm text-down">
          {error}
        </div>
      )}

      {loading ? (
        <DeskLoaderBlock label="Loading ledger" className="min-h-[24rem]" />
      ) : data && tab === "sectors" ? (
        <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Sector</th>
                <th className="num">Industries</th>
                <th className="num">Stocks</th>
              </tr>
            </thead>
            <tbody>
              {data.sectors.map((s, i) => (
                <tr key={s.sector}>
                  <td className="font-data text-secondary">{i + 1}</td>
                  <td className="font-semibold text-primary">{s.sector}</td>
                  <td className="num font-data text-secondary">{s.industry_count}</td>
                  <td className="num font-data text-secondary">{s.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : data ? (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSectorFilter("all")}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                sectorFilter === "all"
                  ? "is-selected-slab border-transparent"
                  : "border-border text-secondary hover:bg-hover"
              }`}
            >
              All sectors
            </button>
            {data.sectors.map((s) => (
              <button
                key={s.sector}
                type="button"
                onClick={() => setSectorFilter(s.sector)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  sectorFilter === s.sector
                    ? "is-selected-slab border-transparent"
                    : "border-border text-secondary hover:bg-hover"
                }`}
              >
                {s.sector}
              </button>
            ))}
          </div>
          <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Industry</th>
                  <th>Sector</th>
                  <th className="num">Stocks</th>
                </tr>
              </thead>
              <tbody>
                {filteredIndustries.map((ind, i) => (
                  <tr key={`${ind.sector}-${ind.industry}`}>
                    <td className="font-data text-secondary">{i + 1}</td>
                    <td className="font-semibold text-primary">{ind.industry}</td>
                    <td>
                      <span className="rounded bg-hover px-2 py-0.5 text-xs text-secondary">
                        {ind.sector}
                      </span>
                    </td>
                    <td className="num font-data text-secondary">{ind.stock_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </AppShell>
  );
}
