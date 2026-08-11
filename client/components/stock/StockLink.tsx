"use client";

import Link from "next/link";

export function StockLink({
  symbol,
  className,
}: {
  symbol: string;
  className?: string;
}) {
  return (
    <Link
      href={`/stock/${encodeURIComponent(symbol)}`}
      className={className ?? "font-data font-semibold hover:underline"}
      onClick={(e) => e.stopPropagation()}
    >
      {symbol}
    </Link>
  );
}
