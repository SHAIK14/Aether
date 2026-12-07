/** One place for how the browser talks to the Aether API (every fetch to /api/v1 goes
 * through here once installApiFetch() runs):
 *  - identical GETs in flight at the same time share one request;
 *  - per-stock reads (dossier, timeline, stats, data points, news) are kept for 2 minutes,
 *    so flipping back and forth through a list does not refetch them;
 *  - a 429 (rate limited) GET waits for Retry-After (max 4 s) and tries once more.
 * Writes are never cached; a write to a path drops cached reads of that path. */

const TTL_MS = 120_000;
// End-of-day stock data. Live quotes, depth and user data are never cached.
const CACHEABLE = /^\/api\/v1\/(stocks\/[^/]+(\/(timeline|stats-table|data-points|price-history|signal-history))?|news\/symbol\/[^/]+\/(timeline|script-events)|news\/why|news\/results-reactions)(\?|$)/;

type Entry = { at: number; body: string; status: number; headers: [string, string][] };

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();
let installed = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function apiPath(url: string): string | null {
  try {
    const u = new URL(url, window.location.origin);
    return u.pathname.startsWith("/api/v1/") ? u.pathname + u.search : null;
  } catch {
    return null;
  }
}

async function toEntry(res: Response): Promise<Entry> {
  return { at: Date.now(), body: await res.text(), status: res.status, headers: [...res.headers.entries()] };
}

const toResponse = (e: Entry) => new Response(e.status === 204 ? null : e.body, { status: e.status, headers: e.headers });

export function installApiFetch(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const raw = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = apiPath(url);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!path) return raw(input, init);

    if (method !== "GET") {
      const base = path.split("?")[0];
      // keys are "<auth tail> <path?query>"
      for (const k of [...cache.keys()]) if (k.slice(k.indexOf(" ") + 1).split("?")[0] === base) cache.delete(k);
      return raw(input, init);
    }

    const auth = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("authorization") ?? "";
    const key = `${auth.slice(-16)} ${path}`;
    const canCache = CACHEABLE.test(path);
    const hit = canCache ? cache.get(key) : undefined;
    if (hit && Date.now() - hit.at < TTL_MS) return toResponse(hit);

    let p = inflight.get(key);
    if (!p) {
      p = (async () => {
        let res = await raw(input, init);
        if (res.status === 429) {
          const wait = Math.min(4, Number(res.headers.get("retry-after")) || 2);
          await sleep(wait * 1000 + Math.random() * 400);
          res = await raw(input, init);
        }
        const e = await toEntry(res);
        if (canCache && e.status === 200) {
          cache.set(key, e);
          if (cache.size > 400) cache.delete(cache.keys().next().value as string);
        }
        return e;
      })().finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return toResponse(await p);
  };
}
