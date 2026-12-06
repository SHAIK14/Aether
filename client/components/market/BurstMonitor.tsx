"use client";

import Link from "next/link";
import { StoryLine } from "@/components/market/Shortlist";
import { StockLink } from "@/components/stock/StockLink";
import { ListActions, type ListItem } from "@/components/ui/ListActions";
import { SectionState, type LoadState } from "@/components/ui/SectionState";
import { CATALYST_LABEL, type BurstMonitor as BurstMonitorData, type BurstMover } from "@/lib/api";
import { fmtDateShort } from "@/lib/format";

// Neutral on purpose: the track record shows a crowded tape was followed by
// below-average returns and a washed-out one by above-average returns.
const REGIME_TONE = { favourable: "text-primary", mixed: "text-primary", hostile: "text-primary" } as const;

const REGIME_NOTE = {
  favourable: "Since 2020, returns after readings like this were below average.",
  mixed: "No clear read from burst counts.",
  hostile: "Since 2020, returns after readings like this were above average.",
} as const;

/** Up vs down 4% burst counts per session, as mirrored bars around a baseline. */
function BurstBars({ days }: { days: BurstMonitorData["days"] }) {
  const peak = Math.max(1, ...days.map((d) => Math.max(d.up, d.down)));
  return (
    <div className="flex h-16 items-stretch gap-px" role="img" aria-label="Daily count of stocks up and down 4% or more">
      {days.map((d) => (
        <div
          key={d.date}
          className="flex min-w-0 flex-1 flex-col"
          title={`${fmtDateShort(d.date)} · ${d.up} up · ${d.down} down`}
        >
          <div className="flex flex-1 items-end">
            <div className="w-full rounded-t-sm bg-up" style={{ height: `${(d.up / peak) * 100}%` }} />
          </div>
          <div className="flex flex-1 items-start">
            <div className="w-full rounded-b-sm bg-down" style={{ height: `${(d.down / peak) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** One line saying why a stock moved, for copying. */
function why(m: BurstMover): string {
  const pct = m.pct != null ? `+${m.pct.toFixed(1)}%` : "";
  const r = m.story
    ? `${m.story.label}: ${m.story.line}`
    : m.tag
      ? `${CATALYST_LABEL[m.tag] ?? m.tag}: ${m.note ?? m.title ?? ""}`
      : m.news_title
        ? `News: ${m.news_title}`
        : m.sector_news_title
          ? `Sector news: ${m.sector_news_title}`
          : m.group_move
            ? `Group move: ${m.group_move}`
            : m.prior_tag
              ? `Earlier (${m.prior_days}d ago): ${m.prior_title ?? ""}`
              : `No filing or headline found · ${m.industry ?? ""}`;
  return [pct, r].filter(Boolean).join(" · ");
}

export function BurstMonitor({ data, state = "ok", onRetry }: { data: BurstMonitorData | null; state?: LoadState; onRetry?: () => void }) {
  if (state !== "ok") return <SectionState title="4% movers" state={state} onRetry={onRetry} height="h-44" />;
  if (!data || data.days.length === 0) return null;
  const today = data.days[data.days.length - 1];
  const regime = data.regime;

  return (
    <section className="ui-surface shrink-0 px-3 py-3" title={data.formula}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div className="min-w-0">
          <h2 className="text-[12px] font-medium text-muted">4% movers · market read</h2>
          <div className={`mt-0.5 text-lg font-semibold ${regime ? REGIME_TONE[regime.state] : ""}`}>
            {regime?.label ?? "Building history"}
          </div>
          {regime && (
            <p className="text-xs text-muted">
              {REGIME_NOTE[regime.state]}{" "}
              <Link href="/studies" className="hover:text-primary hover:underline">
                Track record
              </Link>
            </p>
          )}
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-data text-[12px] tabular-nums text-secondary">
            <span>
              Today <span className="text-up">{today.up}</span> / <span className="text-down">{today.down}</span>
            </span>
            <span>
              5d <span className="text-up">{data.up_5d}</span> / <span className="text-down">{data.down_5d}</span>
              {regime && <span className="text-muted"> · {regime.ratio_5d.toFixed(1)}×</span>}
            </span>
            <span>
              10d <span className="text-up">{data.up_10d}</span> / <span className="text-down">{data.down_10d}</span>
              {regime && <span className="text-muted"> · {regime.ratio_10d.toFixed(1)}×</span>}
            </span>
          </div>
          <div className="mt-2">
            <BurstBars days={data.days} />
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[12px] font-medium text-muted">Where the moves are clustering · 10 sessions</h2>
            <Link href="/industries" className="shrink-0 text-xs text-muted hover:text-primary">
              Industry Pulse
            </Link>
          </div>
          {data.industries.length === 0 ? (
            <p className="mt-2 text-[12px] text-muted">No industry has two or more movers yet.</p>
          ) : (
            <ul className="mt-1.5 grid gap-x-6 gap-y-1 text-[12px] sm:grid-cols-2">
              {data.industries.slice(0, 10).map((r) => (
                <li key={r.industry} className="flex min-w-0 items-baseline gap-2">
                  <span className="w-12 shrink-0 font-data font-semibold tabular-nums">
                    {r.movers_10d}/{r.members}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5">
                      <Link
                        href={`/industries?industry=${encodeURIComponent(r.industry)}`}
                        className="min-w-0 truncate font-medium hover:underline"
                      >
                        {r.industry}
                      </Link>
                      {r.accelerating && (
                        <span className="shrink-0 text-xs text-up" title="More distinct movers in the latest 5 sessions than in the 5 before">
                          ▲ building
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2 truncate font-data text-xs text-muted">
                      {r.symbols.slice(0, 4).map((s) => (
                        <StockLink key={s} symbol={s} className="hover:text-primary hover:underline" />
                      ))}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {data.movers && data.movers.length > 0 && (
        <div className="mt-3 border-t border-border pt-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-medium text-muted">Today&apos;s 4% movers and why</h2>
            <ListActions name="Today's 4% movers" items={data.movers.map((m): ListItem => ({ symbol: m.symbol, line: why(m) }))} />
          </div>
          <ul className="mt-1.5 grid gap-x-6 gap-y-1 text-[12px] lg:grid-cols-2">
            {data.movers.map((m) => (
              <li key={m.symbol} className="flex min-w-0 items-baseline gap-2">
                <StockLink symbol={m.symbol} className="w-24 shrink-0 truncate font-data font-semibold hover:underline" />
                <span className="w-12 shrink-0 font-data tabular-nums text-up">
                  {m.pct != null ? `+${m.pct.toFixed(1)}%` : ""}
                </span>
                <a href={`/chart?symbol=${encodeURIComponent(m.symbol)}`} target="_blank" rel="noreferrer" className="shrink-0 text-xs text-muted hover:text-primary" title="Open in chart">
                  ↗
                </a>
                {m.story ? (
                  <div className="min-w-0 flex-1 [&>div]:mt-0">
                    <StoryLine s={m.story} />
                  </div>
                ) : m.tag ? (
                  <>
                    <span className="shrink-0 font-medium text-primary">{CATALYST_LABEL[m.tag] ?? m.tag}</span>
                    {m.note && <span className="shrink-0 text-secondary">{m.note}</span>}
                    {m.url ? (
                      <a href={m.url} target="_blank" rel="noreferrer" className="min-w-0 truncate text-muted hover:text-primary hover:underline">
                        {m.title}
                      </a>
                    ) : (
                      <span className="min-w-0 truncate text-muted">{m.title}</span>
                    )}
                  </>
                ) : m.news_title && m.news_link ? (
                  <>
                    <span className="shrink-0 font-medium text-primary">News</span>
                    <a href={m.news_link} target="_blank" rel="noreferrer" className="min-w-0 truncate text-muted hover:text-primary hover:underline">
                      {m.news_title}
                      {m.news_source ? ` · ${m.news_source}` : ""}
                    </a>
                  </>
                ) : m.sector_news_title && m.sector_news_link ? (
                  <>
                    <span className="shrink-0 font-medium text-primary">Sector news</span>
                    <a href={m.sector_news_link} target="_blank" rel="noreferrer" className="min-w-0 truncate text-muted hover:text-primary hover:underline">
                      {m.sector_news_title}
                      {m.sector_news_source ? ` · ${m.sector_news_source}` : ""}
                    </a>
                  </>
                ) : m.group_move ? (
                  <>
                    <span className="shrink-0 font-medium text-primary">Group move</span>
                    <span className="min-w-0 truncate text-muted">{m.group_move}</span>
                  </>
                ) : m.prior_tag ? (
                  <>
                    <span className="shrink-0 font-medium text-secondary">
                      Earlier: {CATALYST_LABEL[m.prior_tag] ?? m.prior_tag} · {m.prior_days}d ago
                    </span>
                    {m.prior_url ? (
                      <a href={m.prior_url} target="_blank" rel="noreferrer" className="min-w-0 truncate text-muted hover:text-primary hover:underline">
                        {m.prior_title}
                      </a>
                    ) : (
                      <span className="min-w-0 truncate text-muted">{m.prior_title}</span>
                    )}
                  </>
                ) : (
                  <span className="min-w-0 truncate text-muted">No filing or headline found · {m.industry}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
