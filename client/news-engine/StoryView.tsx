"use client";

/** One story: every source that reported it with its times (published → seen), the
 * facts, how the priority was built, the price reaction and the base rate behind it. */

import { useEffect, useState } from "react";
import type { NewsFeed, StoryDetail } from "./types";
import { Chip, Empty, SOURCE, Section, ago, pct, tone, v, when } from "./ui";

const H = [0, 1, 5, 20, 60] as const;

export function StoryView({ feed, storyId, onSymbol }: { feed: NewsFeed; storyId: string; onSymbol?: (s: string) => void }) {
  const [d, setD] = useState<StoryDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    setD(null);
    feed
      .story(storyId)
      .then((x) => on && setD(x))
      .catch((e) => on && setErr(String(e?.message ?? e)));
    return () => {
      on = false;
    };
  }, [feed, storyId]);
  if (err) return <Empty>{err}</Empty>;
  if (!d) return <Empty>Loading…</Empty>;
  const lead = d.events.find((e) => e.novelty) ?? d.events[0];
  const r = lead?.reaction;
  const br = d.events.find((e) => e.base_rate)?.base_rate;
  return (
    <div style={{ display: "grid", gap: 14, padding: 12, fontSize: 12, color: v.text }}>
      <div style={{ display: "grid", gap: 6 }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {lead?.symbol && (
            <b style={{ fontSize: 14, color: v.strong, cursor: onSymbol ? "pointer" : undefined }} onClick={() => lead.symbol && onSymbol?.(lead.symbol)}>
              {lead.symbol}
            </b>
          )}
          <Chip color={tone(d.story.direction)}>{d.story.type_label}</Chip>
          <Chip color={d.story.confirmed ? v.up : v.warn}>{d.story.confirmed ? "confirmed by filing" : "news only"}</Chip>
          <Chip>priority {d.story.priority}</Chip>
        </div>
        <div style={{ fontSize: 13, lineHeight: 1.4, color: v.strong }}>{d.story.title}</div>
        {lead?.title && lead.title !== d.story.title && <div style={{ color: v.muted }}>{lead.title}</div>}
      </div>

      {lead && Object.keys(lead.facts).length > 0 && (
        <Section title="Facts (from the text; nothing guessed)">
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {Object.entries(lead.facts).map(([k, val]) => (
              <Chip key={k}>
                {k.replace(/_/g, " ")}: {typeof val === "object" ? JSON.stringify(val) : String(val)}
              </Chip>
            ))}
          </div>
        </Section>
      )}

      {lead && (
        <Section title="Why this priority">
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {Object.entries(lead.score).map(([k, n]) => (
              <Chip key={k} color={n < 0 ? v.down : undefined}>
                {k} {n > 0 ? "+" : ""}
                {n}
              </Chip>
            ))}
            <span style={{ color: v.muted }}>rule: {lead.rule}</span>
          </div>
        </Section>
      )}

      <Section title={`Sources (${d.items.length})`}>
        <div style={{ display: "grid", gap: 4 }}>
          {d.items.map((i) => (
            <div key={i.id} style={{ display: "grid", gridTemplateColumns: "90px 1fr auto", gap: 8, alignItems: "baseline" }}>
              <span style={{ color: v.muted }}>{SOURCE[i.source] ?? i.source}</span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                {i.url ? (
                  <a href={i.url} target="_blank" rel="noreferrer" style={{ color: v.accent }}>
                    {i.title}
                  </a>
                ) : (
                  i.title
                )}
              </span>
              <span style={{ color: v.muted, whiteSpace: "nowrap" }} title={`published ${i.published_at}, seen ${i.seen_at}`}>
                {when(i.published_at)} · seen +{ago((new Date(i.seen_at).getTime() - new Date(i.published_at).getTime()) / 1000)}
              </span>
            </div>
          ))}
        </div>
      </Section>

      {r && (
        <Section title="What the price did (vs market)">
          <div style={{ display: "grid", gridTemplateColumns: "70px repeat(5, 1fr)", gap: 4, fontVariantNumeric: "tabular-nums" }}>
            <span />
            {H.map((h) => (
              <span key={h} style={{ color: v.muted, textAlign: "right" }}>
                {h === 0 ? "day 0" : `${h}d`}
              </span>
            ))}
            <span style={{ color: v.muted }}>Stock</span>
            {H.map((h) => (
              <span key={h} style={{ textAlign: "right" }}>
                {pct(r[`r${h}` as "r0"])}
              </span>
            ))}
            <span style={{ color: v.muted }}>vs market</span>
            {H.map((h) => (
              <b key={h} style={{ textAlign: "right", color: tone(r[`ar${h}` as "ar0"]) }}>
                {pct(r[`ar${h}` as "ar0"])}
              </b>
            ))}
          </div>
          {r.vol_ratio != null && <div style={{ color: v.muted }}>Volume on the day: {r.vol_ratio}× the 50-day average</div>}
        </Section>
      )}

      {br && (
        <Section title="What this kind of event usually does">
          <div>{br.text}</div>
          <div style={{ display: "grid", gridTemplateColumns: "70px repeat(5, 1fr)", gap: 4, fontVariantNumeric: "tabular-nums" }}>
            <span />
            {H.map((h) => (
              <span key={h} style={{ color: v.muted, textAlign: "right" }}>
                {h === 0 ? "day 0" : `${h}d`}
              </span>
            ))}
            <span style={{ color: v.muted }}>average</span>
            {H.map((h) => (
              <b key={h} style={{ textAlign: "right", color: tone(br.stats[`h${h}`]?.mean) }}>
                {pct(br.stats[`h${h}`]?.mean)}
              </b>
            ))}
            <span style={{ color: v.muted }}>positive</span>
            {H.map((h) => (
              <span key={h} style={{ textAlign: "right" }}>
                {br.stats[`h${h}`]?.pos != null ? `${br.stats[`h${h}`]?.pos?.toFixed(0)}%` : "—"}
              </span>
            ))}
          </div>
          <div style={{ color: v.muted, fontSize: 11 }}>Past events since 2020, against an equal-weight market. Stocks that later delisted are missing, so real averages would be a little worse.</div>
        </Section>
      )}

      {d.links.length > 0 && (
        <Section title="Linked events">
          {d.links.map((l) => (
            <div key={`${l.src}-${l.dst}-${l.kind}`} style={{ color: v.text }}>
              <span style={{ color: v.muted }}>{l.kind.replace(/_/g, " ")}:</span> {l.src_line} → {l.dst_line}
            </div>
          ))}
        </Section>
      )}
      <div style={{ color: v.muted, fontSize: 10.5 }}>Descriptive only, not advice.</div>
    </div>
  );
}

