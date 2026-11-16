"use client";

import Link from "next/link";
import { StockLink } from "@/components/stock/StockLink";
import { CATALYST_LABEL, type Shortlist as ShortlistData, type ShortlistRow } from "@/lib/api";
import { fmtDateShort } from "@/lib/format";

const FUEL_WORD: Record<string, string> = {
  coiled: "Coiled",
  resting: "Resting",
  base: "Basing",
  fresh: "Just started",
  running: "Running",
  extended: "Extended",
};

function Row({ r }: { r: ShortlistRow }) {
  return (
    <li className="min-w-0 border-t border-border py-1.5 first:border-t-0">
      <div className="flex min-w-0 items-baseline gap-2 text-[12px]">
        <StockLink symbol={r.symbol} className="w-24 shrink-0 truncate font-data font-semibold hover:underline" />
        <span className="shrink-0 text-secondary">{FUEL_WORD[r.fuel_state ?? ""] ?? r.fuel_state}</span>
        <span className="min-w-0 truncate text-muted">{r.industry}</span>
        {r.next_results && (
          <span className="ml-auto shrink-0 text-xs text-primary">Results {fmtDateShort(r.next_results)}</span>
        )}
      </div>
      <div className="mt-0.5 truncate text-xs text-muted">{r.why.length > 0 ? r.why.join(" · ") : "Leader near its high"}</div>
      {r.catalyst_tag && (
        <div className="mt-0.5 flex min-w-0 items-baseline gap-1.5 text-xs">
          <span className="shrink-0 font-medium text-primary">
            {CATALYST_LABEL[r.catalyst_tag] ?? r.catalyst_tag}
            {r.catalyst_date ? ` · ${fmtDateShort(r.catalyst_date)}` : ""}
          </span>
          {r.catalyst_note ? (
            <span className="min-w-0 truncate text-secondary">{r.catalyst_note}</span>
          ) : r.catalyst_url ? (
            <a href={r.catalyst_url} target="_blank" rel="noreferrer" className="min-w-0 truncate text-muted hover:text-primary hover:underline">
              {r.catalyst_title}
            </a>
          ) : (
            <span className="min-w-0 truncate text-muted">{r.catalyst_title}</span>
          )}
        </div>
      )}
    </li>
  );
}

function Column({ title, note, rows }: { title: string; note: string; rows: ShortlistRow[] }) {
  return (
    <div className="min-w-0">
      <h3 className="text-[12px] font-semibold text-primary">
        {title} <span className="font-normal text-muted">· {rows.length}</span>
      </h3>
      <p className="text-xs text-muted">{note}</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-[12px] text-muted">None today.</p>
      ) : (
        <ul className="mt-1">
          {rows.map((r) => (
            <Row key={r.symbol} r={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** The tested leader-near-high setup, ranked and split by how far each stock has gone. */
export function Shortlist({ data }: { data: ShortlistData | null }) {
  if (!data || data.matched === 0) return null;
  return (
    <section className="ui-surface shrink-0 px-3 py-3" title={data.how}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[12px] font-medium text-muted">
          Today&apos;s shortlist · best of {data.matched} leaders near their highs
        </h2>
        <span className="flex gap-3 text-xs text-muted">
          <Link href="/scan?preset=preset:leaders-near-high" className="hover:text-primary hover:underline">
            All {data.matched}
          </Link>
          <Link href="/studies" className="hover:text-primary hover:underline">
            Track record
          </Link>
        </span>
      </div>
      <div className="mt-2 grid gap-x-6 gap-y-4 lg:grid-cols-3">
        <Column title="Ready" note="Coiled or resting. Has not gone yet." rows={data.ready} />
        <Column title="Moving now" note="Just started or running." rows={data.moving} />
        <Column title="Late" note="Far above its 50-day average. Not a fresh entry." rows={data.late} />
      </div>
      <p className="mt-2 text-xs text-muted">
        Ranked by what held in the track record: hot group, RS 90+, daily range 4%+. Sorted by state; it does not predict the day. Not advice.
      </p>
    </section>
  );
}
