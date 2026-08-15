/** A lightweight-charts v5 series primitive that renders trendlines and
 * horizontal rays on the price pane's own canvas -- the plugin API is the
 * real, documented way to draw arbitrary (non-horizontal) lines; there's no
 * simpler built-in for a line between two arbitrary time/price points
 * (createPriceLine only does horizontal). Also owns hit-testing, so the
 * chart-level pointer handlers (in PriceChart.tsx / ChartTile.tsx) can ask
 * "what's under this pixel" without duplicating the coordinate math. */

import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";
import type { Drawing } from "@/components/charts/drawings";

type ScreenSegment = { kind: "segment"; x1: number; y1: number; x2: number; y2: number; color: string; preview: boolean; selected: boolean };
type ScreenHLine = { kind: "hline"; y: number; color: string; preview: boolean; selected: boolean };
type ScreenItem = ScreenSegment | ScreenHLine;

const HANDLE_RADIUS = 7;
const HIT_TOLERANCE = 6;

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

class DrawingsPaneRenderer implements IPrimitivePaneRenderer {
  constructor(private _items: ScreenItem[]) {}

  draw(target: CanvasRenderingTarget2D): void {
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      for (const item of this._items) {
        context.strokeStyle = item.color;
        context.lineWidth = item.selected ? 2.5 : 1.5;
        context.setLineDash(item.preview ? [4, 3] : []);
        context.globalAlpha = item.preview ? 0.75 : 1;
        context.beginPath();
        if (item.kind === "hline") {
          context.moveTo(0, item.y);
          context.lineTo(mediaSize.width, item.y);
        } else {
          context.moveTo(item.x1, item.y1);
          context.lineTo(item.x2, item.y2);
        }
        context.stroke();

        // In-progress trendlines get small anchor dots at both endpoints --
        // otherwise the first click (before the second point exists) leaves
        // no visible mark at all, which reads as "nothing happened". A
        // selected (committed) trendline gets the same dots, doubling as
        // drag handles.
        if (item.kind === "segment" && (item.preview || item.selected)) {
          context.setLineDash([]);
          context.globalAlpha = 1;
          context.fillStyle = item.color;
          for (const [x, y] of [
            [item.x1, item.y1],
            [item.x2, item.y2],
          ] as const) {
            context.beginPath();
            context.arc(x, y, item.selected ? 4.5 : 3, 0, Math.PI * 2);
            context.fill();
          }
        }
      }
      context.setLineDash([]);
      context.globalAlpha = 1;
    });
  }
}

class DrawingsPaneView implements IPrimitivePaneView {
  private _items: ScreenItem[] = [];

  constructor(private _source: DrawingsPrimitive) {}

  update(): void {
    const chart = this._source.chart;
    const series = this._source.series;
    if (!chart || !series) {
      this._items = [];
      return;
    }
    const ts = chart.timeScale();
    const items: ScreenItem[] = [];
    const all: { d: Drawing; preview: boolean }[] = [
      ...this._source.drawings.map((d) => ({ d, preview: false })),
      ...(this._source.preview ? [{ d: this._source.preview, preview: true }] : []),
    ];
    for (const { d, preview } of all) {
      const selected = !preview && d.id === this._source.selectedId;
      if (d.kind === "hline") {
        const y = series.priceToCoordinate(d.price);
        if (y == null) continue;
        items.push({ kind: "hline", y, color: d.color, preview, selected });
      } else {
        const x1 = ts.timeToCoordinate(d.points[0].time as Time);
        const y1 = series.priceToCoordinate(d.points[0].price);
        const x2 = ts.timeToCoordinate(d.points[1].time as Time);
        const y2 = series.priceToCoordinate(d.points[1].price);
        if (x1 == null || y1 == null || x2 == null || y2 == null) continue;
        items.push({ kind: "segment", x1, y1, x2, y2, color: d.color, preview, selected });
      }
    }
    this._items = items;
  }

  renderer(): IPrimitivePaneRenderer | null {
    return new DrawingsPaneRenderer(this._items);
  }
}

export type DrawingHit = { id: string; part: "start" | "end" | "line" };

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  chart: IChartApi | null = null;
  series: ISeriesApi<never> | null = null;
  drawings: Drawing[] = [];
  /** In-progress drawing being placed (anchor point + live cursor position,
   * or a hover preview before the first click) -- rendered dashed/translucent,
   * never persisted. */
  preview: Drawing | null = null;
  selectedId: string | null = null;
  private _paneViews: DrawingsPaneView[];
  private _requestUpdate: (() => void) | null = null;

  constructor() {
    this._paneViews = [new DrawingsPaneView(this)];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.series = param.series as never;
    this._requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
  }

  updateAllViews(): void {
    this._paneViews.forEach((v) => v.update());
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }

  setDrawings(drawings: Drawing[]): void {
    this.drawings = drawings;
    this.updateAllViews();
    this._requestUpdate?.();
  }

  setPreview(preview: Drawing | null): void {
    this.preview = preview;
    this.updateAllViews();
    this._requestUpdate?.();
  }

  setSelected(id: string | null): void {
    this.selectedId = id;
    this.updateAllViews();
    this._requestUpdate?.();
  }

  /** What's under this media-space pixel, topmost (last-drawn) first --
   * endpoint handles win over the line body so a trendline's tip can be
   * grabbed precisely even where it's close to the rest of the line. */
  pickDrawing(x: number, y: number): DrawingHit | null {
    if (!this.chart || !this.series) return null;
    const ts = this.chart.timeScale();
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i];
      if (d.kind === "hline") {
        const ly = this.series.priceToCoordinate(d.price);
        if (ly == null) continue;
        if (Math.abs(y - ly) <= HIT_TOLERANCE) return { id: d.id, part: "line" };
      } else {
        const x1 = ts.timeToCoordinate(d.points[0].time as Time);
        const y1 = this.series.priceToCoordinate(d.points[0].price);
        const x2 = ts.timeToCoordinate(d.points[1].time as Time);
        const y2 = this.series.priceToCoordinate(d.points[1].price);
        if (x1 == null || y1 == null || x2 == null || y2 == null) continue;
        if (Math.hypot(x - x1, y - y1) <= HANDLE_RADIUS) return { id: d.id, part: "start" };
        if (Math.hypot(x - x2, y - y2) <= HANDLE_RADIUS) return { id: d.id, part: "end" };
        if (distanceToSegment(x, y, x1, y1, x2, y2) <= HIT_TOLERANCE) return { id: d.id, part: "line" };
      }
    }
    return null;
  }
}
