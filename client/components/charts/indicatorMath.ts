export type IndicatorType = "SMA" | "EMA";

/** Simple moving average, real windowed mean -- `null` until `length` closes
 * are available (no fake partial-window averages). */
export function computeSMA(closes: number[], length: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i];
    if (i >= length) sum -= closes[i - length];
    out.push(i >= length - 1 ? sum / length : null);
  }
  return out;
}

/** Exponential moving average, standard formula (k = 2/(length+1)), seeded
 * with the simple average of the first `length` closes -- the conventional
 * seeding method, not a shortcut. */
export function computeEMA(closes: number[], length: number): (number | null)[] {
  const out: (number | null)[] = [];
  const k = 2 / (length + 1);
  let prev: number | null = null;
  for (let i = 0; i < closes.length; i++) {
    if (i < length - 1) {
      out.push(null);
      continue;
    }
    if (prev == null) {
      let seed = 0;
      for (let j = i - length + 1; j <= i; j++) seed += closes[j];
      prev = seed / length;
    } else {
      prev = closes[i] * k + prev * (1 - k);
    }
    out.push(prev);
  }
  return out;
}

export function computeIndicator(type: IndicatorType, length: number, closes: number[]): (number | null)[] {
  return type === "EMA" ? computeEMA(closes, length) : computeSMA(closes, length);
}
