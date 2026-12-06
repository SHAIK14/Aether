"use client";

/** "Alert me on news for this stock": adds the symbol to a news subscription in the
 * user store (news.subscriptions), which the news engine's worker reads for alerts. */

import { useCallback, useEffect, useState } from "react";
import { newsTheme as v } from "@/news-engine";
import { useAdminSession } from "@/lib/useAdminSession";

const KEY = "news.subscriptions";
const SUB_ID = "followed";

type Sub = { id: string; name: string; active: boolean; push: boolean; min_priority: number; symbols?: string[]; watchlists?: boolean };

export function NewsAlertButton({ symbol }: { symbol: string }) {
  const { getToken } = useAdminSession();
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  const call = useCallback(
    async (value?: unknown) => {
      const token = await getToken();
      if (!token) {
        setSignedOut(true);
        return null;
      }
      const res = await fetch(`/api/v1/me/store/${KEY}`, {
        method: value === undefined ? "GET" : "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: value === undefined ? undefined : JSON.stringify({ value }),
        cache: "no-store",
      });
      if (!res.ok) return null;
      return value === undefined ? (((await res.json()) as { value: Sub[] | null }).value ?? []) : value;
    },
    [getToken],
  );

  useEffect(() => {
    void call().then((x) => setSubs((x as Sub[] | null) ?? []));
  }, [call]);

  const followed = subs?.find((s) => s.id === SUB_ID)?.symbols?.includes(symbol) ?? false;

  const toggle = async () => {
    // First use: start from the defaults the server applies, so they are not lost.
    const base: Sub[] = subs && subs.length ? subs : [
      { id: "default", name: "My watchlists", active: true, push: true, min_priority: 55, watchlists: true },
      { id: "market", name: "Big stories, any stock", active: true, push: true, min_priority: 70 },
    ];
    const cur = base.find((s) => s.id === SUB_ID) ?? { id: SUB_ID, name: "Stocks I follow for news", active: true, push: true, min_priority: 40, symbols: [] };
    const symbols = followed ? (cur.symbols ?? []).filter((x) => x !== symbol) : [...new Set([...(cur.symbols ?? []), symbol])];
    const next = [...base.filter((s) => s.id !== SUB_ID), { ...cur, symbols }];
    const saved = await call(next);
    if (saved) setSubs(next);
  };

  if (signedOut) return <span style={{ fontSize: 11, color: v.muted }}>Sign in for news alerts</span>;
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={subs == null}
      title={followed ? "You get an alert for every story of priority 40+ on this stock. Click to stop." : "Get an alert for every story of priority 40+ on this stock (filings, orders, deals, ratings, results)"}
      style={{ height: 24, padding: "0 8px", borderRadius: 6, border: `1px solid ${v.border}`, background: followed ? v.hover : "transparent", color: followed ? v.accent : "inherit", cursor: "pointer", fontSize: 11.5 }}
    >
      {followed ? "🔔 News alerts on" : "🔔 Alert me on news"}
    </button>
  );
}
