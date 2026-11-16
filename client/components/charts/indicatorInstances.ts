/** Per-indicator instances, TradingView-style: each has its own visibility
 * toggle and its own settings object, editable from a modal launched off the
 * chart's legend row (name + inline summary + hover eye/gear/trash icons) --
 * not one flat global settings page. See docs/FEATURES.md for the reference
 * screenshots this is built from (VCPSwing / Simple Volume / OutperformX). */

import { CHART_COLOR_PRESETS } from "@/components/charts/chartTheme";

export type Corner =
  | "top-left"
  | "top-center"
  | "top-right"
  | "middle-left"
  | "middle-center"
  | "middle-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";
export type TableSize = "tiny" | "small" | "normal";

export type PocketPivotVolumeConfig = {
  ppLookback: 5 | 10 | 20;
  volMaLength: number;
  rvolLookback: number;
  udLookback: number;
  lowVolFraction: number;
  powerVolumeThreshold: number;
  showPowerVolume: boolean;
  showPowerVolumeDownDays: boolean;
  paintPriceBars: boolean;
  paintPocketPivot: boolean;
  paintHve: boolean;
  paintHvy: boolean;
  paintHvq: boolean;
  paintPower: boolean;
  paintDry: boolean;
  colorPocketPivot: string;
  colorDry: string;
  colorHighUp: string;
  colorHighDown: string;
  colorPowerUp: string;
  colorPowerDown: string;
  colorHve: string;
  colorHvy: string;
  colorHvq: string;
  showTable: boolean;
  tablePosition: Corner;
  tableSize: TableSize;
  turnoverPeriod: number;
  turnoverMethod: "SMA" | "VWAP";
  avgVolumeUnits: "Crores" | "Millions";
  showAvgVolume: boolean;
  showUdRatio: boolean;
  showRvol: boolean;
  /** Oliver Kell "Bull Snort": an up-day candle with volume >= snortVolumeMultiple
   * times its trailing bullSnortVolMaLength-session average volume, closing in
   * the top closingRangePct of its own high-low range, above the previous close. */
  showBullSnort: boolean;
  bullSnortVolMaLength: number;
  snortVolumeMultiple: number;
  closingRangePct: number;
  colorBullSnort: string;
};

export type AlphaConfig = {
  benchmark: string;
  period: number;
  shortPeakWindow: number;
  longPeakWindow: number;
  showShortPeaks: boolean;
  showLongPeaks: boolean;
  showThresholdLine: boolean;
  thresholdWindow: number;
  positiveColor: string;
  negativeColor: string;
  shortPeakColor: string;
  longPeakColor: string;
};

export type EpsTableConfig = {
  quarters: number;
  compare: "QoQ" | "YoY" | "Both";
  position: Corner;
  size: TableSize;
};

export type RsiConfig = {
  length: number;
  overboughtLevel: number;
  oversoldLevel: number;
  showLevels: boolean;
  lineColor: string;
  overboughtColor: string;
  oversoldColor: string;
};

export type MacdConfig = {
  fastLength: number;
  slowLength: number;
  signalLength: number;
  macdColor: string;
  signalColor: string;
  histUpColor: string;
  histDownColor: string;
  showHistogram: boolean;
  showSignal: boolean;
};

export type BollingerConfig = {
  length: number;
  stdDevMultiplier: number;
  showMid: boolean;
  upperColor: string;
  midColor: string;
  lowerColor: string;
};

export type IndicatorType = "pocketPivotVolume" | "alphaOutperform" | "epsTable" | "rsi" | "macd" | "bollinger";

/** Indicators that need their own chart sub-pane (below price/volume) --
 * their pane index is allocated dynamically in display order (see
 * paneIndexFor in ChartTile.tsx/PriceChart.tsx) since more than one can be
 * visible at once. `epsTable` is a floating overlay div, not a pane;
 * `pocketPivotVolume` always uses the fixed volume pane (index 1);
 * `bollinger` draws directly on the price pane (index 0), not its own pane. */
export const PANE_INDICATOR_TYPES: IndicatorType[] = ["alphaOutperform", "rsi", "macd"];

export type IndicatorConfigFor<T extends IndicatorType> = T extends "pocketPivotVolume"
  ? PocketPivotVolumeConfig
  : T extends "alphaOutperform"
    ? AlphaConfig
    : T extends "rsi"
      ? RsiConfig
      : T extends "macd"
        ? MacdConfig
        : T extends "bollinger"
          ? BollingerConfig
          : EpsTableConfig;

