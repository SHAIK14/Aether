export type ChartSettings = {
  volume: boolean;
  sma50: boolean;
  sma150: boolean;
  sma200: boolean;
  markers: boolean;
};

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  volume: true,
  sma50: true,
  sma150: true,
  sma200: true,
  markers: true,
};

const KEY = "aether-chart-settings";

export function loadChartSettings(): ChartSettings {
  if (typeof window === "undefined") return DEFAULT_CHART_SETTINGS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_CHART_SETTINGS;
    return { ...DEFAULT_CHART_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CHART_SETTINGS;
  }
}

export function saveChartSettings(s: ChartSettings): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(s));
}
