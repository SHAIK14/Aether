"use client";

import type { FundamentalsRead } from "@/lib/api";
import { fmtDateShort } from "@/lib/format";

const MARK = {
  good: { glyph: "✓", tone: "text-up", word: "Yes" },
  ok: { glyph: "–", tone: "text-secondary", word: "Flat" },
  bad: { glyph: "✕", tone: "text-down", word: "No" },
  unknown: { glyph: "?", tone: "text-muted", word: "No data" },
} as const;

const VERDICT_TONE: Record<string, string> = {
  Strong: "text-up",
  Improving: "text-up",
  Mixed: "text-primary",
  Weak: "text-down",
};

/** The business in six questions, each answered with the number behind it. */
export function FundamentalsCard({ data }: { data: FundamentalsRead | null | undefined }) {
  if (!data) return null;
  return (
    <section className="ui-surface p-3">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold text-secondary">Business in plain words</h2>
          <div className={`mt-1 text-lg font-semibold ${VERDICT_TONE[data.verdict] ?? "text-muted"}`}>{data.verdict}</div>
          <ul className="mt-2 space-y-1.5">
            {data.checks.map((c) => {
              const m = MARK[c.status];
              return (
                <li key={c.key} className="flex items-baseline gap-2 text-[12px]">
                  <span className={`w-3 shrink-0 font-semibold ${m.tone}`} aria-hidden>
                    {m.glyph}
                  </span>
                  <span className="w-44 shrink-0 font-medium text-primary">{c.question}</span>
                  <span className={`w-14 shrink-0 font-medium ${m.tone}`}>{m.word}</span>
                  <span className="min-w-0 text-secondary">{c.detail}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-muted">
            {data.quarter_end ? `Quarter to ${fmtDateShort(data.quarter_end)}` : "No quarter on file"}
            {data.year_end ? ` · year to ${fmtDateShort(data.year_end)}` : ""}. Figures are from company filings and Yahoo; not advice.
          </p>
        </div>
        <div className="min-w-0">
          <h2 className="text-xs font-semibold text-secondary">Reason to move now</h2>
          {data.urgency.length === 0 ? (
            <p className="mt-2 text-[12px] text-muted">
              Nothing dated: no results due within 45 days and no order, expansion, deal or rating filing in the last 30.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-[12px] text-secondary">
              {data.urgency.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
