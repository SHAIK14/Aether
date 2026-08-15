"use client";

import type { Corner, PocketPivotVolumeConfig, TableSize } from "@/components/charts/indicatorInstances";
import type { VolumeStats } from "@/components/charts/volumeStats";

const CORNER_CLASS: Record<Corner, string> = {
  "top-left": "left-1 top-1",
  "top-center": "left-1/2 top-1 -translate-x-1/2",
  "top-right": "right-1 top-1",
  "middle-left": "left-1 top-1/2 -translate-y-1/2",
  "middle-center": "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
  "middle-right": "right-1 top-1/2 -translate-y-1/2",
  "bottom-left": "left-1 bottom-1",
  "bottom-center": "left-1/2 bottom-1 -translate-x-1/2",
  "bottom-right": "right-1 bottom-1",
};

const SIZE_TEXT: Record<TableSize, string> = {
  tiny: "text-[9px]",
  small: "text-[10px]",
  normal: "text-[11px]",
};

function fmtTurnover(crores: number | null, units: "Crores" | "Millions"): string {
  if (crores == null) return "—";
  if (units === "Millions") {
    const m = crores * 10;
    return `${m < 1 ? m.toFixed(2) : m.toFixed(1)} M`;
  }
  return `${crores < 1 ? crores.toFixed(2) : crores.toFixed(1)} Cr`;
}

/** Small pill badges near the volume pane -- avg turnover, relative volume,
 * up/down volume ratio -- matching the reference script's stat readout
 * (minus 1-minute Liquidity, which needs 1-minute bars this app doesn't
 * have; EOD-only, so that field is omitted rather than faked). */
export function VolumeStatsBadges({ config, stats }: { config: PocketPivotVolumeConfig; stats: VolumeStats }) {
  if (!config.showTable) return null;
  const items: string[] = [];
  if (config.showAvgVolume) items.push(`Avg${config.turnoverMethod === "VWAP" ? "VWAP" : ""}₹Vol: ${fmtTurnover(stats.avgTurnoverCr, config.avgVolumeUnits)}`);
  if (config.showRvol) items.push(`RVol: ${stats.rvolPct != null ? `${stats.rvolPct.toFixed(0)}%` : "—"}`);
  if (config.showUdRatio) items.push(`U/D: ${stats.udRatio != null ? stats.udRatio.toFixed(2) : "—"}`);
  if (items.length === 0) return null;

  return (
    <div
      className={`pointer-events-none absolute z-10 flex flex-wrap gap-1 ${CORNER_CLASS[config.tablePosition]}`}
    >
      {items.map((t) => (
        <span
          key={t}
          className={`rounded bg-surface/85 px-1.5 py-0.5 font-data text-muted backdrop-blur-sm ${SIZE_TEXT[config.tableSize]}`}
        >
          {t}
        </span>
      ))}
    </div>
  );
}
