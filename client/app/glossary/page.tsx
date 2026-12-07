"use client";

/** Every number Aether shows, with what it means (lib/dataDictionary.ts). */

import { useEffect, useMemo, useState } from "react";
import { deskParam } from "@/lib/deskQuery";
import { AppShell } from "@/components/shell/AppShell";
import { DATA, DATA_GROUPS } from "@/lib/dataDictionary";

export default function GlossaryPage() {
  const [q, setQ] = useState("");
  useEffect(() => {
    const read = () => setQ(deskParam("q") ?? "");
    read();
    // router.push updates the URL a tick later.
    const later = () => window.setTimeout(read, 50);
    window.addEventListener("aether:query", later);
    return () => window.removeEventListener("aether:query", later);
  }, []);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t
      ? DATA.filter(
          (d) =>
            d.label.toLowerCase().includes(t) ||
            d.def.toLowerCase().includes(t) ||
            d.key.includes(t),
        )
      : DATA;
  }, [q]);
  return (
    <AppShell dense>
      <div className="mx-auto grid max-w-4xl gap-3 py-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-base font-semibold text-primary">Glossary</h1>
          <span className="text-xs text-muted">
            {DATA.length} data points: what each one means and how it is
            computed
          </span>
          <span className="flex-1" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search"
            className="h-8 w-56 rounded-md border border-border bg-transparent px-2 text-[13px]"
          />
        </div>
        {DATA_GROUPS.map((g) => {
          const list = rows.filter((d) => d.group === g);
          if (!list.length) return null;
          return (
            <section key={g} className="ui-surface px-3 py-2.5">
              <h2 className="mb-1 text-[12px] font-semibold text-primary">
                {g}
              </h2>
              <dl className="grid gap-x-6 gap-y-2 text-[13px] md:grid-cols-[200px_1fr]">
                {list.map((d) => (
                  <div key={d.key} className="contents" id={d.key}>
                    <dt className="font-medium text-primary">{d.label}</dt>
                    <dd className="text-secondary">{d.def}</dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>
    </AppShell>
  );
}
