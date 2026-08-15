/** Simplified relative-return line vs a benchmark index: rolling N-session
 * stock return minus benchmark return, reusing the RS Line endpoint's
 * `ratio` field (stock adj-close / index close) -- a rising ratio over N
 * sessions is mathematically the stock outperforming the benchmark over
 * that window, so this needs no separate return calculation.
 *
 * This is NOT risk-adjusted CAPM alpha -- real beta IS computed below
 * (computeBeta), but there's still no risk-free-rate source ingested in
 * this app, which real CAPM alpha also needs (expected return = rf + beta *
 * (benchmark return - rf)). That's the one remaining blocker.
 */

export type AlphaInput = { date: string; ratio: number };

export function computeAlpha(points: AlphaInput[], period: number): { date: string; value: number }[] {
  const out: { date: string; value: number }[] = [];
  for (let i = period; i < points.length; i++) {
    const now = points[i].ratio;
    const then = points[i - period].ratio;
    if (then === 0) continue;
    out.push({ date: points[i].date, value: (now / then - 1) * 100 });
  }
  return out;
}

/** Beta: covariance of daily stock returns with daily benchmark returns,
 * divided by variance of benchmark returns -- the standard definition, real
 * math over the same stock_close/index_close series the RS Line endpoint
 * already returns (no extra fetch). This IS real beta; it's the risk-free
 * rate that's still missing for full CAPM alpha (expected return = rf +
 * beta * (benchmark return - rf)), not beta itself. */
export function computeBeta(stockCloses: number[], indexCloses: number[]): number | null {
  const n = Math.min(stockCloses.length, indexCloses.length);
  if (n < 3) return null;
  const stockReturns: number[] = [];
  const indexReturns: number[] = [];
  for (let i = 1; i < n; i++) {
    if (stockCloses[i - 1] === 0 || indexCloses[i - 1] === 0) continue;
    stockReturns.push(stockCloses[i] / stockCloses[i - 1] - 1);
    indexReturns.push(indexCloses[i] / indexCloses[i - 1] - 1);
  }
  if (stockReturns.length < 2) return null;
  const meanS = stockReturns.reduce((a, b) => a + b, 0) / stockReturns.length;
  const meanI = indexReturns.reduce((a, b) => a + b, 0) / indexReturns.length;
  let cov = 0;
  let varI = 0;
  for (let i = 0; i < stockReturns.length; i++) {
    cov += (stockReturns[i] - meanS) * (indexReturns[i] - meanI);
    varI += (indexReturns[i] - meanI) ** 2;
  }
  cov /= stockReturns.length;
  varI /= stockReturns.length;
  return varI === 0 ? null : cov / varI;
}

/** A value is a "peak" if it's the highest (positive) value in the trailing
 * `window` bars -- backward-looking only, so it never repaints. */
export function findPeaks(values: number[], window: number): boolean[] {
  const result: boolean[] = new Array(values.length).fill(false);
  for (let i = 0; i < values.length; i++) {
    if (values[i] <= 0) continue;
    const start = Math.max(0, i - window + 1);
    let isMax = true;
    for (let j = start; j < i; j++) {
      if (values[j] >= values[i]) {
        isMax = false;
        break;
      }
    }
    result[i] = isMax;
  }
  return result;
}
