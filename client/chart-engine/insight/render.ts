/** Draws LayerData onto a RenderCore: segments as strips or background tints, series as
 * lines/steps/histograms/threads, markers on the candles or on the layer's own strip.
 * Every point is snapped onto the chart's bars, so daily data works on weekly and
 * monthly charts too. */

import type { Marker, RenderCore, SeriesHandle } from "../core/renderCore";
import type { Bar, EngineTheme, ValuePoint } from "../types";
import { floorIndex } from "../util/bars";
import { withAlpha } from "../util/color";
import type { LayerData, LayerLevel, LayerSeries, LegendLayer, Tone } from "./types";

const FIXED: Record<string, string> = {
  warn: "#eab308",
  market: "#64748b",
  sector: "#8b5cf6",
  own: "#f97316",
};

export function resolveTone(tone: Tone | null | undefined, theme: EngineTheme): string {
  switch (tone) {
    case "up":
      return theme.up;
    case "upSoft":
      return withAlpha(theme.up, 0.5);
    case "down":
      return theme.down;
    case "downSoft":
      return withAlpha(theme.down, 0.5);
    case "accent":
      return theme.accent ?? "#2962ff";
    case "muted":
    case null:
    case undefined:
      return theme.textMuted ?? theme.text;
    default:
      return FIXED[tone] ?? tone;
  }
}

/** Solid base colour of a tone (soft tones lose their alpha), for background tints. */
function baseTone(tone: Tone, theme: EngineTheme): string {
  if (tone === "upSoft") return theme.up;
  if (tone === "downSoft") return theme.down;
  return resolveTone(tone, theme);
}

/** Pane height relative to the price pane (weight 4). */
const PANE_WEIGHT: Record<string, number> = { segments: 0.28, thread: 0.7, default: 0.9 };

interface Drawn {
  layer: LayerData;
  pane: number | null;
  handles: SeriesHandle<ValuePoint>[];
  /** key → bar time → value (also hidden series) for the legend. */
  values: Map<string, Map<number, number>>;
  /** bar time → segment detail. */
  segAt: Map<number, { label?: string; detail?: string[]; color: string }>;
  /** bar time → marker details. */
  markAt: Map<number, string[]>;
}

export class InsightRenderer {
  private drawn: Drawn[] = [];
  private overlayMarkers: Marker[] = [];

  constructor(private readonly core: RenderCore) {}

  /** Remove everything this renderer drew. */
  clear(): void {
    for (const d of this.drawn) d.handles.forEach((h) => h.remove());
    this.drawn = [];
    this.overlayMarkers = [];
  }

  /** Markers that belong on the price series (merged with event badges by the engine). */
  priceMarkers(): Marker[] {
    return this.overlayMarkers;
  }

  /** Draw `layers` on `bars`, using panes from `firstPane` on. Returns pane weights added. */
  render(layers: LayerData[], bars: Bar[], theme: EngineTheme, firstPane: number): number[] {
    this.clear();
    const weights: number[] = [];
    if (!bars.length) return weights;
    let pane = firstPane;
    for (const layer of layers) {
      const drawn: Drawn = { layer, pane: null, handles: [], values: new Map(), segAt: new Map(), markAt: new Map() };
      const visibleSeries = (layer.series ?? []).filter((s) => !s.hidden);
      const hasPaneContent = (layer.segments?.length ?? 0) > 0 || visibleSeries.length > 0;
      if (layer.placement === "pane" && hasPaneContent) {
        drawn.pane = pane++;
        weights.push(visibleSeries.some((s) => s.kind === "thread") ? PANE_WEIGHT.thread : visibleSeries.length ? PANE_WEIGHT.default : PANE_WEIGHT.segments);
      }
      const paneIndex = drawn.pane ?? 0;

      // Segments: a coloured strip in the layer's pane, or tints behind the candles.
      if (layer.segments?.length) {
        const colors: (string | null)[] = new Array(bars.length).fill(null);
        for (const seg of layer.segments) {
          const a = Math.max(0, floorIndex(bars, seg.from));
          const b = floorIndex(bars, seg.to);
          const color = layer.placement === "background" ? withAlpha(baseTone(seg.color, theme), 0.1) : resolveTone(seg.color, theme);
          for (let i = a; i <= b && i < bars.length; i++) {
            colors[i] = color;
            drawn.segAt.set(bars[i].time, { label: seg.label, detail: seg.detail, color: resolveTone(seg.color, theme) });
          }
        }
        const background = layer.placement === "background";
        const h = this.core.addSeries("histogram", {
          pane: background ? 0 : paneIndex,
          scaleId: `insight-${layer.id}`,
          margins: { top: 0, bottom: 0 },
          lastValue: false,
          behind: background,
        });
        h.setData(bars.map((b, i) => (colors[i] ? { time: b.time, value: 1, color: colors[i]! } : { time: b.time, value: NaN })));
        drawn.handles.push(h);
      }

      // Series.
      for (const s of layer.series ?? []) {
        const snapped = snap(s, bars, theme);
        drawn.values.set(s.key, new Map(snapped.filter((p) => Number.isFinite(p.value)).map((p) => [p.time, p.value])));
        if (s.hidden) continue;
        const h = this.core.addSeries(s.kind === "histogram" ? "histogram" : "line", {
          pane: paneIndex,
          color: resolveTone(s.color, theme),
          lineWidth: s.kind === "thread" ? 2 : 1,
          step: s.kind === "step",
          lastValue: s.kind !== "thread" && s.kind !== "histogram",
          guides: layer.guides,
          margins: s.kind === "thread" ? { top: 0.15, bottom: 0.15 } : undefined,
        });
        h.setData(snapped);
        drawn.handles.push(h);
      }

      // Markers: on the layer's own strip when it has one, else on the candles.
      const markers: Marker[] = [];
      for (const m of layer.markers ?? []) {
        const i = floorIndex(bars, m.time);
        if (i < 0) continue;
        const t = bars[i].time;
        markers.push({ time: t, position: m.position, shape: m.shape, color: resolveTone(m.color, theme), text: m.text });
        if (m.detail?.length) drawn.markAt.set(t, [...(drawn.markAt.get(t) ?? []), ...m.detail]);
      }
      markers.sort((a, b) => a.time - b.time);
      const host = drawn.pane != null ? drawn.handles[drawn.handles.length - 1] : null;
      if (host) host.setMarkers(markers);
      else this.overlayMarkers.push(...markers);

      // Levels: one line per group on the candles (or the layer's pane), broken between spans.
      const byGroup = new Map<string, LayerLevel[]>();
      for (const lv of layer.levels ?? []) byGroup.set(lv.group, [...(byGroup.get(lv.group) ?? []), lv]);
      for (const [, list] of byGroup) {
        const pts: ValuePoint[] = [];
        let lastIdx = -1;
        for (const lv of [...list].sort((a, b) => a.from - b.from)) {
          const a = Math.max(0, floorIndex(bars, lv.from));
          const b = floorIndex(bars, lv.to);
          if (b < a) continue;
          if (lastIdx >= 0 && a > lastIdx + 1) pts.push({ time: bars[lastIdx + 1].time, value: NaN });
          for (let i = Math.max(a, lastIdx + 1); i <= b; i++) pts.push({ time: bars[i].time, value: lv.price });
          lastIdx = Math.max(lastIdx, b);
        }
        if (!pts.length) continue;
        const first = list[0];
        const h = this.core.addSeries("line", {
          pane: 0, // levels are prices: always on the candles
          color: resolveTone(first.color, theme),
          lineWidth: 1,
          lineStyle: first.style ?? "dashed",
          lastValue: false,
        });
        h.setData(pts);
        drawn.handles.push(h);
      }


      this.drawn.push(drawn);
    }
    return weights;
  }

