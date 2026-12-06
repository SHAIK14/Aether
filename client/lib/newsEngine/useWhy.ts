"use client";

/** The news engine's "why" for a list of stocks: each one's most important story in
 * the last few days (GET /api/v1/news/why). One request per list, refreshed every
 * two minutes. */

import { useEffect, useState } from "react";
import type { NewsStory } from "@/lib/api";

export function useWhy(symbols: string[], days = 4, minPriority = 30): Record<string, NewsStory> {
  const [why, setWhy] = useState<Record<string, NewsStory>>({});
  const key = [...new Set(symbols)].sort().join(",");
  useEffect(() => {
    if (!key) return setWhy({});
    let live = true;
    const load = () =>
      fetch(`/api/v1/news/why?symbols=${encodeURIComponent(key)}&days=${days}&min_priority=${minPriority}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : {}))
        .then((d) => live && setWhy(d as Record<string, NewsStory>))
        .catch(() => undefined);
    void load();
    const t = setInterval(load, 120_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [key, days, minPriority]);
  return why;
}
