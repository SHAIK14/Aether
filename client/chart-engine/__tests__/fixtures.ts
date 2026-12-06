import type { Bar } from "../types";

/** Deterministic daily bars: a trend with waves, so every indicator has work to do. */
export function makeBars(n: number, start = Date.UTC(2020, 0, 1) / 1000, step = 86_400): Bar[] {
  const out: Bar[] = [];
  let price = 100;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const drift = Math.sin(i / 25) * 0.6 + 0.05;
    const open = price;
    const close = Math.max(1, open * (1 + (drift + (rnd() - 0.5) * 2) / 100));
    const high = Math.max(open, close) * (1 + rnd() / 100);
    const low = Math.min(open, close) * (1 - rnd() / 100);
    out.push({ time: start + i * step, open, high, low, close, volume: Math.round(1e5 + rnd() * 9e5) });
    price = close;
  }
  return out;
}
