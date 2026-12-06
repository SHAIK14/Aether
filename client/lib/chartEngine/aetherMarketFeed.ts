/** Aether's MarketScriptFeed plug: the chart engine's script runs over every liquid
 * stock on our server (server/app/api/v1/script_routes.py). Public data, no login. */

import { costsToServer, type MarketScriptFeed, type PortfolioReport, type PortfolioRequest, type ScriptEvent } from "@/chart-engine";

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/v1/script/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : `Server error ${res.status}`);
  return data as T;
}

const eventCache = new Map<string, { at: number; events: ScriptEvent[] }>();

export function createAetherMarketFeed(): MarketScriptFeed {
  return {
    portfolio: (r: PortfolioRequest) =>
      post<PortfolioReport>("portfolio", {
        code: r.code,
        inputs: r.inputs,
        sessions: r.sessions,
        capital: r.capital,
        max_positions: r.maxPositions,
        min_rs: r.minRs ?? 0,
        costs: costsToServer(r.costs),
      }),
    // News engine stories for event() / story_priority() in scripts (cached per symbol).
    events: async (symbol: string) => {
      const hit = eventCache.get(symbol);
      if (hit && Date.now() - hit.at < 10 * 60_000) return hit.events;
      const res = await fetch(`/api/v1/news/symbol/${encodeURIComponent(symbol)}/script-events`, { cache: "no-store" });
      const events = res.ok ? ((await res.json()) as ScriptEvent[]) : [];
      eventCache.set(symbol, { at: Date.now(), events });
      return events;
    },
  };
}

export { post as scriptPost };
