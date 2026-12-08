"use client";

/** The chart workspace (docs/CHART_ENGINE.md). Aether is plugged into the engine
 * through useAetherPlugs. A scan hands its symbols over with ?list=handoff
 * (lib/chartEngine/handoff.ts). */

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createAetherMarketFeed } from "@/lib/chartEngine/aetherMarketFeed";
import { DepthPanel } from "@/lib/chartEngine/DepthPanel";
import { LiveHeatPanel } from "@/lib/chartEngine/LiveHeatPanel";
import { OptionsPanel } from "@/lib/chartEngine/OptionsPanel";
import { NewsTab } from "@/lib/newsEngine/NewsTab";
import { ConcallTab, ResultsTab, StoryTab, TriggersTab } from "@/lib/chartEngine/StockTabs";
import { aetherListSources } from "@/lib/chartEngine/listSources";
import { api } from "@/lib/api";
import { StatsTable } from "@/lib/chartEngine/StatsTable";
import { createAetherNotesFeed } from "@/lib/newsEngine/aetherNewsFeed";
import { ScriptAlertsCheck } from "@/lib/chartEngine/ScriptAlertsCheck";
import { PushControl } from "@/lib/chartEngine/PushControl";
import { RotationPanel } from "@/lib/chartEngine/RotationPanel";
import { ScreenerPanel } from "@/lib/chartEngine/ScreenerPanel";
import { Workspace, type WorkspaceTabContext } from "@/chart-engine";
import { readHandoff, type Handoff } from "@/lib/chartEngine/handoff";
import { useAetherPlugs } from "@/lib/chartEngine/useAetherPlugs";
import { useTheme } from "@/lib/theme";
import { useAdminSession } from "@/lib/useAdminSession";

export default function ChartPage() {
  const { mode, toggle } = useTheme();
  const plugs = useAetherPlugs({ live: true });
  const [boot, setBoot] = useState<{ symbol?: string; handoff: Handoff | null } | null>(null);
  const [pushOn, setPushOn] = useState(false);
  const { isAdmin } = useAdminSession();
  const marketFeed = useMemo(() => createAetherMarketFeed(), []);
  const notesFeed = useMemo(() => createAetherNotesFeed(), []);
  const listSources = useMemo(() => aetherListSources(), []);

  // URL and the handed-over list are browser state: read them after mount.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const handoff = q.get("list") === "handoff" ? readHandoff() : null;
    const symbol = q.get("symbol")?.trim().toUpperCase() || handoff?.start || undefined;
    setBoot({ symbol, handoff });
  }, []);

  if (!plugs || !boot) return <div style={{ height: "100vh", background: "var(--bg-page)" }} />;

  return (
    <div style={{ height: "100vh" }}>
      <Workspace
        {...plugs}
        marketFeed={marketFeed}
        notesFeed={notesFeed}
        bottomPanel={{ title: "Earnings stats", render: (sym) => <StatsTable symbol={sym} /> }}
        initialSymbol={boot.symbol}
        handoffList={boot.handoff}
        serverPush={pushOn}
        alertsFooter={
          <>
            <PushControl onState={setPushOn} />
            <ScriptAlertsCheck />
          </>
        }
        stockTabs={[
          { id: "story", label: "Story", content: (ctx) => <StoryTab ctx={ctx} /> },
          { id: "triggers", label: "Triggers", content: (ctx) => <TriggersTab ctx={ctx} /> },
          { id: "results", label: "Results", content: (ctx) => <ResultsTab ctx={ctx} /> },
          { id: "concall", label: "Concall", content: (ctx) => <ConcallTab ctx={ctx} /> },
          { id: "news", label: "News", content: (ctx) => <NewsTab ctx={ctx} /> },
        ]}
        listSources={listSources}
        addSources={[
          {
            label: "Today's shortlist",
            load: () => api.shortlist().then((r) => [...r.ready, ...r.moving, ...r.late].map((x) => x.symbol)),
          },
          { label: "Nifty 50", load: () => api.indexMembers("NIFTY50").then((r) => r.members.map((m) => m.symbol)) },
          { label: "Nifty India Defence", load: () => api.indexMembers("NIFTYINDIADEFENCE").then((r) => r.members.map((m) => m.symbol)) },
          { label: "Nifty IPO", load: () => api.indexMembers("NIFTYIPO").then((r) => r.members.map((m) => m.symbol)) },
        ]}
        sideTabs={[
          { id: "screener", label: "Screener", icon: "search", content: (ctx) => <ScreenerPanel ctx={ctx} /> },
          { id: "rotation", label: "Sector rotation", icon: "compare", content: (ctx) => <RotationPanel ctx={ctx} /> },
          { id: "options", label: "Options", icon: "chart", content: (ctx) => <OptionsPanel ctx={ctx} /> },
          ...(plugs.dataFeed.supportedIntervals.includes("1m") && isAdmin
            ? [
                { id: "heat", label: "Live heat", content: <LiveHeatPanel /> },
                { id: "depth", label: "Market depth", icon: "flash" as const, content: (ctx: WorkspaceTabContext) => <DepthPanel ctx={ctx} /> },
              ]
            : []),
        ]}
        toolbarEnd={
          <>
            <button
              type="button"
              onClick={toggle}
              title="Light / dark"
              style={{ height: 30, padding: "0 8px", border: 0, borderRadius: 6, background: "transparent", color: "inherit", cursor: "pointer" }}
            >
              {mode === "dark" ? "☀" : "☾"}
            </button>
            <Link href="/" style={{ padding: "0 8px", fontWeight: 650, color: "inherit", textDecoration: "none" }}>
              Aether
            </Link>
          </>
        }
      />
    </div>
  );
}
