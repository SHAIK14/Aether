"use client";

/** Hover card for any stock name: 3-month sparkline, the key numbers (defined in the
 * data dictionary) and the latest story. Loaded once per symbol per page visit. */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { DATA_BY_KEY, formatValue } from "@/lib/dataDictionary";

type Preview = { points: Record<string, unknown> | null; closes: number[] };

const cache = new Map<string, Promise<Preview>>();

function load(symbol: string): Promise<Preview> {
  let p = cache.get(symbol);
  if (!p) {
    p = Promise.all([
      fetch(`/api/v1/stocks/${encodeURIComponent(symbol)}/data-points`)
        .then((r) =>
          r.ok
            ? (r.json() as Promise<{ points: Record<string, unknown> }>)
            : null,
        )
        .then((r) => r?.points ?? null)
        .catch(() => null),
      api
        .priceHistory(symbol, 63)
        .then((r) =>
          r.points.map((x) => parseFloat(x.close)).filter(Number.isFinite),
        )
        .catch(() => [] as number[]),
    ]).then(([points, closes]) => ({ points, closes }));
    cache.set(symbol, p);
  }
  return p;
}

const KEYS = [
  "change_pct",
  "chg_1m",
  "rs_rating",
  "pct_from_52w",
  "rvol",
  "market_cap_cr",
];

function Spark({ closes }: { closes: number[] }) {
  if (closes.length < 2) return null;
  const lo = Math.min(...closes);
  const hi = Math.max(...closes);
  const w = 240;
  const h = 44;
  const d = closes
    .map(
      (c, i) =>
        `${i ? "L" : "M"}${((i / (closes.length - 1)) * w).toFixed(1)},${(h - ((c - lo) / (hi - lo || 1)) * h).toFixed(1)}`,
    )
    .join(" ");
  const up = closes[closes.length - 1] >= closes[0];
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="block"
      aria-hidden
    >
      <path
        d={d}
        fill="none"
        strokeWidth="1.5"
        stroke="currentColor"
        className={up ? "text-up" : "text-down"}
      />
    </svg>
  );
}

export function StockPreview({ symbol, at }: { symbol: string; at: DOMRect }) {
  const [data, setData] = useState<Preview | null>(null);
  useEffect(() => {
    let live = true;
    void load(symbol).then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, [symbol]);

  const left = Math.min(at.left, window.innerWidth - 276);
  const below = at.bottom + 200 < window.innerHeight;
  const style = {
    left,
    ...(below
      ? { top: at.bottom + 6 }
      : { bottom: window.innerHeight - at.top + 6 }),
  };
  const p = data?.points;

  return createPortal(
    <div
      style={style}
      className="pointer-events-none fixed z-[90] w-[264px] rounded-lg border border-border bg-surface p-3 text-[12px] shadow-[var(--shadow-popover)]"
    >
      <div className="flex items-baseline gap-2">
        <span className="font-data font-semibold text-primary">{symbol}</span>
        <span className="min-w-0 truncate text-muted">
          {(p?.name as string) ?? ""}
        </span>
      </div>
      {p?.industry ? (
        <div className="truncate text-xs text-muted">{String(p.industry)}</div>
      ) : null}
      {!data ? (
        <div className="py-6 text-center text-xs text-muted">Loading…</div>
      ) : (
        <>
          <div className="my-2">
            <Spark closes={data.closes} />
            <div className="text-[10px] text-muted">Last 3 months</div>
          </div>
          {p && (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5">
              {KEYS.map((k) => {
                const def = DATA_BY_KEY[k];
                if (!def) return null;
                const v = p[k];
                const n = typeof v === "number" ? v : parseFloat(String(v));
                const tone =
                  def.tone && Number.isFinite(n)
                    ? n > 0
                      ? "text-up"
                      : n < 0
                        ? "text-down"
                        : ""
                    : "text-primary";
                return (
                  <div key={k} className="flex justify-between gap-2">
                    <dt className="truncate text-muted">{def.label}</dt>
                    <dd className={`font-data ${tone}`}>
                      {formatValue(def, v)}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          {p?.story ? (
            <div className="mt-2 line-clamp-2 border-t border-border pt-1.5 text-xs text-secondary">
              {String(p.story)}
            </div>
          ) : null}
        </>
      )}
    </div>,
    document.body,
  );
}
