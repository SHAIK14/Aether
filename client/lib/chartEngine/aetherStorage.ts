/** Aether plugged into the chart engine's Storage: the server's per-user store when
 * signed in (same watchlists on every device, and visible to the MCP tools), the
 * browser otherwise. Keys are namespaced "chart.<key>" on the server. */

import { createBrowserStorage, type Drawing, type Storage } from "@/chart-engine";

type OldDrawing =
  | { id: string; kind: "trendline"; color: string; points: [{ time: number; price: number }, { time: number; price: number }] }
  | { id: string; kind: "hline"; color: string; price: number };

/** Drawings made with the retired chart (localStorage "aether-drawings-SYM") in the engine's format. */
function oldDrawings(key: string): Drawing[] | null {
  const m = /^drawings:(.+)$/.exec(key);
  if (!m) return null;
  try {
    const raw = window.localStorage.getItem(`aether-drawings-${m[1]}`);
    if (!raw) return null;
    return (JSON.parse(raw) as OldDrawing[]).map((d) =>
      d.kind === "trendline"
        ? { id: d.id, tool: "trendline", points: d.points, style: { color: d.color, width: 2, dash: false } }
        : { id: d.id, tool: "hline", points: [{ time: 0, price: d.price }], style: { color: d.color, width: 2, dash: false } }
    );
  } catch {
    return null;
  }
}

export function createAetherStorage(getToken?: () => Promise<string | null>): Storage {
  const local = createBrowserStorage("aether-chart:");
  const browser: Storage = {
    async load<T>(key: string) {
      return (await local.load<T>(key)) ?? (oldDrawings(key) as T | null);
    },
    save: (key, value) => local.save(key, value),
  };
  if (!getToken) return browser;

  const call = async (key: string, init?: RequestInit) => {
    const token = await getToken();
    if (!token) return null;
    return fetch(`/api/v1/me/store/${encodeURIComponent(`chart.${key}`)}`, {
      cache: "no-store",
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
  };

  return {
    async load<T>(key: string) {
      const res = await call(key).catch(() => null);
      if (!res?.ok) return browser.load<T>(key);
      const body = (await res.json()) as { value: T | null };
      // First sign-in on this device: carry over what the browser already had.
      if (body.value == null) {
        const local = await browser.load<T>(key);
        if (local != null) void call(key, { method: "PUT", body: JSON.stringify({ value: local }) });
        return local;
      }
      return body.value;
    },
    async save<T>(key: string, value: T) {
      await browser.save(key, value); // offline copy
      await call(key, { method: "PUT", body: JSON.stringify({ value }) }).catch(() => null);
    },
  };
}
