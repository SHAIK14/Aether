import { CHART_COLOR_PRESETS } from "@/components/charts/chartTheme";

/** Port of the "Simple Volume with Pocket Pivots" scheme: strip the volume
 * histogram down to a handful of actionable bar types (the rest is "noise"):
 *   - PPV (blue)  -- an up-day whose volume beats every down-day in the last
 *     `ppLookback` trading sessions (Kacher & Morales). Mirrors the backend's
 *     own `pocket_pivot` definition (daily_metrics_service.py's
 *     `_pocket_pivot`, fixed at a 10-session window) so the two stay
 *     consistent, but recomputes client-side off the already-fetched OHLCV
 *     series -- the backend flag is a fixed 10-session window, and this
 *     indicator's "Pocket Pivot Lookback" setting needs 5/10/20 to actually
 *     do something.
 *   - Power (configurable colors) -- volume at or above an absolute share-
 *     count threshold, split into up-day/down-day, each independently
 *     toggleable. Unlike RGV/RRV (relative to a trailing average), this is a
 *     flat threshold -- "did today move a lot of actual shares," not "more
 *     than usual."
 *   - RGV (green) -- up-day volume above its trailing moving average.
 *   - RRV (red)   -- down-day volume above its trailing moving average.
 *   - Dry (orange) -- volume has fallen to a small fraction of its trailing
 *     average (a "dried up" base, per the indicator's low-volume flag).
 * Everything else renders as plain grey -- below-average volume is exactly
 * the "nothing interesting happened" case this scheme is designed to mute.
 */

export type VolumeCategory = "ppv" | "power" | "rgv" | "rrv" | "dry" | "noise";

export type VolumeClassificationConfig = {
  volMaLength: number;
  lowVolFraction: number;
  powerVolumeThreshold: number;
  showPowerVolume: boolean;
  showPowerVolumeDownDays: boolean;
};

/** Same definition as the backend's `_pocket_pivot` (daily_metrics_service.py),
 * parameterized by lookback instead of a fixed 10-session window: today is an
 * up day, and its volume exceeds every down day's volume in the trailing
 * `lookback` sessions (today excluded). No down days in the window (or not
 * enough history yet) means "undefined," not a pivot. */
export function computePocketPivots(points: { close: number; volume: number }[], lookback: number): boolean[] {
  const result: boolean[] = new Array(points.length).fill(false);
  for (let i = lookback + 1; i < points.length; i++) {
    if (points[i].close - points[i - 1].close <= 0) continue;
    let maxDownVol = 0;
    let hasDownDay = false;
    for (let j = i - lookback; j < i; j++) {
      if (points[j].close - points[j - 1].close < 0) {
        hasDownDay = true;
        if (points[j].volume > maxDownVol) maxDownVol = points[j].volume;
      }
    }
    if (hasDownDay && points[i].volume > maxDownVol) result[i] = true;
  }
  return result;
}

export function classifyVolume(
  points: { close: number; volume: number; pocketPivot: boolean }[],
  { volMaLength, lowVolFraction, powerVolumeThreshold, showPowerVolume, showPowerVolumeDownDays }: VolumeClassificationConfig
): VolumeCategory[] {
  const categories: VolumeCategory[] = [];
  let windowSum = 0;
  const window: number[] = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    window.push(p.volume);
    windowSum += p.volume;
    if (window.length > volMaLength) {
      windowSum -= window.shift()!;
    }
    const volMa = windowSum / window.length;
    const isUp = i === 0 ? true : p.close >= points[i - 1].close;

    if (p.pocketPivot) {
      categories.push("ppv");
    } else if (isUp && showPowerVolume && p.volume >= powerVolumeThreshold) {
      categories.push("power");
    } else if (!isUp && showPowerVolumeDownDays && p.volume >= powerVolumeThreshold) {
      categories.push("power");
    } else if (!isUp && p.volume > volMa) {
      categories.push("rrv");
    } else if (isUp && p.volume > volMa) {
      categories.push("rgv");
    } else if (p.volume < volMa * lowVolFraction) {
      categories.push("dry");
    } else {
      categories.push("noise");
    }
  }
  return categories;
}

export const VOLUME_CATEGORY_COLORS: Record<VolumeCategory, string> = {
  ppv: CHART_COLOR_PRESETS.blue,
  power: CHART_COLOR_PRESETS.teal,
  rgv: CHART_COLOR_PRESETS.green,
  rrv: CHART_COLOR_PRESETS.red,
  dry: CHART_COLOR_PRESETS.amber,
  noise: CHART_COLOR_PRESETS.slate,
};
