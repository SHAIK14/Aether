"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { ExploreTabs } from "@/components/explore/ExploreTabs";
import { DeskLoaderBlock } from "@/components/ui/DeskLoader";
import { TaxonomyMaze, sectorColorMap } from "@/components/map/TaxonomyMaze";
import { api, type TaxonomyMacro, type TaxonomyResponse } from "@/lib/api";

export default function ExploreAtlasPage() {
  const [data, setData] = useState<TaxonomyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    (async () => {
      try {
        setError(null);
        setData(await api.taxonomy());
      } catch {
        setError("Could not load taxonomy. Is the API running on :8001?");
      }
    })();
  }, []);

  const colors = useMemo(() => (data ? sectorColorMap(data.tree) : new Map()), [data]);

  const selectedSector = useMemo(() => {
    if (!data || !selected) return null;
    for (const macro of data.tree) {
      const hit = macro.sectors.find((s) => s.name === selected);
      if (hit) return { macro: macro.name, sector: hit };
    }
    return null;
  }, [data, selected]);

  const filteredTree: TaxonomyMacro[] = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    if (!q) return data.tree;
    return data.tree
      .map((macro) => ({
        ...macro,
        sectors: macro.sectors
          .map((sector) => {
            const midHit =
              sector.name.toLowerCase().includes(q) || macro.name.toLowerCase().includes(q);
            const industries = sector.industries
              .map((ind) => {
                const basics = ind.basics.filter(
                  (b) =>
                    midHit ||
                    ind.name.toLowerCase().includes(q) ||
                    b.toLowerCase().includes(q)
                );
                if (midHit || ind.name.toLowerCase().includes(q) || basics.length) {
                  return {
                    ...ind,
                    basics: midHit || ind.name.toLowerCase().includes(q) ? ind.basics : basics,
                  };
                }
                return null;
              })
              .filter(Boolean) as typeof sector.industries;
            if (!industries.length && !midHit) return null;
            return {
              ...sector,
              industries: industries.length ? industries : sector.industries,
              basic_count: (industries.length ? industries : sector.industries).reduce(
                (n, i) => n + i.basics.length,
                0
              ),
            };
          })
          .filter(Boolean) as typeof macro.sectors,
      }))
      .filter((m) => m.sectors.length);
  }, [data, query]);

  const listTree = query ? filteredTree : (data?.tree ?? []);

  return (
    <AppShell>
      <ExploreTabs />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-secondary">
          NSE taxonomy — maze or list, then industries below
          {data && (
            <span className="ml-2">
              · {data.sectors} sectors · {data.basics} basics
            </span>
          )}
        </p>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter sector / industry…"
          className="w-full max-w-xs rounded-lg border border-border bg-surface px-3 py-2 text-sm text-primary sm:w-72"
        />
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-down/30 bg-down/5 px-4 py-2 text-sm text-down">
          {error}
        </div>
      )}

      {!data && !error && <DeskLoaderBlock label="Loading atlas" className="min-h-[22rem]" />}

      {data && (
        <div className="space-y-4">
          <TaxonomyMaze tree={data.tree} selected={selected} onSelect={setSelected} />

          <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
            <aside className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="border-b border-border bg-hover px-4 py-2.5">
                <h2 className="text-sm font-semibold text-primary">Sectors</h2>
              </div>
              <div className="max-h-[70vh] overflow-y-auto p-2">
                {listTree.map((macro) => (
                  <div key={macro.code} className="mb-3">
                    <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-secondary">
                      {macro.name}
                    </p>
                    <ul>
                      {macro.sectors.map((s) => {
                        const active = selected === s.name;
                        return (
                          <li key={s.code}>
                            <button
                              type="button"
                              onClick={() => setSelected(active ? null : s.name)}
                              className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[15px] leading-snug ${
                                active ? "is-selected-slab font-semibold" : "text-primary hover:bg-hover"
                              }`}
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ background: colors.get(s.name) ?? "#94a3b8" }}
                              />
                              <span className="flex-1">{s.name}</span>
                              <span className="font-data text-xs text-secondary">{s.basic_count}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </aside>

            <section className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-hover px-4 py-2.5">
                <div>
                  <h2 className="text-base font-semibold text-primary">
                    {selectedSector ? selectedSector.sector.name : "Industries"}
                  </h2>
                  {selectedSector ? (
                    <p className="text-sm text-secondary">{selectedSector.macro}</p>
                  ) : (
                    <p className="text-sm text-secondary">Select a sector from the maze or the list</p>
                  )}
                </div>
                {selectedSector && (
                  <Link
                    href="/explore"
                    className="is-selected-slab rounded-lg px-3 py-1.5 text-sm font-semibold"
                  >
                    Open in Drill →
                  </Link>
                )}
              </div>

              <div className="max-h-[70vh] overflow-y-auto p-4">
                {!selectedSector && (
                  <div className="flex h-48 items-center justify-center text-sm text-secondary">
                    Pick a sector to see mid-industries and basic industries.
                  </div>
                )}

                {selectedSector && (
                  <div className="space-y-8">
                    {selectedSector.sector.industries.map((ind) => (
                      <div key={ind.code}>
                        <h3 className="mb-3 border-b border-border pb-2 text-lg font-semibold text-primary">
                          {ind.name}
                          <span className="ml-2 text-sm font-normal text-secondary">
                            {ind.basics.length} basic
                          </span>
                        </h3>
                        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                          {ind.basics.map((b) => (
                            <li
                              key={b}
                              className="rounded-md border border-border bg-page px-3 py-2.5 text-[15px] leading-snug text-primary"
                            >
                              {b}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
