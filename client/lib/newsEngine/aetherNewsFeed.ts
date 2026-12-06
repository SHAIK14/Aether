/** Aether plugged into the news engine UI kit: the server's /api/v1/news routes. */

import type { NotesFeed } from "@/chart-engine";
import type { NewsFeed } from "@/news-engine";

const BASE = "/api/v1/news";

async function get<T>(path: string, params?: Record<string, string | number | undefined | null>): Promise<T> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const res = await fetch(`${BASE}${path}${q.size ? `?${q}` : ""}`, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

const csv = (xs?: string[]) => (xs?.length ? xs.join(",") : undefined);

export function createAetherNewsFeed(): NewsFeed {
  return {
    feed: (q) => get("/feed", { symbols: csv(q.symbols), types: csv(q.types), groups: csv(q.groups), min_priority: q.minPriority, since: q.since, before: q.before, limit: q.limit, sector: q.sector }),
    story: (id) => get(`/stories/${encodeURIComponent(id)}`),
    calendar: (q) => get("/calendar", { from: q.from, to: q.to, symbols: csv(q.symbols) }),
    timeline: (s) => get(`/symbol/${encodeURIComponent(s)}/timeline`),
    promises: (s) => get(`/symbol/${encodeURIComponent(s)}/promises`),
    earnings: (s) => get(`/symbol/${encodeURIComponent(s)}/earnings`).catch(() => null) as ReturnType<NewsFeed["earnings"]>,
    baseRates: (q) => get("/base-rates", { type: q.type, size: q.size, cap: q.cap, dir: q.dir, window: q.window, min_n: q.minN }),
    clusters: (days) => get("/clusters", { days }),
    health: () => get("/health"),
  };
}

/** The chart engine's NotesFeed plug: a badge next to watchlist symbols with a story
 * of priority 45+ in the last 3 days. Click opens the story on the News page. */
export function createAetherNotesFeed(): NotesFeed {
  return {
    refreshMs: 120_000,
    async notes(symbols) {
      if (!symbols.length) return {};
      const res = await fetch(`${BASE}/notes?symbols=${encodeURIComponent(symbols.slice(0, 1000).join(","))}`, { cache: "no-store" });
      return res.ok ? res.json() : {};
    },
  };
}
