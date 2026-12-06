"use client";

/** Results events per stock with their price reaction (GET /api/v1/news/results-reactions),
 * fetched in chunks so long lists stay within URL limits. */

import { useEffect, useState } from "react";

export type ResultReaction = {
  date: string;
  story_id: string;
  grade: string | null;
  direction: number;
  r1: number | null;
  ar1: number | null;
  ar5: number | null;
  ar20: number | null;
  usual_20d: number | null;
  base_rate: string | null;
};

const CHUNK = 250;

export function useResultsReactions(symbols: string[]): Record<string, ResultReaction[]> {
  const [data, setData] = useState<Record<string, ResultReaction[]>>({});
  const key = [...new Set(symbols)].sort().join(",");
  useEffect(() => {
    if (!key) return setData({});
    let live = true;
    const syms = key.split(",");
    const parts: string[][] = [];
    for (let i = 0; i < syms.length; i += CHUNK) parts.push(syms.slice(i, i + CHUNK));
    void Promise.all(
      parts.map((p) =>
        fetch(`/api/v1/news/results-reactions?symbols=${encodeURIComponent(p.join(","))}`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : {}))
          .catch(() => ({})),
      ),
    ).then((all) => live && setData(Object.assign({}, ...all)));
    return () => {
      live = false;
    };
  }, [key]);
  return data;
}

/** The results event for a filing date (within 3 days), or null. */
export function reactionFor(list: ResultReaction[] | undefined, date: string): ResultReaction | null {
  if (!list) return null;
  const t = new Date(date).getTime();
  return list.find((x) => Math.abs(new Date(x.date).getTime() - t) <= 3 * 86_400_000) ?? null;
}
