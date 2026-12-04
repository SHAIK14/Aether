/** Aether plugged into the chart engine's InsightFeed: techno-funda and connect-the-dots
 * layers computed by the server (server/app/application/services/insight/). The engine
 * only draws what comes back; drop this plug and the chart has no insight layers. */

import type { InsightFeed, LayerData, LayerInfo } from "@/chart-engine";

const TTL_MS = 10 * 60_000;

export function createAetherInsightFeed(): InsightFeed {
  let infos: Promise<LayerInfo[]> | null = null;
  const cache = new Map<string, { at: number; data: LayerData }>();

  async function getJson<T>(url: string): Promise<T> {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error(r.status === 404 ? "unknown symbol" : `server ${r.status}`);
    return (await r.json()) as T;
  }

  return {
    listLayers() {
      infos ??= getJson<{ layers: LayerInfo[] }>("/api/v1/insight/layers")
        .then((r) => r.layers)
        .catch((e) => {
          infos = null;
          throw e;
        });
      return infos;
    },

    async getLayers(symbol, ids) {
      const now = Date.now();
      const missing = ids.filter((id) => {
        const hit = cache.get(`${symbol}:${id}`);
        return !hit || now - hit.at > TTL_MS;
      });
      if (missing.length) {
        const res = await getJson<{ layers: LayerData[] }>(`/api/v1/insight/${encodeURIComponent(symbol)}?layers=${missing.join(",")}`);
        for (const l of res.layers) cache.set(`${symbol}:${l.id}`, { at: now, data: l });
        if (cache.size > 400) for (const k of [...cache.keys()].slice(0, 200)) cache.delete(k);
      }
      return ids.map((id) => cache.get(`${symbol}:${id}`)?.data).filter((x): x is LayerData => Boolean(x));
    },
  };
}
