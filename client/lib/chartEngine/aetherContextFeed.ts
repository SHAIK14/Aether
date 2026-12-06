/** Aether plugged into the chart engine's ContextFeed: "why it moved" badges from the
 * stock timeline (catalysts, results, news, insider trades, price events) and the side
 * panel from the stock dossier. */

import { DATA, DATA_GROUPS, DEFAULT_PANEL, formatValue } from "@/lib/dataDictionary";
import type { ChartEvent, ContextFeed, DetailRow, EventCategory, SymbolDetails } from "@/chart-engine";
import { api, type PriceHistoryResponse, type StockDossier, type TimelineEvent } from "@/lib/api";
import { cachedHistory, priceHistory } from "./priceHistoryCache";

const DAY = 86400;

type Kind = { category: EventCategory; badge: string; label: string; tone?: "up" | "down" };

const KINDS: Record<string, Kind> = {
  cat_results: { category: "results", badge: "R", label: "Results" },
  cat_order: { category: "catalyst", badge: "O", label: "Order" },
  cat_capex: { category: "catalyst", badge: "C", label: "Capex" },
  cat_acquisition: { category: "catalyst", badge: "A", label: "Acquisition" },
  cat_approval: { category: "catalyst", badge: "Ap", label: "Approval" },
  cat_rating: { category: "catalyst", badge: "Rt", label: "Rating" },
  cat_stake: { category: "catalyst", badge: "St", label: "Stake" },
  cat_fund_raise: { category: "catalyst", badge: "F", label: "Fund raise" },
  cat_management: { category: "corporate", badge: "M", label: "Management" },
  cat_payout: { category: "corporate", badge: "D", label: "Payout" },
  cat_legal: { category: "corporate", badge: "L", label: "Legal" },
  cat_auditor: { category: "corporate", badge: "Au", label: "Auditor" },
  cat_press: { category: "other", badge: "P", label: "Press release" },
  corp_dividend: { category: "corporate", badge: "Dv", label: "Dividend" },
  corp_bonus: { category: "corporate", badge: "Bn", label: "Bonus" },
  corp_split: { category: "corporate", badge: "Sp", label: "Split" },
  corp_demerger: { category: "corporate", badge: "Dm", label: "Demerger" },
  corp_rights: { category: "corporate", badge: "Ri", label: "Rights" },
  news: { category: "news", badge: "N", label: "News" },
  news_sector: { category: "news", badge: "S", label: "Sector news" },
  insider_buy: { category: "insider", badge: "I", label: "Insider buy", tone: "up" },
  insider_sell: { category: "insider", badge: "I", label: "Insider sell", tone: "down" },
  burst_up: { category: "price", badge: "▲", label: "Burst up", tone: "up" },
  burst_dn: { category: "price", badge: "▼", label: "Burst down", tone: "down" },
  gap_up: { category: "price", badge: "G", label: "Gap up", tone: "up" },
  gap_dn: { category: "price", badge: "G", label: "Gap down", tone: "down" },
  high_52w: { category: "price", badge: "H", label: "52-week high", tone: "up" },
  doc_transcript: { category: "results", badge: "T", label: "Concall transcript" },
  doc_audio: { category: "results", badge: "T", label: "Concall audio" },
  doc_ppt: { category: "results", badge: "T", label: "Investor presentation" },
};

function kindOf(kind: string): Kind {
  if (KINDS[kind]) return KINDS[kind];
  if (kind.startsWith("deal")) return { category: "deal", badge: "Dl", label: "Bulk / block deal" };
  if (kind.startsWith("insider")) return { category: "insider", badge: "I", label: "Insider trade" };
  if (kind.startsWith("cat_")) return { category: "catalyst", badge: "•", label: kind.slice(4).replace(/_/g, " ") };
  return { category: "other", badge: "•", label: kind.replace(/_/g, " ") };
}

const utc = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 1000;
};

/** Aether's own nightly signals on the price history: pocket pivots, buyable gap-ups,
 * Stage 2 breakouts, and the highest-volume sessions of the quarter, year and history. */
