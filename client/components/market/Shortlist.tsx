"use client";

import Link from "next/link";
import { StockLink } from "@/components/stock/StockLink";
import { ListActions, type ListItem } from "@/components/ui/ListActions";
import { SectionState, type LoadState } from "@/components/ui/SectionState";
import { CATALYST_LABEL, type NewsStory, type Shortlist as ShortlistData, type ShortlistRow } from "@/lib/api";
import { fmtDateShort } from "@/lib/format";

const FUEL_WORD: Record<string, string> = {
  coiled: "Coiled",
  resting: "Resting",
  base: "Basing",
  fresh: "Just started",
  running: "Running",
  extended: "Extended",
};
const SOON_DAYS = 7;

function daysUntil(d: string): number {
  const t = new Date(`${d}T00:00:00`).getTime();
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((t - now.getTime()) / 86_400_000);
}

/** The news engine's story, with what this kind of event usually did. */
export function StoryLine({ s }: { s: NewsStory }) {
  const tone = s.direction > 0 ? "text-up" : s.direction < 0 ? "text-down" : "text-primary";
  return (
    <div className="mt-0.5 flex min-w-0 items-baseline gap-1.5 text-xs" title={s.base_rate ?? undefined}>
      <span className={`shrink-0 font-medium ${tone}`}>
        {s.label} · {fmtDateShort(s.published_at.slice(0, 10))}
      </span>
      <Link href={`/news?story=${encodeURIComponent(s.story_id)}`} className="min-w-0 truncate text-secondary hover:text-primary hover:underline">
        {s.line}
      </Link>
      {!s.confirmed && <span className="shrink-0 text-warning">unconfirmed</span>}
      {s.usual_20d != null && s.usual_n ? (
        <span className={`shrink-0 font-data ${s.usual_20d > 0 ? "text-up" : s.usual_20d < 0 ? "text-down" : "text-muted"}`}>
          usually {s.usual_20d > 0 ? "+" : ""}
          {s.usual_20d.toFixed(1)}% in 20d
        </span>
      ) : null}
    </div>
  );
}

export function reasonOf(r: ShortlistRow): string {
  const bits = [FUEL_WORD[r.fuel_state ?? ""] ?? r.fuel_state ?? "", r.industry ?? ""].filter(Boolean);
  bits.push(r.why.length ? r.why.join(", ") : "Leader near its high");
  if (r.story) bits.push(`${r.story.label}: ${r.story.line}`);
  else if (r.catalyst_tag) bits.push(`${CATALYST_LABEL[r.catalyst_tag] ?? r.catalyst_tag}: ${r.catalyst_note ?? r.catalyst_title ?? ""}`.trim());
  if (r.next_results) bits.push(`results ${r.next_results}`);
  if (r.bad_news) bits.push(`BAD NEWS: ${r.bad_news.label}: ${r.bad_news.line}`);
  return bits.join(" · ");
}

function Row({ r }: { r: ShortlistRow }) {
  const soon = r.next_results ? daysUntil(r.next_results) : null;
  return (
    <li className="min-w-0 border-t border-border py-1.5 first:border-t-0">
      <div className="flex min-w-0 items-baseline gap-2 text-[12px]">
        <StockLink symbol={r.symbol} className="w-24 shrink-0 truncate font-data font-semibold hover:underline" />
        <span className="shrink-0 text-secondary">{FUEL_WORD[r.fuel_state ?? ""] ?? r.fuel_state}</span>
        <span className="min-w-0 truncate text-muted">{r.industry}</span>
        <span className="ml-auto flex shrink-0 items-baseline gap-2">
          {r.next_results && (
            <span
              className={`text-xs ${soon != null && soon >= 0 && soon <= SOON_DAYS ? "font-semibold text-warning" : "text-primary"}`}
              title={soon != null && soon <= SOON_DAYS ? "Results within a week: the price can jump either way" : undefined}
            >
              Results {fmtDateShort(r.next_results)}
              {soon != null && soon >= 0 && soon <= SOON_DAYS ? ` · in ${soon}d` : ""}
            </span>
          )}
          <a href={`/chart?symbol=${encodeURIComponent(r.symbol)}`} target="_blank" rel="noreferrer" className="text-xs text-muted hover:text-primary" title="Open in chart">
            ↗
          </a>
        </span>
      </div>
      <div className="mt-0.5 truncate text-xs text-muted">{r.why.length > 0 ? r.why.join(" · ") : "Leader near its high"}</div>
      {r.bad_news && (
        <div className="mt-0.5 truncate text-xs font-medium text-down" title="Since 2021, leaders with bad news in the last 10 days lagged the market over 60 days (−0.6 pts vs +1.3 pts for the setup). Moved to the end of the list.">
          ⚠ Bad news: {r.bad_news.label} · {r.bad_news.line}
        </div>
      )}
      {r.story ? (
        <StoryLine s={r.story} />
      ) : (
        r.catalyst_tag && (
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
        )
      )}
    </li>
  );
}

const items = (rows: ShortlistRow[]): ListItem[] => rows.map((r) => ({ symbol: r.symbol, line: reasonOf(r) }));

function Column({ title, note, rows }: { title: string; note: string; rows: ShortlistRow[] }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-semibold text-primary">
          {title} <span className="font-normal text-muted">· {rows.length}</span>
        </h3>
        <ListActions name={`Shortlist · ${title}`} items={items(rows)} />
      </div>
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
export function Shortlist({ data, state = "ok", onRetry }: { data: ShortlistData | null; state?: LoadState; onRetry?: () => void }) {
  if (state !== "ok") return <SectionState title="Today's shortlist" state={state} onRetry={onRetry} height="h-48" />;
  if (!data || data.matched === 0) return null;
  const all = [...data.ready, ...data.moving, ...data.late];
  return (
    <section className="ui-surface shrink-0 px-3 py-3" title={data.how}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[12px] font-medium text-muted">
          Today&apos;s shortlist · best of {data.matched} leaders near their highs
        </h2>
        <span className="flex items-center gap-3 text-xs text-muted">
          <ListActions name="Today's shortlist" items={items(all)} />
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
        Ranked by what held in the track record: hot group, RS 90+, daily range 4%+. Sorted by state; it does not predict the day. Results within {SOON_DAYS} days are marked. Not advice.
      </p>
    </section>
  );
}
