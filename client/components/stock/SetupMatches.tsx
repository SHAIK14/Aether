"use client";

import Link from "next/link";
import type { SetupMatch } from "@/lib/api";

const TONE = { good: "text-up", bad: "text-down", neutral: "text-secondary" } as const;

/** Which tested setups this stock matches today, each with what followed historically. */
export function SetupMatches({ data }: { data: SetupMatch[] | null | undefined }) {
  if (!data || data.length === 0) return null;
  return (
    <section className="ui-surface px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold text-secondary">Matches a tested setup</h2>
        <Link href="/studies" className="text-xs text-muted hover:text-primary hover:underline">
          Track record
        </Link>
      </div>
      <ul className="mt-1 space-y-0.5 text-[12px]">
        {data.map((s) => (
          <li key={s.key} className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium text-primary">{s.label}</span>
            {s.edge60 != null && (
              <span className={`font-data tabular-nums ${TONE[s.tone]}`}>
                {s.edge60 > 0 ? "+" : ""}
                {s.edge60.toFixed(1)} pts vs the average stock over 60 sessions
              </span>
            )}
            <span className="text-muted">
              {s.win20 != null ? `higher after 20 sessions ${s.win20.toFixed(0)}% of the time` : ""}
              {s.cases != null ? ` · ${s.cases.toLocaleString("en-IN")} past cases` : ""}
              {s.verdict === "mixed" ? " · did not hold in both periods" : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted">What followed in the past since 2020, not a forecast or advice.</p>
    </section>
  );
}
