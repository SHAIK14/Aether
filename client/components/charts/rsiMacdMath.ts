/** RSI (Wilder's smoothing, the original/standard method -- not a plain SMA
 * of gains/losses) and MACD (standard 3-EMA construction), computed
 * client-side off the same close-price series every chart already fetches. */

export function computeRSI(closes: number[], length: number): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= length) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= length; i++) {
    const change = closes[i] - closes[i - 1];
    if (change >= 0) avgGain += change;
    else avgLoss += -change;
  }
  avgGain /= length;
  avgLoss /= length;
  out[length] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = length + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const gain = change >= 0 ? change : 0;
    const loss = change < 0 ? -change : 0;
    avgGain = (avgGain * (length - 1) + gain) / length;
    avgLoss = (avgLoss * (length - 1) + loss) / length;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function ema(values: number[], length: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < length) return out;
  const k = 2 / (length + 1);
  let seed = 0;
  for (let i = 0; i < length; i++) seed += values[i];
  seed /= length;
  out[length - 1] = seed;
  let prev = seed;
  for (let i = length; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function computeMACD(
  closes: number[],
  fastLength: number,
  slowLength: number,
  signalLength: number
): { macd: (number | null)[]; signal: (number | null)[]; hist: (number | null)[] } {
  const fastEma = ema(closes, fastLength);
  const slowEma = ema(closes, slowLength);
  const macd: (number | null)[] = closes.map((_, i) => (fastEma[i] != null && slowEma[i] != null ? fastEma[i]! - slowEma[i]! : null));

  const macdValues = macd.filter((v): v is number => v != null);
  const firstMacdIdx = macd.findIndex((v) => v != null);
  const signalEma = ema(macdValues, signalLength);
  const signal: (number | null)[] = new Array(closes.length).fill(null);
  for (let i = 0; i < signalEma.length; i++) {
    if (signalEma[i] != null) signal[firstMacdIdx + i] = signalEma[i];
  }

  const hist: (number | null)[] = macd.map((v, i) => (v != null && signal[i] != null ? v - signal[i]! : null));
  return { macd, signal, hist };
}
