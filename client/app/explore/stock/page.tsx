"use client";

import { AppShell } from "@/components/shell/AppShell";
import { ExploreTabs } from "@/components/explore/ExploreTabs";
import { TickerJump } from "@/components/stock/TickerJump";

export default function ExploreStockPage() {
  return (
    <AppShell dense>
      <ExploreTabs />
      <div className="mx-auto max-w-lg py-6">
        <p className="text-[13px] text-muted">
          Jump to one NSE name. BSE-only codes are not in this universe.
        </p>
        <div className="mt-4">
          <TickerJump />
        </div>
      </div>
    </AppShell>
  );
}
