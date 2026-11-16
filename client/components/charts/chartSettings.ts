import type { IndicatorType } from "@/components/charts/indicatorMath";
import { CHART_COLOR_PRESETS } from "@/components/charts/chartTheme";

export type IndicatorSlot = {
  id: string;
  type: IndicatorType;
  length: number;
  color: string;
  visible: boolean;
};

export type ChartType = "Candles" | "Bar" | "Area" | "Line";

export type PriceScaleKind = "normal" | "log" | "percent" | "indexed100";

export type ChartSettings = {
  chartType: ChartType;
  /** Default lookback (sessions) new charts open at -- range pills still let
   * you change it per-view, this only sets the starting point. */
  defaultSessions: number;
  volume: boolean;
  week52Lines: boolean;
  hoverTooltip: boolean;
  /** Empty string = derive from the theme/body color. Any other value is a
   * literal CSS color overriding it. */
  upColor: string;
  downColor: string;
  borderUpColor: string;
  borderDownColor: string;
  wickUpColor: string;
  wickDownColor: string;
  volumeUpColor: string;
  volumeDownColor: string;
  /** Empty bars of space reserved to the right of the last candle. */
  rightOffset: number;
  /** Price axis: linear, log, % from first visible bar, or indexed to 100. */
  priceScaleMode: PriceScaleKind;
  /** Flip the price axis (high at bottom). */
  invertScale: boolean;
  /** Snap drawing clicks/drags to the nearest bar's O/H/L/C. */
  magnetSnap: boolean;
  /** @deprecated migrated into priceScaleMode on load */
  priceScaleLog?: boolean;
  gridVertical: boolean;
  gridHorizontal: boolean;
  crosshairHorizontal: boolean;
  /** Starting pane count for the scanner/Fullscreen chart grid (1/2/4) --
   * only the default a fresh view opens at, changing it in the grid's own
   * toolbar doesn't overwrite this. */
  defaultCols: 1 | 2 | 4;
  markerPocketPivot: boolean;
  markerGapUp: boolean;
  markerStage2: boolean;
  /** Reported-results day markers, from real NSE broadcast dates. */
  markerEarnings: boolean;
  /** Split/bonus/rights/dividend ex-date markers. Prices are already
   * adjusted for these (see price_history_service.py), so these are purely
   * informational, not "why did price jump here" markers. */
  markerCorpAction: boolean;
  /** User-composed moving-average indicators -- add/remove/edit freely,
   * computed client-side from the fetched close series (see
   * indicatorMath.ts), not limited to a fixed preset list. */
  indicators: IndicatorSlot[];
};

// Starting indicator colours: blue / violet / amber read on both canvases and
// never collide with the gain-green / loss-red candles. Stored as hex because users can repaint any slot
// and saved layouts keep whatever they picked.
export const DEFAULT_INDICATORS: IndicatorSlot[] = [
  { id: "sma50", type: "SMA", length: 50, color: CHART_COLOR_PRESETS.blue, visible: true },
  { id: "sma150", type: "SMA", length: 150, color: CHART_COLOR_PRESETS.violet, visible: true },
  { id: "sma200", type: "SMA", length: 200, color: CHART_COLOR_PRESETS.amber, visible: true },
];

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  chartType: "Candles",
  defaultSessions: 252,
  volume: true,
  week52Lines: true,
  hoverTooltip: true,
  upColor: "",
  downColor: "",
  borderUpColor: "",
  borderDownColor: "",
  wickUpColor: "",
  wickDownColor: "",
  volumeUpColor: "",
  volumeDownColor: "",
  rightOffset: 3,
  priceScaleMode: "normal",
  invertScale: false,
  magnetSnap: true,
  gridVertical: false,
  gridHorizontal: false,
  crosshairHorizontal: false,
  defaultCols: 2,
  markerPocketPivot: true,
  markerGapUp: true,
  markerStage2: true,
  markerEarnings: true,
  markerCorpAction: true,
  indicators: DEFAULT_INDICATORS,
};

const KEY = "aether-chart-settings";

export function loadChartSettings(): ChartSettings {
  if (typeof window === "undefined") return DEFAULT_CHART_SETTINGS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_CHART_SETTINGS;
    const parsed = JSON.parse(raw);
    const migratedMode: PriceScaleKind =
      parsed.priceScaleMode ?? (parsed.priceScaleLog ? "log" : "normal");
    return {
      ...DEFAULT_CHART_SETTINGS,
      ...parsed,
      priceScaleMode: migratedMode,
      invertScale: Boolean(parsed.invertScale),
      magnetSnap: parsed.magnetSnap !== false,
      indicators: Array.isArray(parsed.indicators) ? parsed.indicators : DEFAULT_INDICATORS,
    };
  } catch {
    return DEFAULT_CHART_SETTINGS;
  }
}

export const CHART_SETTINGS_EVENT = "aether-chart-settings";

export function saveChartSettings(s: ChartSettings): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new CustomEvent(CHART_SETTINGS_EVENT, { detail: s }));
}

export function newIndicatorId(): string {
  return `ind_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
