"use client";

/** Under the charts, like TradingView: date ranges, go to date, clock, and the
 * % / log / auto scale switches. */

import { useEffect, useState } from "react";
import type { ScaleMode } from "../types";
import s from "./workspace.module.css";

/** Range → interval to switch to (when the feed can serve it) and how far back to show. */
export const RANGES: { label: string; interval: string; fallback: string; days: number | "ytd" | "all" }[] = [
  { label: "1D", interval: "1m", fallback: "1D", days: 1 },
  { label: "5D", interval: "5m", fallback: "1D", days: 5 },
  { label: "1M", interval: "30m", fallback: "1D", days: 31 },
  { label: "3M", interval: "1h", fallback: "1D", days: 92 },
  { label: "6M", interval: "1D", fallback: "1D", days: 183 },
  { label: "YTD", interval: "1D", fallback: "1D", days: "ytd" },
  { label: "1Y", interval: "1D", fallback: "1D", days: 365 },
  { label: "5Y", interval: "1W", fallback: "1W", days: 5 * 365 },
  { label: "All", interval: "1M", fallback: "1M", days: "all" },
];

export function BottomBar({
  scaleMode,
  onScaleMode,
  onAutoScale,
  onRange,
  onGoTo,
  timeZoneLabel = "IST",
  timeZone = "Asia/Kolkata",
}: {
  scaleMode: ScaleMode;
  onScaleMode(mode: ScaleMode): void;
  onAutoScale(): void;
  onRange(range: (typeof RANGES)[number]): void;
  onGoTo(date: string): void;
  timeZoneLabel?: string;
  timeZone?: string;
}) {
  const [now, setNow] = useState<Date | null>(null);
  const [goto, setGoto] = useState(false);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const toggleMode = (m: ScaleMode) => onScaleMode(scaleMode === m ? "linear" : m);

  return (
    <div className={s.bottomBar}>
      {RANGES.map((r) => (
        <button key={r.label} type="button" className={s.btn} title={`Show ${r.label}`} onClick={() => onRange(r)}>
          {r.label}
        </button>
      ))}
      <span className={s.sep} />
      {goto ? (
        <input
          type="date"
          autoFocus
          className={s.input}
          style={{ height: 24, fontSize: 12 }}
          onKeyDown={(e) => e.key === "Escape" && setGoto(false)}
          onBlur={() => setGoto(false)}
          onChange={(e) => {
            if (e.target.value) {
              onGoTo(e.target.value);
              setGoto(false);
            }
          }}
          aria-label="Go to date"
        />
      ) : (
        <button type="button" className={s.btn} title="Go to date" onClick={() => setGoto(true)}>
          Go to…
        </button>
      )}
      <span style={{ flex: 1 }} />
      <span className={s.clock}>
        {now ? now.toLocaleTimeString("en-IN", { timeZone, hour12: false }) : ""} {timeZoneLabel}
      </span>
      <span className={s.sep} />
      <button type="button" className={`${s.btn} ${scaleMode === "percent" ? s.btnOn : ""}`} title="Percent scale" onClick={() => toggleMode("percent")}>
        %
      </button>
      <button type="button" className={`${s.btn} ${scaleMode === "log" ? s.btnOn : ""}`} title="Logarithmic scale" onClick={() => toggleMode("log")}>
        log
      </button>
      <button type="button" className={s.btn} title="Auto-fit the price scale" onClick={onAutoScale}>
        auto
      </button>
    </div>
  );
}