function signalEvents(h: PriceHistoryResponse): ChartEvent[] {
  const out: ChartEvent[] = [];
  for (const p of h.points) {
    const t = utc(p.trading_date);
    if (p.pocket_pivot) out.push({ time: t, category: "signal", badge: "PP", label: "Pocket pivot: up-day volume above every down day of the last 10 sessions" });
    if (p.buyable_gap_up) out.push({ time: t, category: "signal", badge: "BG", label: "Buyable gap-up" });
    if (p.stage2_breakout) out.push({ time: t, category: "signal", badge: "S2", label: "Stage 2 breakout: above a rising 150-day average" });
  }
  const vol = (v: { trading_date: string; volume: number } | null, badge: string, label: string) => {
    if (v) out.push({ time: utc(v.trading_date), category: "signal", badge, label: `${label}: ${v.volume.toLocaleString("en-IN")} shares` });
  };
  vol(h.hve, "HVE", "Highest volume ever");
  vol(h.hvy, "HVY", "Highest volume in a year");
  vol(h.hvq, "HVQ", "Highest volume in a quarter");
  return out;
}

/** News engine stories as chart badges: one per story, sized by priority, linked to the
 * story page. Null when the news engine has nothing for this stock (old badges stay). */
const GROUP_CATEGORY: Record<string, EventCategory> = {
  earnings: "results", guidance: "results", business: "catalyst", corporate: "catalyst", ownership: "insider",
  people: "corporate", legal: "corporate", credit: "corporate", market: "price", sector: "news", other: "news",
};