export type IndicatorInstance =
  | { id: string; type: "pocketPivotVolume"; visible: boolean; config: PocketPivotVolumeConfig }
  | { id: string; type: "bollinger"; visible: boolean; config: BollingerConfig }
  | { id: string; type: "alphaOutperform"; visible: boolean; config: AlphaConfig }
  | { id: string; type: "epsTable"; visible: boolean; config: EpsTableConfig }
  | { id: string; type: "rsi"; visible: boolean; config: RsiConfig }
  | { id: string; type: "macd"; visible: boolean; config: MacdConfig };

export const INDICATOR_LABELS: Record<IndicatorType, string> = {
  pocketPivotVolume: "Simple Volume w/ Pocket Pivots",
  alphaOutperform: "OutperformX Alpha",
  epsTable: "EPS & Revenue Table",
  rsi: "RSI",
  macd: "MACD",
  bollinger: "Bollinger Bands",
};

export const DEFAULT_POCKET_PIVOT_VOLUME_CONFIG: PocketPivotVolumeConfig = {
  ppLookback: 10,
  volMaLength: 50,
  rvolLookback: 20,
  udLookback: 20,
  lowVolFraction: 0.2,
  powerVolumeThreshold: 500000,
  showPowerVolume: false,
  showPowerVolumeDownDays: false,
  paintPriceBars: false,
  paintPocketPivot: true,
  paintHve: true,
  paintHvy: true,
  paintHvq: true,
  paintPower: false,
  paintDry: false,
  colorPocketPivot: CHART_COLOR_PRESETS.blue,
  colorDry: CHART_COLOR_PRESETS.amber,
  colorHighUp: CHART_COLOR_PRESETS.green,
  colorHighDown: CHART_COLOR_PRESETS.red,
  colorPowerUp: CHART_COLOR_PRESETS.teal,
  colorPowerDown: CHART_COLOR_PRESETS.orange,
  colorHve: CHART_COLOR_PRESETS.blue,
  colorHvy: CHART_COLOR_PRESETS.violet,
  colorHvq: CHART_COLOR_PRESETS.cyan,
  showTable: false,
  tablePosition: "bottom-right",
  tableSize: "small",
  turnoverPeriod: 50,
  turnoverMethod: "SMA",
  avgVolumeUnits: "Crores",
  showAvgVolume: true,
  showUdRatio: true,
  showRvol: true,
  showBullSnort: true,
  bullSnortVolMaLength: 50,
  snortVolumeMultiple: 3,
  closingRangePct: 35,
  colorBullSnort: CHART_COLOR_PRESETS.pink,
};

export const DEFAULT_ALPHA_CONFIG: AlphaConfig = {
  benchmark: "NIFTY500",
  period: 21,
  shortPeakWindow: 21,
  longPeakWindow: 252,
  showShortPeaks: true,
  showLongPeaks: true,
  showThresholdLine: true,
  thresholdWindow: 252,
  positiveColor: CHART_COLOR_PRESETS.green,
  negativeColor: CHART_COLOR_PRESETS.red,
  shortPeakColor: CHART_COLOR_PRESETS.amber,
  longPeakColor: CHART_COLOR_PRESETS.cyan,
};

export const DEFAULT_EPS_TABLE_CONFIG: EpsTableConfig = {
  quarters: 5,
  compare: "Both",
  position: "top-left",
  size: "small",
};

export const DEFAULT_RSI_CONFIG: RsiConfig = {
  length: 14,
  overboughtLevel: 70,
  oversoldLevel: 30,
  showLevels: true,
  lineColor: CHART_COLOR_PRESETS.violet,
  overboughtColor: CHART_COLOR_PRESETS.red,
  oversoldColor: CHART_COLOR_PRESETS.green,
};

export const DEFAULT_MACD_CONFIG: MacdConfig = {
  fastLength: 12,
  slowLength: 26,
  signalLength: 9,
  macdColor: CHART_COLOR_PRESETS.blue,
  signalColor: CHART_COLOR_PRESETS.amber,
  histUpColor: CHART_COLOR_PRESETS.green,
  histDownColor: CHART_COLOR_PRESETS.red,
  showHistogram: true,
  showSignal: true,
};

export const DEFAULT_BOLLINGER_CONFIG: BollingerConfig = {
  length: 20,
  stdDevMultiplier: 2,
  showMid: true,
  upperColor: CHART_COLOR_PRESETS.cyan,
  midColor: CHART_COLOR_PRESETS.slate,
  lowerColor: CHART_COLOR_PRESETS.cyan,
};

