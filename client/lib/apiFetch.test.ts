import { beforeAll, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let mode: "ok" | "429once" = "ok";

beforeAll(async () => {
  const fake = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (mode === "429once" && calls.filter((c) => c === url).length === 1) {
      return new Response("{}", { status: 429, headers: { "retry-after": "0" } });
    }
    return new Response(JSON.stringify({ url, n: calls.length }), { status: 200 });
  });
  (globalThis as unknown as { window: unknown }).window = { fetch: fake, location: { origin: "http://x" } };
  const { installApiFetch } = await import("./apiFetch");
  installApiFetch();
});

const f = (u: string, init?: RequestInit) => (globalThis as unknown as { window: { fetch: typeof fetch } }).window.fetch(u, init);

describe("apiFetch", () => {
  it("shares identical GETs in flight", async () => {
    const before = calls.length;
    const [a, b] = await Promise.all([f("/api/v1/stocks/AAA"), f("/api/v1/stocks/AAA")]);
    expect(await a.json()).toEqual(await b.json());
    expect(calls.length - before).toBe(1);
  });

  it("serves per-stock reads from cache on a repeat", async () => {
    const before = calls.length;
    await f("/api/v1/stocks/BBB/stats-table");
    await f("/api/v1/stocks/BBB/stats-table");
    expect(calls.length - before).toBe(1);
  });

  it("does not cache user data or live quotes", async () => {
    const before = calls.length;
    await f("/api/v1/me/store/chart.layout");
    await f("/api/v1/me/store/chart.layout");
    await f("/api/v1/quotes?symbols=A");
    await f("/api/v1/quotes?symbols=A");
    expect(calls.length - before).toBe(4);
  });

  it("a write drops cached reads of that path", async () => {
    await f("/api/v1/stocks/CCC");
    const before = calls.length;
    await f("/api/v1/stocks/CCC", { method: "PUT" });
    await f("/api/v1/stocks/CCC");
    expect(calls.length - before).toBe(2);
  });

  it("retries a rate-limited GET once", async () => {
    mode = "429once";
    const r = await f("/api/v1/stocks/DDD/timeline");
    expect(r.status).toBe(200);
    mode = "ok";
  });
});
