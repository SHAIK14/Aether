"use client";

/** Aether's plugs for the chart engine, built once per page: prices (live for the admin
 * when asked and configured), "why it moved" context, per-user storage, and the theme. */

import { useAuth } from "@clerk/nextjs";
import { useEffect, useMemo, useState } from "react";
import type { ContextFeed, DataFeed, EngineTheme, InsightFeed, Storage } from "@/chart-engine";
import { useTheme } from "@/lib/theme";
import { useAdminSession } from "@/lib/useAdminSession";
import { createAetherContextFeed } from "./aetherContextFeed";
import { createAetherDataFeed } from "./aetherDataFeed";
import { createAetherInsightFeed } from "./aetherInsightFeed";
import { createAetherStorage } from "./aetherStorage";
import { aetherEngineTheme } from "./aetherTheme";

export interface AetherPlugs {
  dataFeed: DataFeed;
  contextFeed: ContextFeed;
  insightFeed: InsightFeed;
  storage: Storage;
  theme: EngineTheme;
}

/** Returns null until auth, admin status and CSS tokens are known (avoids rebuilding engines). */
export function useAetherPlugs({ live = false }: { live?: boolean } = {}): AetherPlugs | null {
  const { mode } = useTheme();
  const { isLoaded, isSignedIn } = useAuth();
  const { getToken, isAdmin, isCheckingAdmin } = useAdminSession();
  const [theme, setTheme] = useState<EngineTheme | null>(null);
  const [liveReady, setLiveReady] = useState<boolean | null>(live ? null : false);

  useEffect(() => setTheme(aetherEngineTheme()), [mode]);

  // Live only for the admin, and only when the server has broker keys.
  useEffect(() => {
    if (!live) return;
    if (isCheckingAdmin) return;
    if (!isAdmin) {
      setLiveReady(false);
      return;
    }
    let on = true;
    void getToken()
      .then((token) => fetch("/api/v1/live/status", { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: "no-store" }))
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { configured?: boolean } | null) => on && setLiveReady(Boolean(s?.configured)))
      .catch(() => on && setLiveReady(false));
    return () => {
      on = false;
    };
  }, [live, isAdmin, isCheckingAdmin, getToken]);

  const dataFeed = useMemo(() => (liveReady == null ? null : createAetherDataFeed({ getToken, live: liveReady })), [getToken, liveReady]);
  useEffect(() => () => dataFeed?.dispose(), [dataFeed]);
  const contextFeed = useMemo(() => createAetherContextFeed(), []);
  const insightFeed = useMemo(() => createAetherInsightFeed(), []);
  const storage = useMemo(() => (isLoaded ? createAetherStorage(isSignedIn ? getToken : undefined) : null), [isLoaded, isSignedIn, getToken]);

  return useMemo(
    () => (dataFeed && storage && theme && !isCheckingAdmin ? { dataFeed, contextFeed, insightFeed, storage, theme } : null),
    [dataFeed, contextFeed, insightFeed, storage, theme, isCheckingAdmin]
  );
}
