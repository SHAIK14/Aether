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
    <AppShell>
      <div className="mx-auto flex max-w-4xl flex-col gap-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="t-title text-primary">Glossary</h1>
            <p className="t-caption mt-1">
              {DATA.length} data points: what each one means and how it is computed.
            </p>
          </div>
          <label className="relative">
            <span className="sr-only">Search the glossary</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search terms"
              className="h-9 w-64 rounded-lg bg-surface px-3 text-[14px] text-primary shadow-[var(--shadow-border)] outline-none placeholder:text-muted"
            />
          </label>
        </header>
        {rows.length === 0 && <p className="t-body text-secondary">No term matches “{q}”.</p>}
        {DATA_GROUPS.map((g) => {
          const list = rows.filter((d) => d.group === g);
          if (!list.length) return null;
          return (
            <section key={g} className="flex flex-col gap-3">
              <h2 className="t-eyebrow">{g}</h2>
              <dl className="kit-card divide-y divide-[var(--border)] px-5">
                {list.map((d) => (
                  <div key={d.key} id={d.key} className="grid gap-1 py-3 md:grid-cols-[220px_1fr] md:gap-6">
                    <dt className="t-label text-primary">{d.label}</dt>
                    <dd className="t-body max-w-[65ch] text-secondary">{d.def}</dd>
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
