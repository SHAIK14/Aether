"use client";

/** Saved /scan screens with the bell on. Kept in the user's server store ("scan.watch")
 * so the nightly job can run them and alert on stocks that newly match. */

import { useCallback, useEffect, useRef, useState } from "react";
import { useAdminSession } from "@/lib/useAdminSession";
import type { ScanGroup } from "@/lib/scanAtoms";
import { mergeRemote, onScanStoreWrite, type Store } from "@/lib/scanStore";

export type WatchedScan = {
  id: string;
  name: string;
  groups: { mode: "all" | "any"; clauses: { id: string; value: unknown }[] }[];
  index: string | null;
  lastRun?: string;
  lastHits?: number;
  error?: string;
};

type Scan = {
  id: string;
  name: string;
  groups: ScanGroup[];
  index: string | null;
};
const entry = (scan: Scan): WatchedScan => ({
  id: scan.id,
  name: scan.name,
  index: scan.index,
  groups: scan.groups.map((g) => ({
    mode: g.mode,
    clauses: g.clauses.map((c) => ({ id: c.id, value: c.value })),
  })),
});

const URL = "/api/v1/me/store/scan.watch";

export function useScanWatch() {
  const { getToken } = useAdminSession();
  const [list, setList] = useState<WatchedScan[] | null>(null);

  const call = useCallback(
    async (init?: RequestInit) => {
      const token = await getToken();
      if (!token) return null;
      return fetch(URL, {
        cache: "no-store",
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });
    },
    [getToken],
  );

  useEffect(() => {
    void call()
      .then((r) =>
        r?.ok ? (r.json() as Promise<{ value: WatchedScan[] | null }>) : null,
      )
      .then((b) => setList(b?.value ?? (b ? [] : null)))
      .catch(() => setList(null));
  }, [call]);

  /** null = signed out (no server store). */
  const signedIn = list != null;

  /** Re-saved scan: keep the watched copy's filters in step. */
  const update = useCallback(
    async (scan: Scan) => {
      if (!list?.some((w) => w.id === scan.id)) return;
      const next = list.map((w) => (w.id === scan.id ? entry(scan) : w));
      const r = await call({
        method: "PUT",
        body: JSON.stringify({ value: next }),
      });
      if (r?.ok) setList(next);
    },
    [list, call],
  );

  const toggle = useCallback(
    async (scan: Scan): Promise<boolean | null> => {
      if (!list) return null;
      const on = list.some((w) => w.id === scan.id);
      const next = on
        ? list.filter((w) => w.id !== scan.id)
        : [...list, entry(scan)];
      const r = await call({
        method: "PUT",
        body: JSON.stringify({ value: next }),
      });
      if (!r?.ok) return null;
      setList(next);
      return !on;
    },
    [list, call],
  );

  return {
    signedIn,
    watched: (id: string | null) => !!id && !!list?.some((w) => w.id === id),
    toggle,
    update,
  };
}

/** Saved /scan screens follow the account ("scan.saved"): pulled and merged on open,
 * pushed after every save, rename, default or delete. Signed out = this browser only. */
export function useScanSync(onMerged: () => void) {
  const { getToken } = useAdminSession();
  const merged = useRef(onMerged);
  merged.current = onMerged;
  useEffect(() => {
    let live = true;
    const call = async (init?: RequestInit) => {
      const token = await getToken();
      if (!token) return null;
      return fetch("/api/v1/me/store/scan.saved", { cache: "no-store", ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    };
    const put = (s: Store) => void call({ method: "PUT", body: JSON.stringify({ value: s }) }).catch(() => null);
    void call()
      .then((r) => (r?.ok ? (r.json() as Promise<{ value: Store | null }>) : null))
      .then((body) => {
        if (!live || !body) return;
        const m = mergeRemote(body.value);
        put(m);
        onScanStoreWrite(put);
        merged.current();
      })
      .catch(() => null);
    return () => {
      live = false;
      onScanStoreWrite(null);
    };
  }, [getToken]);
}
