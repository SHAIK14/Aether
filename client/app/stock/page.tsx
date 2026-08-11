"use client";

import { AppShell } from "@/components/shell/AppShell";
import { TickerJump } from "@/components/stock/TickerJump";

export default function StockIndexPage() {
  return (
    <AppShell dense>
      <div className="mx-auto max-w-lg py-10">
        <h1 className="text-xl font-semibold tracking-tight">Stock</h1>
        <p className="mt-1 text-[13px] text-muted">
          NSE name only. BSE-only codes (e.g. Cosmo Ferrites 523100) are not in this universe.
        </p>
        <div className="mt-4">
          <TickerJump />
        </div>
      </div>
    </AppShell>
  );
}
