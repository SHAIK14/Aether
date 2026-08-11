"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import type { SectorRow } from "@/lib/api";
import { changeColor, fmtPct, heatBg } from "@/lib/format";

export function SectorList({ sectors, maxAbs }: { sectors: SectorRow[]; maxAbs: number }) {
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      {sectors.map((s, i) => {
        const pct = parseFloat(s.avg_change_pct);
        const width = Math.max(4, (Math.abs(pct) / maxAbs) * 100);
        const open = expanded === s.sector;

        return (
          <motion.div
            key={s.sector}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.03 }}
            className="rounded-lg border border-mist bg-stratum p-4"
          >
            <button
              type="button"
              onClick={() => setExpanded(open ? null : s.sector)}
              className="w-full text-left"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="w-36 font-medium text-signal">{s.sector}</span>
                <span className={`font-data text-sm ${changeColor(s.avg_change_pct)}`}>
                  {fmtPct(s.avg_change_pct)}
                </span>
                <span className="hidden font-data text-xs text-frost sm:inline">
                  <span className="text-aurora">{s.advancers}↑</span>
                  {" · "}
                  <span className="text-ember">{s.decliners}↓</span>
                </span>
              </div>
              <div className="h-7 overflow-hidden rounded bg-mist">
                <motion.div
                  className="h-full rounded"
                  style={{ backgroundColor: heatBg(pct), width: `${width}%` }}
                  layout
                  transition={{ type: "spring", stiffness: 120, damping: 20 }}
                />
              </div>
            </button>
            {open && s.top_stocks.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-mist pt-3 sm:grid-cols-5">
                {s.top_stocks.map((t) => (
                  <div key={t.symbol} className="font-data text-xs">
                    <span className="text-signal">{t.symbol}</span>
                    <span className={`ml-2 ${changeColor(t.change_pct)}`}>{fmtPct(t.change_pct)}</span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        );
      })}
    </div>
  );
}