export function defaultConfigFor(type: IndicatorType) {
  if (type === "pocketPivotVolume") return { ...DEFAULT_POCKET_PIVOT_VOLUME_CONFIG };
  if (type === "alphaOutperform") return { ...DEFAULT_ALPHA_CONFIG };
  if (type === "rsi") return { ...DEFAULT_RSI_CONFIG };
  if (type === "macd") return { ...DEFAULT_MACD_CONFIG };
  if (type === "bollinger") return { ...DEFAULT_BOLLINGER_CONFIG };
  return { ...DEFAULT_EPS_TABLE_CONFIG };
}

export function newIndicatorInstanceId(): string {
  return `sig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function newIndicatorInstance(type: IndicatorType): IndicatorInstance {
  const id = newIndicatorInstanceId();
  if (type === "pocketPivotVolume") return { id, type, visible: true, config: defaultConfigFor(type) as PocketPivotVolumeConfig };
  if (type === "alphaOutperform") return { id, type, visible: true, config: defaultConfigFor(type) as AlphaConfig };
  if (type === "rsi") return { id, type, visible: true, config: defaultConfigFor(type) as RsiConfig };
  if (type === "macd") return { id, type, visible: true, config: defaultConfigFor(type) as MacdConfig };
  if (type === "bollinger") return { id, type, visible: true, config: defaultConfigFor(type) as BollingerConfig };
  return { id, type, visible: true, config: defaultConfigFor(type) as EpsTableConfig };
}

/** Sub-pane indicators (Alpha/RSI/MACD) share panes 2+ (0=price, 1=volume
 * when shown), allocated in display order among currently visible
 * pane-indicators. `paneKey` must be included in each pane-indicator
 * effect's dependency array so all of them tear down and rebuild together
 * whenever the set of active pane-indicators changes -- otherwise an
 * existing series would keep pointing at a now-stale pane index. */
export function paneIndexFor(instances: IndicatorInstance[], volumeOn: boolean, type: IndicatorType): number {
  let idx = volumeOn ? 2 : 1;
  for (const inst of instances) {
    if (!inst.visible || !PANE_INDICATOR_TYPES.includes(inst.type)) continue;
    if (inst.type === type) return idx;
    idx++;
  }
  return idx;
}

export function paneKeyFor(instances: IndicatorInstance[]): string {
  return instances
    .filter((i) => i.visible && PANE_INDICATOR_TYPES.includes(i.type))
    .map((i) => i.type)
    .join(",");
}

export const DEFAULT_INDICATOR_INSTANCES: IndicatorInstance[] = [
  { id: "default_volume", type: "pocketPivotVolume", visible: true, config: { ...DEFAULT_POCKET_PIVOT_VOLUME_CONFIG } },
];

const KEY = "aether-indicator-instances";

export function loadIndicatorInstances(): IndicatorInstance[] {
  if (typeof window === "undefined") return DEFAULT_INDICATOR_INSTANCES;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_INDICATOR_INSTANCES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_INDICATOR_INSTANCES;
    return parsed.map((inst) => ({
      ...inst,
      config: { ...defaultConfigFor(inst.type), ...inst.config },
    }));
  } catch {
    return DEFAULT_INDICATOR_INSTANCES;
  }
}

export function saveIndicatorInstances(instances: IndicatorInstance[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(instances));
}

/** One-line settings summary printed next to the indicator name in the
 * legend, matching TradingView's own inline-summary convention (see
 * VCPSwing's "EMA 9 1 EMA 20 1..." string in the reference screenshot). */
export function summarize(inst: IndicatorInstance): string {
  if (inst.type === "pocketPivotVolume") {
    const c = inst.config;
    return `${c.ppLookback} ${c.volMaLength} ${c.rvolLookback} ${c.udLookback} ${Math.round(1 / c.lowVolFraction)}`;
  }
  if (inst.type === "alphaOutperform") {
    const c = inst.config;
    return `${c.benchmark} ${c.period}d`;
  }
  if (inst.type === "rsi") {
    const c = inst.config;
    return `${c.length}`;
  }
  if (inst.type === "macd") {
    const c = inst.config;
    return `${c.fastLength} ${c.slowLength} ${c.signalLength}`;
  }
  if (inst.type === "bollinger") {
    const c = inst.config;
    return `${c.length} ${c.stdDevMultiplier}`;
  }
  const c = inst.config;
  return `${c.quarters}Q ${c.compare}`;
}
