"use client";

import Link from "next/link";
import { STATUS_LABEL, useShariah } from "@/lib/shariah";

export function StockLink({
  symbol,
  className,
}: {
  symbol: string;
  className?: string;
}) {
  const { settings, ready, allowed, codeOf } = useShariah();
  // With the Shariah filter on, names that fail it stay reachable but are
  // visibly struck through wherever they appear.
  const blocked = settings.enabled && ready && !allowed(symbol);
  const code = blocked ? codeOf(symbol) : null;
  return (
    <Link
      href={`/stock/${encodeURIComponent(symbol)}`}
      className={`${className ?? "font-data font-semibold hover:underline"}${blocked ? " line-through opacity-50" : ""}`}
      title={blocked ? `Shariah: ${code ? STATUS_LABEL[code] : "Not screened"}` : undefined}
      onClick={(e) => e.stopPropagation()}
    >
      {symbol}
    </Link>
  );
}