async function newsEvents(symbol: string, days: number): Promise<ChartEvent[] | null> {
  try {
    const res = await fetch(`/api/v1/news/symbol/${encodeURIComponent(symbol)}/timeline?days=${Math.min(3000, days)}&min_priority=30`, { cache: "no-store" });
    if (!res.ok) return null;
    const t = (await res.json()) as { events: { story_id: string; type: string; group: string; mark: string; line: string; priority: number; direction: number; published_at: string; reaction?: { date?: string; ar5?: number | null }; base_rate?: { text: string }; story: { title: string; confirmed: boolean } }[] };
    if (!t.events.length) return null;
    return t.events.map((e) => {
      const day = e.reaction?.date ?? new Date(new Date(e.published_at).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
      const line = e.story.title || e.line;
      return {
        time: utc(day),
        category: e.type === "bulk_block" ? "deal" : (GROUP_CATEGORY[e.group] ?? "other"),
        badge: e.mark.length > 2 ? e.mark.slice(0, 2) : e.mark,
        label: `${line.replace(new RegExp(`^${symbol} · `), "")} (priority ${e.priority})`,
        note: [e.story.confirmed ? null : "news only, not yet confirmed by a filing", e.reaction?.ar5 != null ? `5 days later ${e.reaction.ar5 > 0 ? "+" : ""}${e.reaction.ar5.toFixed(1)}% vs market` : null, e.base_rate?.text].filter(Boolean).join(" · ") || undefined,
        url: `/news?story=${encodeURIComponent(e.story_id)}`,
        tone: e.direction > 0 ? "up" : e.direction < 0 ? "down" : "neutral",
      } satisfies ChartEvent;
    });
  } catch {
    return null;
  }
}

function toEvent(e: TimelineEvent): ChartEvent {
  const k = kindOf(e.kind);
  const text = [e.detail, e.value].filter(Boolean).join(" · ");
  return {
    time: utc(e.date),
    category: k.category,
    badge: k.badge,
    label: text ? `${k.label}: ${text}` : k.label,
    note: e.note ?? undefined,
    url: e.url ?? undefined,
    tone: k.tone,
  };
}

const num = (v: string | number | null | undefined) => (v == null || v === "" ? null : Number(v));
const fmt = (v: number | null, digits = 2, suffix = "") => (v == null || !Number.isFinite(v) ? "—" : `${v.toLocaleString("en-IN", { maximumFractionDigits: digits })}${suffix}`);
const signed = (v: number | null, suffix = "%") => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}${suffix}`);
const toneOf = (v: number | null): DetailRow["tone"] => (v == null ? undefined : v >= 0 ? "up" : "down");

function details(d: StockDossier): SymbolDetails {
  const chg = num(d.change_pct);
  const fromHigh = num(d.pct_from_52w_high);
  const tags: string[] = [];
  if (d.fuel?.label) tags.push(`Fuel: ${d.fuel.label}`);
  if (d.is_fno) tags.push(d.fno_in_ban ? "F&O · in ban" : "F&O");
  if (d.shariah) tags.push(d.shariah.tasis_status === "compliant" ? "Shariah ✓" : d.shariah.tasis_status === "doubtful" ? "Shariah ?" : "Shariah ✗");
  for (const s of d.setups ?? []) tags.push(`Setup: ${s.label}`);
  if (d.rotation_quadrant) tags.push(`Rotation: ${d.rotation_quadrant}`);

  const sections: SymbolDetails["sections"] = [
    {
      title: "Price",
      rows: [
        { label: "Close", value: fmt(num(d.close)) },
        { label: "Day change", value: signed(chg), tone: toneOf(chg) },
        { label: "52-week high", value: fmt(num(d.high_52w)) },
        { label: "From 52-week high", value: signed(fromHigh), tone: toneOf(fromHigh) },
        { label: "Delivery", value: fmt(num(d.delivery_pct ?? null), 1, "%") },
      ],
    },
    {
      title: "Strength",
      rows: [
        { label: "RS rating", value: d.rs_rating == null ? "—" : String(d.rs_rating) },
        { label: "Above 50-day average", value: d.above_sma50 == null ? "—" : d.above_sma50 ? "Yes" : "No", tone: d.above_sma50 ? "up" : d.above_sma50 === false ? "down" : undefined },
        { label: "Above 200-day average", value: d.above_sma200 == null ? "—" : d.above_sma200 ? "Yes" : "No", tone: d.above_sma200 ? "up" : d.above_sma200 === false ? "down" : undefined },
        ...(d.fuel?.ext_atr != null ? [{ label: "Stretch above 50-day (ATR)", value: fmt(num(d.fuel.ext_atr), 1) }] : []),
        ...(d.fuel?.run_pct != null ? [{ label: "Run from 3-month low", value: fmt(num(d.fuel.run_pct), 1, "%") }] : []),
      ],
    },
    {
      title: "Valuation",
      rows: [
        { label: "Market cap", value: d.market_cap_cr == null ? "—" : `₹${fmt(num(d.market_cap_cr), 0)} cr` },
        { label: "P/E", value: fmt(num(d.trailing_pe), 1) },
        { label: "P/B", value: fmt(num(d.price_to_book), 1) },
        { label: "ROE", value: fmt(num(d.roe_last), 1, "%") },
      ],
    },
  ];
  if (d.shp_promoter_pct != null) {
    sections.push({
      title: `Ownership${d.shp_period_end ? ` · ${d.shp_period_end}` : ""}`,
      rows: [
        { label: "Promoters", value: `${fmt(num(d.shp_promoter_pct), 1, "%")} (${signed(num(d.shp_promoter_qoq_pp ?? null), " pp")})` },
        { label: "Pledged", value: fmt(num(d.shp_promoter_pledge_pct ?? null), 1, "%") },
        { label: "FII", value: `${fmt(num(d.shp_fii_pct ?? null), 1, "%")} (${signed(num(d.shp_fii_qoq_pp ?? null), " pp")})` },
        { label: "DII", value: `${fmt(num(d.shp_dii_pct ?? null), 1, "%")} (${signed(num(d.shp_dii_qoq_pp ?? null), " pp")})` },
      ],
    });
  }
  const net = num(d.insider_net_value_90d ?? null);
  if (net != null && net !== 0) {
    sections.push({ title: "Insiders · 90 days", rows: [{ label: "Net bought", value: `₹${fmt(net, 2)} cr`, tone: toneOf(net) }] });
  }
  if (d.next_board_meeting_date) {
    sections.push({ title: "Next", rows: [{ label: d.next_board_meeting_purpose || "Board meeting", value: d.next_board_meeting_date }] });
  }
  return {
    symbol: d.symbol,
    name: d.name,
    subtitle: [d.sector, d.industry].filter(Boolean).join(" · "),
    tags,
    sections,
    links: [
      { label: "Full stock page", href: `/stock/${encodeURIComponent(d.symbol)}` },
      ...(d.industry ? [{ label: `${d.industry} stocks`, href: `/industries?industry=${encodeURIComponent(d.industry)}` }] : []),
      ...(d.sector ? [{ label: `${d.sector} sector`, href: `/explore?sector=${encodeURIComponent(d.sector)}` }] : []),
      { label: "What the numbers mean", href: "/glossary" },
    ],
  };
}

export function createAetherContextFeed(): ContextFeed {
  return {
    async getEvents(symbol, from, to) {
      const days = Math.min(2500, Math.max(30, Math.ceil((Date.now() / 1000 - from) / DAY) + 1));
      const [timeline, history] = await Promise.allSettled([
        api.stockTimeline(symbol, days),
        cachedHistory(symbol) ?? priceHistory(symbol, Math.min(1000, Math.max(30, Math.round((days * 5) / 7)))),
      ]);
      const stories = await newsEvents(symbol, days);
      // One source of truth: when the news engine has this stock, its stories replace the
      // older catalyst / news / insider / deal / document badges; price events and
      // corporate-action ex-dates still come from the timeline.
      const fromTimeline = timeline.status === "fulfilled" ? timeline.value.events.map((e) => ({ e, k: e.kind })) : [];
      const keep = stories ? fromTimeline.filter(({ k }) => k.startsWith("corp_") || ["burst_up", "burst_dn", "gap_up", "gap_dn", "high_52w"].includes(k)) : fromTimeline;
      const events = [
        ...keep.map(({ e }) => toEvent(e)),
        ...(stories ?? []),
        ...(history.status === "fulfilled" ? signalEvents(history.value) : []),
      ];
      return events.filter((e) => e.time >= from - DAY && e.time <= to + DAY);
    },
    async getDetails(symbol) {
      const [dossier, points] = await Promise.all([
        api.stock(symbol),
        fetch(`/api/v1/stocks/${encodeURIComponent(symbol)}/data-points`, { cache: "no-store" })
          .then((r) => (r.ok ? (r.json() as Promise<{ asof: string; points: Record<string, unknown> }>) : null))
          .catch(() => null),
      ]);
      const base = details(dossier);
      if (!points) return base;
      // Every number the scanner computes, grouped and defined (lib/dataDictionary.ts).
      // The dossier's own sections that the dictionary doesn't cover stay after them.
      const sections: SymbolDetails["sections"] = DATA_GROUPS.map((g) => ({
        title: g,
        rows: DATA.filter((d) => d.group === g && d.key in points.points).map((d): DetailRow => {
          const v = points.points[d.key];
          const n = typeof v === "number" ? v : NaN;
          const tone: DetailRow["tone"] = d.tone && Number.isFinite(n) ? (n > 0 ? "up" : n < 0 ? "down" : undefined) : d.fmt === "bool" && v === true ? "up" : undefined;
          return {
            key: d.key,
            label: d.label,
            value: formatValue(d, v),
            hint: d.def,
            optional: !DEFAULT_PANEL.includes(d.key),
            tone,
          };
        }),
      })).filter((sec) => sec.rows.length);
      const extra = base.sections.filter((sec) => /^Ownership|^Insiders|^Next/.test(sec.title));
      return { ...base, subtitle: `${base.subtitle ?? ""}${base.subtitle ? " · " : ""}data as of ${points.asof}`, sections: [...sections, ...extra] };
    },
  };
}
