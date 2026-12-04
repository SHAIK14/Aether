"use client";

/** Live sector and industry heat (admin only): average live change of each group's
 * members, from the server's live hub. "Stream whole market" subscribes every stock. */

import { useCallback, useEffect, useState } from "react";
import { useAdminSession } from "@/lib/useAdminSession";

type Group = { name: string; members: number; avg_change_pct: number; up: number };
type Heat = { industries: Group[]; sectors: Group[]; stocks: number };

export function LiveHeatPanel({ onPickIndustry }: { onPickIndustry?: (name: string) => void }) {
  const { getToken } = useAdminSession();
  const [heat, setHeat] = useState<Heat | null>(null);
  const [view, setView] = useState<"industries" | "sectors">("industries");
  const [msg, setMsg] = useState<string | null>(null);

  const call = useCallback(
    async (path: string, method = "GET") => {
      const token = await getToken();
      const res = await fetch(path, { method, cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.detail ?? `${res.status}`);
      return body;
    },
    [getToken]
  );

  useEffect(() => {
    let on = true;
    const load = () => void call("/api/v1/live/heat").then((h: Heat) => on && setHeat(h)).catch((e: Error) => on && setMsg(e.message));
    load();
    const t = setInterval(load, 10_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [call]);

  const rows = heat?.[view] ?? [];
  const btn = (on: boolean) =>
    ({ height: 24, padding: "0 8px", borderRadius: 6, border: "1px solid var(--ce-border)", background: on ? "var(--ce-selected)" : "transparent", color: on ? "var(--ce-accent)" : "inherit", cursor: "pointer", fontSize: 12 }) as const;

  return (
    <div style={{ padding: 8, display: "grid", gap: 8, fontSize: 13 }}>
      <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" style={btn(view === "industries")} onClick={() => setView("industries")}>
          Industries
        </button>
        <button type="button" style={btn(view === "sectors")} onClick={() => setView("sectors")}>
          Sectors
        </button>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          style={btn(false)}
          title="Subscribe every active stock (up to 3,000 on Angel One's free plan)"
          onClick={() =>
            void call("/api/v1/live/universe", "POST")
              .then((r: { streaming: number; requested: number }) => setMsg(`Streaming ${r.streaming} of ${r.requested} stocks. The first start can take ~3 minutes.`))
              .catch((e: Error) => setMsg(e.message))
          }
        >
          Stream whole market
        </button>
      </div>
      <div style={{ opacity: 0.75, fontSize: 12 }}>{msg ?? (heat ? `${heat.stocks} stocks with live prices · refreshes every 10 s` : "Loading…")}</div>
      {rows.length === 0 && heat && <div style={{ opacity: 0.75 }}>No live prices yet. Start the market stream, or open charts during market hours.</div>}
      {rows.map((g) => (
        <button
          key={g.name}
          type="button"
          onClick={() => onPickIndustry?.(g.name)}
          style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: 8, alignItems: "center", padding: "4px 2px", border: 0, borderBottom: "1px solid var(--ce-border)", background: "transparent", color: "inherit", textAlign: "left", cursor: onPickIndustry ? "pointer" : "default", font: "inherit" }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name}</span>
          <span style={{ opacity: 0.7, fontSize: 12 }}>
            {g.up}/{g.members} up
          </span>
          <b style={{ color: g.avg_change_pct >= 0 ? "var(--ce-up)" : "var(--ce-down)", fontVariantNumeric: "tabular-nums" }}>
            {g.avg_change_pct >= 0 ? "+" : ""}
            {g.avg_change_pct.toFixed(2)}%
          </b>
        </button>
      ))}
    </div>
  );
}
