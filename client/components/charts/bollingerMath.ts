/** Bollinger Bands: SMA(length) midline +/- (stdDevMultiplier * population
 * stddev over the same window) -- the standard convention, computed
 * client-side off the same close series every chart already fetches. */

export function computeBollinger(
  closes: number[],
  length: number,
  stdDevMultiplier: number
): { upper: (number | null)[]; mid: (number | null)[]; lower: (number | null)[] } {
  const upper: (number | null)[] = new Array(closes.length).fill(null);
  const mid: (number | null)[] = new Array(closes.length).fill(null);
  const lower: (number | null)[] = new Array(closes.length).fill(null);

  for (let i = length - 1; i < closes.length; i++) {
    const window = closes.slice(i - length + 1, i + 1);
    const mean = window.reduce((a, b) => a + b, 0) / length;
    const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / length;
    const stddev = Math.sqrt(variance);
    mid[i] = mean;
    upper[i] = mean + stdDevMultiplier * stddev;
    lower[i] = mean - stdDevMultiplier * stddev;
  }
  return { upper, mid, lower };
}
