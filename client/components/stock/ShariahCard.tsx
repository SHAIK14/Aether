"use client";

import Link from "next/link";
import type { ShariahRule, ShariahScreen } from "@/lib/api";
import { fmtDateShort } from "@/lib/format";
import { STANDARD_LABEL, useShariah, type ShariahStandard } from "@/lib/shariah";

const STATUS = {
  compliant: { label: "Compliant", tone: "text-up" },
  non_compliant: { label: "Non-compliant", tone: "text-down" },
  doubtful: { label: "Doubtful", tone: "text-muted" },
} as const;

function RuleRow({ r }: { r: ShariahRule }) {
  const mark = r.passed == null ? "?" : r.passed ? "✓" : "✕";
  const tone = r.passed == null ? "text-muted" : r.passed ? "text-up" : "text-down";
  return (
    <li className="flex items-baseline gap-2 text-[12px]">
      <span className={`w-3 shrink-0 font-semibold ${tone}`} aria-hidden>
        {mark}
      </span>
      <span className="min-w-0 flex-1 text-secondary">{r.label}</span>
      <span className={`shrink-0 font-data tabular-nums ${tone}`}>
        {r.value == null ? "no data" : `${r.value.toFixed(1)}%`}
      </span>
      <span className="w-14 shrink-0 text-right font-data text-xs tabular-nums text-muted">
        {r.inclusive ? "≤" : "<"} {r.limit}%
      </span>
    </li>
  );
}

function Standard({ id, data, primary }: { id: ShariahStandard; data: ShariahScreen; primary: boolean }) {
  const status = STATUS[id === "tasis" ? data.tasis_status : data.aaoifi_status];
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold text-secondary">
          {STANDARD_LABEL[id]}
          {primary && <span className="ml-1.5 font-normal text-muted">· your standard</span>}
        </h3>
        <span className={`text-[13px] font-semibold ${status.tone}`}>{status.label}</span>
      </div>
      <ul className="mt-1.5 space-y-1">
        {data.rules.filter((r) => r.standard === id).map((r) => (
          <RuleRow key={r.key} r={r} />
        ))}
      </ul>
    </div>
  );
}

export function ShariahCard({ data }: { data: ShariahScreen | null | undefined }) {
  const { settings } = useShariah();
  if (!data) return null;
  const business = STATUS[data.business_status];
  const order: ShariahStandard[] = settings.standard === "aaoifi" ? ["aaoifi", "tasis"] : ["tasis", "aaoifi"];
  return (
    <section className="ui-surface p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold text-secondary">Shariah screen</h2>
        <Link href="/settings" className="text-xs text-muted hover:text-primary">
          Filter settings
        </Link>
      </div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-2 text-[12px]">
        <span className="text-secondary">Business activity</span>
        <span className={`font-semibold ${business.tone}`}>{business.label}</span>
        {data.business_reason && <span className="text-muted">{data.business_reason}</span>}
      </div>
      <div className="mt-3 grid gap-x-8 gap-y-4 lg:grid-cols-2">
        {order.map((id, i) => (
          <Standard key={id} id={id} data={data} primary={i === 0} />
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">
        {data.period_end
          ? `Annual statement to ${fmtDateShort(data.period_end)}, current market cap.`
          : "No annual balance sheet on file."}{" "}
        A missing input reads as doubtful, never compliant. This is a screening aid, not a religious ruling.
      </p>
    </section>
  );
}
