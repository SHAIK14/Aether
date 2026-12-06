"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { StockPreview } from "@/components/stock/StockPreview";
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
  // Hover preview after a short pause, so sweeping the mouse across a table stays quiet.
  const [at, setAt] = useState<DOMRect | null>(null);
  const timer = useRef<number | null>(null);
  const enter = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const el = e.currentTarget;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => setAt(el.getBoundingClientRect()),
      450,
    );
  };
  const leave = () => {
    if (timer.current) window.clearTimeout(timer.current);
    setAt(null);
  };
  return (
    <>
      <Link
        href={`/stock/${encodeURIComponent(symbol)}`}
        className={`${className ?? "font-data font-semibold hover:underline"}${blocked ? " line-through opacity-50" : ""}`}
        title={blocked ? `Shariah: ${code ? STATUS_LABEL[code] : "Not screened"}` : undefined}
        onClick={(e) => {
          e.stopPropagation();
          leave();
        }}
        onMouseEnter={enter}
        onMouseLeave={leave}
      >
        {symbol}
      </Link>
      {at && <StockPreview symbol={symbol} at={at} />}
    </>
  );
}
