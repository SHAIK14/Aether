/** One price-history request per symbol and length, shared by the data feed (bars) and
 * the context feed (signal badges) for a minute. */

import { api, type PriceHistoryResponse } from "@/lib/api";

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; promise: Promise<PriceHistoryResponse> }>();

export function priceHistory(symbol: string, sessions: number): Promise<PriceHistoryResponse> {
  const key = `${symbol.toUpperCase()}:${sessions}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;
  const promise = api.priceHistory(symbol, sessions);
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache.delete(key));
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return promise;
}

/** The longest cached history for a symbol, if any (signals reuse the chart's request). */
export function cachedHistory(symbol: string): Promise<PriceHistoryResponse> | null {
  let best: { n: number; p: Promise<PriceHistoryResponse> } | null = null;
  for (const [key, v] of cache) {
    const [sym, n] = key.split(":");
    if (sym === symbol.toUpperCase() && Date.now() - v.at < TTL_MS && (!best || Number(n) > best.n)) best = { n: Number(n), p: v.promise };
  }
  return best?.p ?? null;
}
