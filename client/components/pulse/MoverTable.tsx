"use client";

import { motion } from "framer-motion";
import { changeColor, fmtPct, fmtVolume } from "@/lib/format";
import type { Mover } from "@/lib/api";

export function MoverTable({
  title,
  rows,
  delay = 0,
}: {
  title: string;
  rows: Mover[];
  delay?: number;
}) {
  return (
    <div className="flex flex-col">
      <h2 className="font-display mb-4 text-lg text-signal">{title}</h2>
      <div className="overflow-hidden rounded-lg border border-mist bg-stratum">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-mist text-left text-xs text-frost">
              <th className="px-3 py-2 w-10">#</th>
              <th className="px-3 py-2">Symbol</th>
              <th className="px-3 py-2 text-right">Chg</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">Vol</th>
              <th className="hidden px-3 py-2 md:table-cell">Sector</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <motion.tr
                key={row.symbol}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: delay + i * 0.02, duration: 0.25 }}
                className="border-b border-mist/50 transition-colors hover:bg-mist/30"
              >
                <td className="px-3 py-2.5 font-data text-xs text-frost">{row.rank}</td>
                <td className="px-3 py-2.5">
                  <div className="font-data font-medium text-signal">{row.symbol}</div>
                  <div className="truncate text-xs text-frost max-w-[180px]">{row.name}</div>
                </td>
                <td className={`px-3 py-2.5 text-right font-data border-l-2 ${changeColor(row.change_pct)}`}
                  style={{ borderLeftColor: parseFloat(row.change_pct) >= 0 ? "var(--aurora)" : "var(--ember)" }}
                >
                  {fmtPct(row.change_pct)}
                </td>
                <td className="hidden px-3 py-2.5 text-right font-data text-frost sm:table-cell">
                  {fmtVolume(row.volume)}
                </td>
                <td className="hidden px-3 py-2.5 md:table-cell">
                  {row.sector && (
                    <span className="rounded bg-mist px-2 py-0.5 text-xs text-frost">{row.sector}</span>
                  )}
                </td>
              </motion.tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-mist bg-stratum px-5 py-4">
      <div className="font-data text-2xl text-signal">{value}</div>
      <div className="font-display mt-1 text-sm text-frost">{label}</div>
    </div>
  );
}
