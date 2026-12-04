/** News engine UI kit: data shapes and the one plug it needs (docs/NEWS_ENGINE.md §14).
 * The kit never fetches by itself; the host passes a NewsFeed. */

export interface Reaction {
  date?: string;
  r0?: number | null;
  r1?: number | null;
  r5?: number | null;
  r20?: number | null;
  r60?: number | null;
  ar0?: number | null;
  ar1?: number | null;
  ar5?: number | null;
  ar20?: number | null;
  ar60?: number | null;
  as1?: number | null;
  as5?: number | null;
  as20?: number | null;
  vol_ratio?: number | null;
}

export interface Stat {
  n: number;
  mean?: number;
  median?: number;
  pos?: number;
}

export interface BaseRate {
  type: string;
  dir: string;
  size: string;
  cap: string;
  window: string;
  n: number;
  thin?: boolean;
  stats: Record<string, Stat>;
  text?: string;
  label?: string;
  group?: string;
}

export interface NewsEvent {
  id: string;
  story_id: string;
  type: string;
  type_label: string;
  group: string;
  mark: string;
  direction: number;
  facts: Record<string, unknown>;
  rule: string;
  published_at: string;
  seen_at: string;
  trust: string;
  family: string;
  relevance: number;
  size_tier: string | null;
  size_pct: number | null;
  size_base: string | null;
  priority: number;
  score: Record<string, number>;
  novelty: boolean;
  confirmed: boolean;
  line: string;
  title: string | null;
  url: string | null;
  entity: string;
  symbol: string | null;
  name: string | null;
  sector: string | null;
  cap: string;
  window: string;
  latency_s: number | null;
  story: { items: number; sources: string[]; confirmed: boolean; title: string };
  reaction?: Reaction;
  base_rate?: { key: Record<string, string>; n: number; stats: Record<string, Stat>; text: string };
}

export interface StoryItem {
  id: string;
  source: string;
  family: string;
  trust: string;
  kind: string;
  published_at: string;
  seen_at: string;
  title: string;
  category: string | null;
  url: string | null;
}

export interface StoryDetail {
  story: {
    id: string;
    entity: string;
    type: string;
    type_label: string;
    first_seen: string;
    last_seen: string;
    first_source: string;
    families: string[];
    sources: string[];
    n_items: number;
    confirmed: boolean;
    title: string;
    priority: number;
    direction: number;
    amount_cr: number | null;
  };
  events: NewsEvent[];
  items: StoryItem[];
  links: { kind: string; src: string; dst: string; src_line: string; src_at: string; dst_line: string; dst_at: string }[];
}

export interface CalendarItem {
  id: string;
  day: string;
  kind: string;
  title: string;
  source: string;
  symbol: string | null;
  name: string | null;
  past_reactions?: { date: string; r1: number | null; ar1: number | null }[];
}

export interface PromiseRow {
  metric: string;
  unit: string;
  low: number;
  high: number;
  range: string;
  period: string;
  said_on: string;
  sentence: string;
  source: string | null;
  status: string;
  actual: number | null;
  note: string | null;
}

export interface Promises {
  symbol: string;
  credibility: { checked: number; kept: number; pct: number | null };
  promises: PromiseRow[];
}

export interface QualityFlag {
  code: string;
  text: string;
  tone: number;
}

export interface Cockpit {
  symbol: string;
  event: NewsEvent;
  before: { runup_20d_vs_market: number | null; past_reactions: { date: string; r1: number | null; ar1: number | null; ar5: number | null; ar20: number | null }[] };
  quality: { grade: string; points: number; flags: QualityFlag[]; growth: Record<string, number | string | null> | null };
  surprise: { sales?: { surprise_pct: number; expected: number; actual: number; pace_pct: number } | null; pat?: { surprise_pct: number; expected: number; actual: number; pace_pct: number } | null };
  guidance: { credibility: Promises["credibility"]; open: PromiseRow[] };
  reaction: Reaction;
  timing: { window: string; usual: string | null; unusual: boolean };
  disagreement: { signs: Record<string, number | null>; flags: string[] };
  labels: { surprise: string };
}

export interface Cluster {
  sector: string;
  type: string;
  from: string;
  to: string;
  symbols: string[];
  event_ids: string[];
  label: string;
}

export interface SourceHealth {
  name: string;
  family: string;
  status: string;
  last_run: string | null;
  last_ok: string | null;
  last_error: string | null;
  failures: number;
  items_last: number;
  items_total: number;
  delay_p50_s: number | null;
  backup_active: boolean;
  backups: string[];
}

export interface Health {
  sources: SourceHealth[];
  today: { events: number; stories: number; important: number; repeats: number; noise: number; filing_latency_s: number | null; alerts: number; alert_latency_s: number | null };
  totals: { items: number; stories: number; reactions: number; base_rates: number; promises: number; latest: string | null };
  worker: { running: boolean; last_batch: Record<string, unknown> | null };
}

export interface FeedQuery {
  symbols?: string[];
  types?: string[];
  groups?: string[];
  minPriority?: number;
  since?: string;
  before?: string;
  limit?: number;
  sector?: string;
}

/** The plug: where the kit gets its data. */
export interface NewsFeed {
  feed(q: FeedQuery): Promise<NewsEvent[]>;
  story(id: string): Promise<StoryDetail>;
  calendar(q: { from?: string; to?: string; symbols?: string[] }): Promise<CalendarItem[]>;
  timeline(symbol: string): Promise<{ symbol: string; events: NewsEvent[]; upcoming: CalendarItem[] }>;
  promises(symbol: string): Promise<Promises>;
  earnings(symbol: string): Promise<Cockpit | null>;
  baseRates(q: { type?: string; size?: string; cap?: string; dir?: string; window?: string; minN?: number }): Promise<BaseRate[]>;
  clusters(days?: number): Promise<Cluster[]>;
  health(): Promise<Health>;
}