  /** Legend rows for the bar at `time` (null = latest bar). */
  legend(time: number | null, bars: Bar[], theme: EngineTheme): LegendLayer[] {
    const t = time ?? bars[bars.length - 1]?.time ?? null;
    return this.drawn.map(({ layer, values, segAt, markAt }) => {
      const parts: string[] = [];
      const seg = t != null ? segAt.get(t) : undefined;
      if (seg?.label) parts.push(seg.label);
      if (seg?.detail && layer.placement === "pane") parts.push(...seg.detail.slice(0, 3));
      for (const s of layer.series ?? []) {
        if (s.kind === "thread") continue;
        const v = t != null ? values.get(s.key)?.get(t) : undefined;
        if (v == null) continue;
        parts.push(`${s.label} ${format(v, s.format)}`);
      }
      return {
        id: layer.id,
        title: layer.title,
        color: seg?.color ?? resolveTone(layer.series?.find((s) => !s.hidden)?.color ?? "accent", theme),
        text: parts.join(" · ") || (layer.note ?? ""),
        details: t != null ? (markAt.get(t) ?? []) : [],
      };
    });
  }
}

function format(v: number, f: LayerSeries["format"]): string {
  if (f === "pct") return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
  if (f === "rank") return `${v.toFixed(0)}% of its past`;
  if (f === "none") return "";
  return Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2);
}

/** Snap points onto bar times. Lines keep the bar's last value, histograms add up
 * (daily % on a weekly bar), threads keep the highest row and break where not joined. */
function snap(s: LayerSeries, bars: Bar[], theme: EngineTheme): ValuePoint[] {
  const byBar = new Map<number, { value: number; color?: string; joined: boolean; abs: number }>();
  for (const p of s.points) {
    const i = floorIndex(bars, p.time);
    if (i < 0 || p.value == null) continue;
    const prev = byBar.get(i);
    const color = p.color ? resolveTone(p.color, theme) : undefined;
    if (!prev) byBar.set(i, { value: p.value, color, joined: Boolean(p.joined), abs: Math.abs(p.value) });
    else if (s.kind === "histogram") {
      prev.value += p.value;
      if (Math.abs(p.value) > prev.abs) Object.assign(prev, { color, abs: Math.abs(p.value) });
    } else if (s.kind === "thread") {
      if (p.value > prev.value) prev.value = p.value;
    } else prev.value = p.value;
  }
  const idx = [...byBar.keys()].sort((a, b) => a - b);
  const out: ValuePoint[] = [];
  idx.forEach((i, k) => {
    const v = byBar.get(i)!;
    if (s.kind === "thread" && k > 0 && !v.joined && i - idx[k - 1] > 1) out.push({ time: bars[idx[k - 1] + 1].time, value: NaN });
    out.push(v.color ? { time: bars[i].time, value: v.value, color: v.color } : { time: bars[i].time, value: v.value });
  });
  return out;
}
