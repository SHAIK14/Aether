"use client";

/** Smaller parts of the kit: calendar, promise tracker, earnings cockpit, base-rate
 * table, sector clusters and source health. Each takes plain data; no fetching. */

import type { BaseRate, CalendarItem, Cluster, Cockpit, Health, Promises } from "./types";
import { Chip, Empty, SOURCE, Section, ago, pct, tone, v, when } from "./ui";

const STATUS_TONE: Record<string, string> = { met: v.up, beat: v.up, raised: v.up, on_track: v.up, missed: v.down, cut: v.down, behind: v.down, open: v.muted, unverifiable: v.muted };

export function CalendarList({ items, onSymbol }: { items: CalendarItem[]; onSymbol?: (s: string) => void }) {
  if (!items.length) return <Empty>Nothing on the calendar.</Empty>;
  const days = new Map<string, CalendarItem[]>();
  for (const i of items) days.set(i.day, [...(days.get(i.day) ?? []), i]);
  return (
    <div style={{ display: "grid", gap: 10, fontSize: 12, color: v.text }}>
      {[...days.entries()].map(([day, list]) => (
        <div key={day} style={{ display: "grid", gap: 3 }}>
          <b style={{ color: v.strong, fontSize: 11.5 }}>{new Date(day).toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" })}</b>
          {list.map((i) => (
            <div key={i.id} style={{ display: "grid", gridTemplateColumns: "84px 1fr", gap: 6 }}>
              <span style={{ fontWeight: 600, cursor: i.symbol && onSymbol ? "pointer" : undefined }} onClick={() => i.symbol && onSymbol?.(i.symbol)}>
                {i.symbol ?? "Market"}
              </span>
              <span>
                {i.title}
                {i.past_reactions?.length ? (
                  <span style={{ color: v.muted }}>
                    {" "}
                    · last results day 1:{" "}
                    {i.past_reactions.map((p, k) => (
                      <span key={k} style={{ color: tone(p.r1) }}>
                        {pct(p.r1, 0)}
                        {k < i.past_reactions!.length - 1 ? ", " : ""}
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function PromiseTable({ data }: { data: Promises }) {
  const c = data.credibility;
  if (!data.promises.length) return <Empty>No guidance with a number and a year found in this company&apos;s concall transcripts yet.</Empty>;
  return (
    <div style={{ display: "grid", gap: 8, fontSize: 12, color: v.text }}>
      <div>
        Management credibility:{" "}
        <b style={{ color: c.pct == null ? v.muted : c.pct >= 60 ? v.up : c.pct <= 40 ? v.down : v.warn }}>{c.pct == null ? "not enough checked yet" : `${c.pct}% kept`}</b>
        <span style={{ color: v.muted }}>
          {" "}
          ({c.kept} of {c.checked} checked promises)
        </span>
      </div>
      {data.promises.map((p, i) => (
        <div key={i} style={{ display: "grid", gap: 2, paddingBottom: 6, borderBottom: `1px solid ${v.border}` }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <b>{p.metric.replace(/_/g, " ")}</b>
            <span>
              {p.range} for {p.period}
            </span>
            <Chip color={STATUS_TONE[p.status] ?? v.muted}>{p.status.replace("_", " ")}</Chip>
            {p.actual != null && <span style={{ color: v.muted }}>actual {p.unit === "%" ? `${p.actual}%` : `₹${p.actual} Cr`}</span>}
            <span style={{ flex: 1 }} />
            <span style={{ color: v.muted, fontSize: 11 }}>said {new Date(p.said_on).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" })}</span>
          </div>
          <div style={{ color: v.muted, fontStyle: "italic" }}>&ldquo;{p.sentence}&rdquo;</div>
          {p.note && <div style={{ color: v.muted, fontSize: 11 }}>{p.note}</div>}
        </div>
      ))}
    </div>
  );
}

const SIGN_LABEL: Record<string, string> = { quality: "Quality", surprise: "Surprise", guidance: "Guidance record", runup: "Run-up", reaction: "Day-1 reaction", drift: "20-day drift" };

export function EarningsCockpit({ data }: { data: Cockpit | null }) {
  if (!data) return <Empty>No results event for this stock yet.</Empty>;
  const g = data.quality.growth ?? {};
  const s = data.surprise.sales;
  const r = data.reaction;
  return (
    <div style={{ display: "grid", gap: 14, fontSize: 12, color: v.text }}>
      <div style={{ color: v.muted }}>
        Results filed {when(data.event.published_at)} ({data.timing.window.replace("_", " ")}
        {data.timing.unusual ? `, unusual: usually ${data.timing.usual?.replace("_", " ")}` : ""})
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 6 }}>
        {Object.entries(data.disagreement.signs).map(([k, n]) => (
          <div key={k} style={{ border: `1px solid ${v.border}`, borderRadius: 6, padding: "6px 8px", background: v.alt }}>
            <div style={{ color: v.muted, fontSize: 10.5 }}>{SIGN_LABEL[k] ?? k}</div>
            <b style={{ color: tone(n), fontSize: 13 }}>{n == null ? "—" : n > 0 ? "Positive" : n < 0 ? "Negative" : "Neutral"}</b>
          </div>
        ))}
      </div>
      {data.disagreement.flags.length > 0 && (
        <Section title="Where the readings disagree">
          {data.disagreement.flags.map((f) => (
            <div key={f} style={{ color: v.warn }}>
              • {f}
            </div>
          ))}
        </Section>
      )}
      <Section title={`1. Before: run-up ${pct(data.before.runup_20d_vs_market)} vs market in the 20 days before`}>
        <div style={{ color: v.muted }}>
          Last results, day 1 vs market:{" "}
          {data.before.past_reactions.length
            ? data.before.past_reactions.map((p, i) => (
                <span key={i} style={{ color: tone(p.ar1) }}>
                  {pct(p.ar1)}
                  {i < data.before.past_reactions.length - 1 ? ", " : ""}
                </span>
              ))
            : "no history"}
        </div>
      </Section>
      <Section title={`2. Quality: ${data.quality.grade}`}>
        <div style={{ color: v.muted }}>
          Sales {pct(g.sales_yoy as number | null)} YoY · profit {pct(g.pat_yoy as number | null)} · EBITDA margin {g.margin != null ? `${g.margin}%` : "—"}
          {g.margin_chg_bps != null ? ` (${(g.margin_chg_bps as number) > 0 ? "+" : ""}${g.margin_chg_bps} bps)` : ""}
        </div>
        {data.quality.flags.map((f) => (
          <div key={f.code} style={{ color: tone(f.tone) }}>
            {f.tone > 0 ? "+" : f.tone < 0 ? "−" : "·"} {f.text}
          </div>
        ))}
      </Section>
      <Section title={`3. Surprise: ${s ? pct(s.surprise_pct) : "not enough history"}`}>
        <div style={{ color: v.muted }}>{data.labels.surprise}</div>
        {s && (
          <div>
            Sales ₹{s.actual.toLocaleString("en-IN")} Cr vs ₹{s.expected.toLocaleString("en-IN")} Cr expected at its recent pace ({pct(s.pace_pct)} YoY)
            {data.surprise.pat ? ` · profit ${pct(data.surprise.pat.surprise_pct)} vs own trend` : ""}
          </div>
        )}
      </Section>
      <Section title={`4. Guidance: ${data.guidance.credibility.pct == null ? "credibility not known yet" : `${data.guidance.credibility.pct}% of promises kept`}`}>
        {data.guidance.open.length ? (
          data.guidance.open.map((p, i) => (
            <div key={i}>
              {p.metric.replace(/_/g, " ")} {p.range} for {p.period} <Chip color={STATUS_TONE[p.status]}>{p.status}</Chip>
            </div>
          ))
        ) : (
          <div style={{ color: v.muted }}>No open promises found.</div>
        )}
      </Section>
      <Section title="5. Reaction vs market">
        <div style={{ display: "flex", gap: 12, fontVariantNumeric: "tabular-nums" }}>
          {(["ar0", "ar1", "ar5", "ar20", "ar60"] as const).map((k) => (
            <span key={k}>
              <span style={{ color: v.muted }}>{k === "ar0" ? "day 0" : `${k.slice(2)}d`} </span>
              <b style={{ color: tone(r?.[k]) }}>{pct(r?.[k])}</b>
            </span>
          ))}
        </div>
      </Section>
      <div style={{ color: v.muted, fontSize: 10.5 }}>Each reading is shown on its own; there is no single score. Descriptive only, not advice.</div>
    </div>
  );
}

export function BaseRateTable({ rows, onPick }: { rows: BaseRate[]; onPick?: (r: BaseRate) => void }) {
  if (!rows.length) return <Empty>No base rates yet. They are rebuilt every night after the close.</Empty>;
  const H = ["h0", "h1", "h5", "h20", "h60"];
  return (
    <div style={{ fontSize: 12, color: v.text, overflowX: "auto" }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(160px, 1.6fr) 60px repeat(5, 64px) 64px", gap: 4, padding: "4px 8px", color: v.muted, fontSize: 11, minWidth: 640 }}>
        <span>Event</span>
        <span style={{ textAlign: "right" }}>Events</span>
        {H.map((h) => (
          <span key={h} style={{ textAlign: "right" }}>
            {h === "h0" ? "day 0" : `${h.slice(1)}d`}
          </span>
        ))}
        <span style={{ textAlign: "right" }}>20d &gt; 0</span>
      </div>
      {rows.map((r) => (
        <div
          key={`${r.type}${r.dir}${r.size}${r.cap}${r.window}`}
          onClick={() => onPick?.(r)}
          style={{ display: "grid", gridTemplateColumns: "minmax(160px, 1.6fr) 60px repeat(5, 64px) 64px", gap: 4, padding: "5px 8px", borderTop: `1px solid ${v.border}`, cursor: onPick ? "pointer" : undefined, opacity: r.thin ? 0.55 : 1, minWidth: 640, fontVariantNumeric: "tabular-nums" }}
          title={r.text}
        >
          <span>
            {r.label ?? r.type}
            {[r.dir !== "*" ? (r.dir === "+" ? "good" : r.dir === "-" ? "bad" : "neutral") : null, r.size !== "*" ? r.size : null, r.cap !== "*" ? `${r.cap} cap` : null, r.window !== "*" ? r.window.replace("_", " ") : null]
              .filter(Boolean)
              .map((x) => (
                <span key={x} style={{ color: v.muted }}>
                  {" "}
                  · {x}
                </span>
              ))}
          </span>
          <span style={{ textAlign: "right" }}>{r.n.toLocaleString("en-IN")}</span>
          {H.map((h) => (
            <b key={h} style={{ textAlign: "right", color: tone(r.stats[h]?.mean) }}>
              {pct(r.stats[h]?.mean)}
            </b>
          ))}
          <span style={{ textAlign: "right" }}>{r.stats.h20?.pos != null ? `${r.stats.h20.pos.toFixed(0)}%` : "—"}</span>
        </div>
      ))}
      <div style={{ color: v.muted, fontSize: 10.5, padding: 8 }}>
        Average return against an equal-weight market after each event, since 2020. Faded rows have fewer than 20 events. Stocks that later delisted are missing.
      </div>
    </div>
  );
}

export function ClusterList({ items, onSymbol }: { items: Cluster[]; onSymbol?: (s: string) => void }) {
  if (!items.length) return <Empty>No sector clusters right now (three or more companies in one sector with the same kind of event within five days).</Empty>;
  return (
    <div style={{ display: "grid", gap: 8, fontSize: 12, color: v.text }}>
      {items.map((c) => (
        <div key={`${c.sector}${c.type}${c.from}`} style={{ display: "grid", gap: 3 }}>
          <b>{c.label}</b>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {c.symbols.map((s) => (
              <Chip key={s} style={{ cursor: onSymbol ? "pointer" : undefined }}>
                <span onClick={() => onSymbol?.(s)}>{s}</span>
              </Chip>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function HealthView({ data }: { data: Health }) {
  const t = data.today;
  return (
    <div style={{ display: "grid", gap: 14, fontSize: 12, color: v.text }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 6 }}>
        {[
          ["Stories today", t.stories],
          ["Important (50+)", t.important],
          ["Repeats merged", t.repeats],
          ["Noise share", t.events ? `${Math.round((t.noise / t.events) * 100)}%` : "—"],
          ["Filing → seen (median)", ago(t.filing_latency_s)],
          ["Alerts today", t.alerts],
          ["Published → alerted", ago(t.alert_latency_s)],
          ["Stories stored", data.totals.stories?.toLocaleString("en-IN")],
        ].map(([k, n]) => (
          <div key={String(k)} style={{ border: `1px solid ${v.border}`, borderRadius: 6, padding: "6px 8px", background: v.alt }}>
            <div style={{ color: v.muted, fontSize: 10.5 }}>{k}</div>
            <b style={{ fontSize: 14 }}>{n ?? "—"}</b>
          </div>
        ))}
      </div>
      <Section title="Sources">
        <div style={{ display: "grid", gridTemplateColumns: "110px 70px 1fr 80px 80px", gap: 4, color: v.muted, fontSize: 11 }}>
          <span>Source</span>
          <span>Status</span>
          <span>Last run / error</span>
          <span style={{ textAlign: "right" }}>Items</span>
          <span style={{ textAlign: "right" }}>Delay</span>
        </div>
        {data.sources.map((s) => (
          <div key={s.name} style={{ display: "grid", gridTemplateColumns: "110px 70px 1fr 80px 80px", gap: 4, alignItems: "baseline" }}>
            <span>{SOURCE[s.name] ?? s.name}</span>
            <b style={{ color: s.status === "ok" ? v.up : s.status === "failing" ? v.down : v.warn }}>
              {s.status}
              {s.backup_active ? " ⇢" : ""}
            </b>
            <span style={{ color: s.last_error ? v.down : v.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s.last_error ?? ""}>
              {s.last_error ?? (s.last_ok ? when(s.last_ok) : "—")}
              {s.backup_active ? " · running fast as a backup" : ""}
            </span>
            <span style={{ textAlign: "right" }}>{s.items_total.toLocaleString("en-IN")}</span>
            <span style={{ textAlign: "right" }}>{ago(s.delay_p50_s)}</span>
          </div>
        ))}
      </Section>
      <div style={{ color: v.muted, fontSize: 10.5 }}>All sources are free public feeds. When NSE fails three times in a row, BSE switches to fast polling until NSE is back.</div>
    </div>
  );
}
