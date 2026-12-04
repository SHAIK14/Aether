"use client";

/** "Check now" for script alerts and saved scans with new-match alerts (normally the
 * server checks them after every close). Signed-in users only. */

import { useAuth } from "@clerk/nextjs";
import { useState } from "react";

export function ScriptAlertsCheck() {
  const { getToken, isSignedIn } = useAuth();
  const [msg, setMsg] = useState<string | null>(null);
  if (!isSignedIn) return null;
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 11.5, marginTop: 6 }}>
      <button
        type="button"
        style={{ height: 24, padding: "0 8px", border: "1px solid var(--ce-border)", borderRadius: 6, background: "transparent", color: "var(--ce-text-strong)", font: "inherit", fontSize: 12, cursor: "pointer" }}
        onClick={async () => {
          setMsg("Checking…");
          try {
            const token = await getToken();
            const r = await fetch("/api/v1/script/alerts/check", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {} });
            const body = await r.json().catch(() => null);
            if (!r.ok) throw new Error(body?.detail ?? String(r.status));
            const n = (body?.hits ?? []).length;
            setMsg(n ? `${n} hit${n === 1 ? "" : "s"}: see the Log` : "No new hits on the latest close");
          } catch (e) {
            setMsg(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        Check script alerts now
      </button>
      {msg && <span style={{ color: "var(--ce-muted)" }}>{msg}</span>}
    </div>
  );
}
