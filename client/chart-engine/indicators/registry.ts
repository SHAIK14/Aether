/** Indicator plugins. Each indicator is one file that calls registerIndicator();
 * builtin/index.ts imports them. Delete a file and its import line and it is gone. */

import type { Marker } from "../core/renderCore";
import type { Bar, ValuePoint } from "../types";

export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;

export type ParamSpec =
  | { key: string; label: string; type: "number"; default: number; min?: number; max?: number; step?: number }
  | { key: string; label: string; type: "color"; default: string }
  | { key: string; label: string; type: "select"; default: string; options: { value: string; label: string }[] }
  | { key: string; label: string; type: "boolean"; default: boolean };

export interface IndicatorLine {
  key: string;
  kind: "line" | "histogram" | "area";
  color: string;
  points: ValuePoint[];
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: "solid" | "dashed" | "dotted";
}

export interface IndicatorOutput {
  lines: IndicatorLine[];
  markers?: Marker[];
}

export interface IndicatorContext {
  up: string;
  down: string;
  /** The chart's symbol, for indicators that read per-symbol data (script events). */
  symbol?: string | null;
}

export interface IndicatorDef {
  id: string;
  name: string;
  /** Picker group: built-ins leave it empty; scripts use "My scripts". */
  group?: string;
  /** Where it draws: on the candles, on the volume histogram, or in its own pane. */
  placement: "overlay" | "volume" | "pane";
  params: ParamSpec[];
  /** Fixed guide lines for pane indicators (RSI 30/70). */
  guides?: (params: Params) => number[];
  label(params: Params): string;
  compute(bars: Bar[], params: Params, ctx: IndicatorContext): IndicatorOutput;
}

const registry = new Map<string, IndicatorDef>();

export function registerIndicator(def: IndicatorDef): void {
  registry.set(def.id, def);
}

export function unregisterIndicator(id: string): void {
  registry.delete(id);
}

export function getIndicator(id: string): IndicatorDef | undefined {
  return registry.get(id);
}

export function listIndicators(): IndicatorDef[] {
  return [...registry.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function defaultParams(def: IndicatorDef): Params {
  return Object.fromEntries(def.params.map((p) => [p.key, p.default]));
}

/** Helpers for compute(): keep params typed at the call site. */
export const num = (p: Params, k: string) => Number(p[k]);
export const str = (p: Params, k: string) => String(p[k]);
