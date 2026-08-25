"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { AppShell } from "@/components/shell/AppShell";
import { api, type ApiKey } from "@/lib/api";

/** Clerk-gated (middleware.ts protects /admin/*) + admin-allowlist-gated on
 * the API itself. Issues keys for external/MCP consumers — separate system
 * from Clerk (dashboard) sessions, see server/app/core/auth.py. */

function fmt(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

export default function ApiKeysPage() {
  const { getToken } = useAuth();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [label, setLabel] = useState("");
  const [rateLimit, setRateLimit] = useState(60);
  const [justCreated, setJustCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const load = () => {
    void getToken()
      .then((token) => api.listApiKeys(token))
      .then((r) => setKeys(r.keys))
      .catch(() => setError("Could not load API keys."));
  };

  useEffect(load, [getToken]);

  const create = async () => {
    if (!label.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const token = await getToken();
      const created = await api.createApiKey(token, {
        label: label.trim(),
        scopes: ["read"],
        rate_limit_per_minute: rateLimit,
      });
      setJustCreated(created.raw_key);
      setLabel("");
      load();
    } catch {
      setError("Could not create key.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setConfirmingId(null);
    const token = await getToken();
    await api.revokeApiKey(token, id).catch(() => setError("Could not revoke key."));
    load();
  };

  return (
    <AppShell dense>
      <div className="mb-3">
        <h1 className="font-data text-xl font-semibold tracking-tight">API keys</h1>
        <p className="text-[12px] text-muted">
          Issue keys for external tools/MCP consumers — separate from your own Clerk sign-in.
        </p>
      </div>

      {justCreated && (
        <div className="mb-4 rounded-xl border border-border bg-surface p-3">
          <p className="text-[12px] font-semibold text-up">Key created — copy it now, it won't be shown again.</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded-md bg-page px-2.5 py-2 font-data text-[12px]">
              {justCreated}
            </code>
            <button
              type="button"
              className="rounded-md border border-border px-2.5 py-2 text-[11px] font-semibold"
              onClick={() => navigator.clipboard.writeText(justCreated)}
            >
              Copy
            </button>
            <button
              type="button"
              className="rounded-md border border-border px-2.5 py-2 text-[11px] text-muted"
              onClick={() => setJustCreated(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-3">
        <div className="flex flex-col gap-1">
          <label className="text-[10px] uppercase text-muted">Label</label>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. mcp-server, scanner-script"
            className="rounded-md border border-border bg-page px-2.5 py-2 font-data text-[12px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[10px] uppercase text-muted">Rate limit / min</label>
          <input
            type="number"
            value={rateLimit}
            onChange={(e) => setRateLimit(Number(e.target.value) || 60)}
            className="w-24 rounded-md border border-border bg-page px-2.5 py-2 font-data text-[12px]"
          />
        </div>
        <button
          type="button"
          disabled={busy || !label.trim()}
          onClick={create}
          className="rounded-md bg-accent px-3 py-2 text-[12px] font-semibold text-accent-ink disabled:opacity-50"
        >
          Create key
        </button>
      </div>

      {error && <p className="mb-3 text-sm text-down">{error}</p>}

      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
        <table className="data-table">
          <thead>
            <tr>
              <th>Label</th>
              <th>Prefix</th>
              <th className="num">Rate limit</th>
              <th>Created</th>
              <th>Last used</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id}>
                <td className="font-semibold text-primary">{k.label}</td>
                <td className="text-secondary">{k.key_prefix}…</td>
                <td className="num text-secondary">{k.rate_limit_per_minute}/min</td>
                <td className="text-secondary">{fmt(k.created_at)}</td>
                <td className="text-secondary">{fmt(k.last_used_at)}</td>
                <td>
                  {k.revoked_at ? (
                    <span className="text-down">Revoked</span>
                  ) : (
                    <span className="text-up">Active</span>
                  )}
                </td>
                <td className="text-right">
                  {!k.revoked_at &&
                    (confirmingId === k.id ? (
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => revoke(k.id)}
                          className="rounded-md border border-down bg-down/10 px-2 py-1 text-[11px] font-semibold text-down"
                          autoFocus
                        >
                          Confirm revoke
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingId(null)}
                          className="rounded-md border border-border px-2 py-1 text-[11px] text-muted"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmingId(k.id)}
                        className="rounded-md border border-border px-2 py-1 text-[11px] text-down"
                      >
                        Revoke
                      </button>
                    ))}
                </td>
              </tr>
            ))}
            {keys.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">
                  No keys yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
