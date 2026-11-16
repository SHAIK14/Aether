"use client";

import type { Concall } from "@/lib/api";
import { fmtDateShort } from "@/lib/format";

/** Management's own words from the latest concall transcript, grouped by topic. */
export function ConcallCard({ data }: { data: Concall | null | undefined }) {
  if (!data || data.highlights.length === 0) return null;
  const groups: { label: string; lines: string[] }[] = [];
  for (const h of data.highlights) {
    const g = groups.find((x) => x.label === h.label);
    if (g) g.lines.push(h.text);
    else groups.push({ label: h.label, lines: [h.text] });
  }
  return (
    <section className="ui-surface p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold text-secondary">What management said · concall {fmtDateShort(data.date)}</h2>
        {data.url && (
          <a href={data.url} target="_blank" rel="noreferrer" className="text-xs text-muted hover:text-primary hover:underline">
            Full transcript
          </a>
        )}
      </div>
      {data.order_book_cr != null && (
        <p className="mt-1 text-[12px] text-primary">
          <span className="font-semibold">
            Order book ₹{data.order_book_cr.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr
          </span>
          {data.order_book_years != null && (
            <span className="text-secondary"> · about {data.order_book_years} years of current sales already in hand</span>
          )}
        </p>
      )}
      <dl className="mt-2 space-y-2">
        {groups.map((g) => (
          <div key={g.label} className="grid gap-x-3 gap-y-1 text-[12px] sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt className="font-medium text-primary">{g.label}</dt>
            <dd className="min-w-0 space-y-1 text-secondary">
              {g.lines.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted">
        Quoted from the transcript by keyword, not summarised. Read the full call before relying on a line.
      </p>
    </section>
  );
}
