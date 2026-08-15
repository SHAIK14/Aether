/** Turnover / RVol / Up-Down-volume-ratio readouts, and Bull Snort candle
 * detection (Oliver Kell's concept: an up-day candle on outsized volume,
 * closing near its high). All computed off the same OHLCV series already
 * fetched for the chart -- no new data source. */

export type VolumeStatsPoint = { close: number; high: number; low: number; volume: number };

export type VolumeStats = {
  avgTurnoverCr: number | null;
  rvolPct: number | null;
  udRatio: number | null;
};

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function computeVolumeStats(
  points: VolumeStatsPoint[],
  { turnoverPeriod, turnoverMethod, rvolLookback, udLookback }: { turnoverPeriod: number; turnoverMethod: "SMA" | "VWAP"; rvolLookback: number; udLookback: number }
): VolumeStats {
  if (points.length === 0) return { avgTurnoverCr: null, rvolPct: null, udRatio: null };

  const turnoverWindow = points.slice(-turnoverPeriod);
  let avgTurnoverCr: number | null = null;
  if (turnoverWindow.length > 0) {
    if (turnoverMethod === "SMA") {
      avgTurnoverCr = mean(turnoverWindow.map((p) => (p.volume * p.close) / 1e7));
    } else {
      const totalVolume = turnoverWindow.reduce((a, p) => a + p.volume, 0);
      const vwap = totalVolume > 0 ? turnoverWindow.reduce((a, p) => a + p.volume * p.close, 0) / totalVolume : null;
      avgTurnoverCr = vwap != null ? (vwap * mean(turnoverWindow.map((p) => p.volume))) / 1e7 : null;
    }
  }

  let rvolPct: number | null = null;
  if (points.length > 1) {
    const prior = points.slice(-(rvolLookback + 1), -1);
    if (prior.length > 0) {
      const avgVol = mean(prior.map((p) => p.volume));
      const today = points[points.length - 1].volume;
      rvolPct = avgVol > 0 ? (today / avgVol) * 100 : null;
    }
  }

  let udRatio: number | null = null;
  const udWindow = points.slice(-udLookback);
  if (udWindow.length > 1) {
    let upVol = 0;
    let downVol = 0;
    for (let i = 1; i < udWindow.length; i++) {
      if (udWindow[i].close >= udWindow[i - 1].close) upVol += udWindow[i].volume;
      else downVol += udWindow[i].volume;
    }
    udRatio = downVol > 0 ? upVol / downVol : null;
  }

  return { avgTurnoverCr, rvolPct, udRatio };
}

export function findBullSnorts(
  points: VolumeStatsPoint[],
  { bullSnortVolMaLength, snortVolumeMultiple, closingRangePct }: { bullSnortVolMaLength: number; snortVolumeMultiple: number; closingRangePct: number }
): boolean[] {
  const result: boolean[] = new Array(points.length).fill(false);
  const window: number[] = [];
  let windowSum = 0;
  const topThreshold = 1 - closingRangePct / 100;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    window.push(p.volume);
    windowSum += p.volume;
    if (window.length > bullSnortVolMaLength) windowSum -= window.shift()!;
    if (i === 0) continue;
    const volMa = windowSum / window.length;
    const isUp = p.close > points[i - 1].close;
    const range = p.high - p.low;
    const closingPos = range > 0 ? (p.close - p.low) / range : 1;
    result[i] = isUp && p.volume >= volMa * snortVolumeMultiple && closingPos >= topThreshold;
  }
  return result;
}
