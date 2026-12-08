/** Drawings on a canvas over the price pane. Uses only RenderCore coordinates, so it
 * works with any render core. Pointer events are taken in the capture phase only
 * when a tool is active or a drawing is hit; otherwise the chart pans as usual. */

import type { RenderCore, SeriesHandle } from "../core/renderCore";
import type { Bar, EngineTheme } from "../types";
import { withAlpha } from "../util/color";
import { drawHandles, HIT_PX } from "./geometry";
import { getTool } from "./registry";
import type { Anchor, DrawContext, Drawing, DrawingStyle, Px } from "./types";
import "./tools";

export interface AxisMapper {
  barsBetween(from: number, to: number): Bar[];
  timeToLogical(time: number): number | null;
  logicalToTime(logical: number): number | null;
  barAtLogical(logical: number): Bar | null;
}

export interface DrawingLayerEvents {
  onChange(drawings: Drawing[]): void;
  onSelect(drawing: Drawing | null): void;
  onToolDone(): void;
}

type Drag =
  | { kind: "handle"; id: string; index: number }
  | { kind: "body"; id: string; start: Anchor; original: Anchor[] };

let seq = 0;
const newId = () => `d${Date.now().toString(36)}${(seq++).toString(36)}`;

export class DrawingLayer {
  private readonly canvas: HTMLCanvasElement;
  private drawings: Drawing[] = [];
  private tool: string | null = null;
  private draft: Drawing | null = null;
  /** Painted under the drawings each frame (footprint cells, etc.). */
  private underlay: ((dc: DrawContext) => void) | null = null;
  /** A freehand stroke (brush) is being dragged. */
  private stroking = false;
  private selected: string | null = null;
  private drag: Drag | null = null;
  private hover: Px | null = null;
  private theme: EngineTheme;
  private style: DrawingStyle;
  private magnet = true;
  private frame = 0;
  private readonly offView: () => void;
  private readonly fmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
  private undoStack: Drawing[][] = [];
  private redoStack: Drawing[][] = [];
  private committed: Drawing[] = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly core: RenderCore,
    private readonly price: () => SeriesHandle<Bar>,
    private readonly axis: AxisMapper,
    theme: EngineTheme,
    private readonly events: DrawingLayerEvents
  ) {
    this.theme = theme;
    this.style = { color: theme.accent ?? "#2962ff", width: 2, dash: false };
    this.canvas = document.createElement("canvas");
    Object.assign(this.canvas.style, { position: "absolute", left: "0", top: "0", pointerEvents: "none", zIndex: "1" });
    container.appendChild(this.canvas);
    container.addEventListener("pointerdown", this.onDown, true);
    container.addEventListener("pointermove", this.onMove, true);
    window.addEventListener("pointerup", this.onUp, true);
    container.addEventListener("dblclick", this.onDblClick, true);
    window.addEventListener("keydown", this.onKey);
    this.offView = core.onViewChange(() => this.requestRender());
    this.requestRender();
  }

  // ---- public API -------------------------------------------------------

  setTool(id: string | null): void {
    this.tool = id && getTool(id) ? id : null;
    this.draft = null;
    this.container.style.cursor = this.tool ? "crosshair" : "";
    this.requestRender();
  }

  setUnderlay(fn: ((dc: DrawContext) => void) | null): void {
    this.underlay = fn;
    this.requestRender();
  }

  canvasElement(): HTMLCanvasElement {
    return this.canvas;
  }

  getTool(): string | null {
    return this.tool;
  }

  setStyle(style: Partial<DrawingStyle>): void {
    this.style = { ...this.style, ...style };
  }

  setMagnet(on: boolean): void {
    this.magnet = on;
  }

  setDrawings(list: Drawing[]): void {
    this.drawings = list.filter((d) => getTool(d.tool));
    this.committed = this.drawings;
    this.undoStack = [];
    this.redoStack = [];
    if (this.selected && !this.drawings.some((d) => d.id === this.selected)) this.select(null);
    this.requestRender();
  }

  getDrawings(): Drawing[] {
    return this.drawings;
  }

  getSelected(): Drawing | null {
    return this.drawings.find((d) => d.id === this.selected) ?? null;
  }

  updateSelected(patch: Partial<DrawingStyle> & { locked?: boolean }): void {
    const d = this.getSelected();
    if (!d) return;
    const { locked, ...style } = patch;
    const next: Drawing = { ...d, style: { ...d.style, ...style }, locked: locked ?? d.locked };
    this.replace(next);
    this.events.onSelect(next);
  }

  /** Add a finished drawing (keyboard shortcuts, context menu). */
  addDrawing(d: Pick<Drawing, "tool" | "points"> & { style?: Partial<DrawingStyle> }): void {
    const def = getTool(d.tool);
    if (!def) return;
    const done: Drawing = { id: newId(), tool: d.tool, points: d.points, style: { ...this.style, ...def.defaultStyle, ...d.style } };
    this.drawings = [...this.drawings, done];
    this.select(done.id);
    this.commit();
  }

  /** Patch one drawing by id (object tree: hide, lock, rename text). */
  updateDrawing(id: string, patch: Partial<Pick<Drawing, "hidden" | "locked">> & { style?: Partial<DrawingStyle> }): void {
    const d = this.drawings.find((x) => x.id === id);
    if (!d) return;
    this.replace({ ...d, ...patch, style: { ...d.style, ...patch.style } });
    if (this.selected === id) this.events.onSelect(this.getSelected());
    this.commit();
  }

  removeDrawing(id: string): void {
    this.drawings = this.drawings.filter((d) => d.id !== id);
    if (this.selected === id) this.select(null);
    this.commit();
  }

  selectDrawing(id: string | null): void {
    this.select(id);
    this.requestRender();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.drawings);
    this.restore(prev);
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.drawings);
    this.restore(next);
  }

  private restore(list: Drawing[]) {
    this.drawings = list;
    this.committed = list;
    if (this.selected && !list.some((d) => d.id === this.selected)) this.select(null);
    else this.events.onSelect(this.getSelected());
    this.requestRender();
    this.events.onChange(this.drawings);
  }

  deleteSelected(): void {
    if (!this.selected) return;
    this.drawings = this.drawings.filter((d) => d.id !== this.selected);
    this.select(null);
    this.commit();
  }

  clear(): void {
    this.drawings = [];
    this.select(null);
    this.commit();
  }

  setTheme(theme: EngineTheme): void {
    this.theme = theme;
    this.requestRender();
  }

  requestRender(): void {
    // After destroy() the chart is gone: a late caller (data load, resize, a peer pane's
    // drawing sync) must not schedule a frame that touches it.
    if (this.frame || this.destroyed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private destroyed = false;

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.offView();
    this.container.removeEventListener("pointerdown", this.onDown, true);
    this.container.removeEventListener("pointermove", this.onMove, true);
    window.removeEventListener("pointerup", this.onUp, true);
    window.removeEventListener("keydown", this.onKey);
    this.container.removeEventListener("dblclick", this.onDblClick, true);
    this.canvas.remove();
  }

  // ---- coordinates ------------------------------------------------------

  private toPx(a: Anchor): Px | null {
    const l = this.axis.timeToLogical(a.time);
    if (l == null) return null;
    const x = this.core.logicalToX(l);
    const y = this.price().priceToY(a.price);
    return x == null || y == null ? null : { x, y };
  }

  private local(e: PointerEvent): Px {
    const r = this.container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private toAnchor(p: Px, snap: boolean): Anchor | null {
    const l = this.core.xToLogical(p.x);
    if (l == null) return null;
    const rounded = Math.round(l);
    const time = this.axis.logicalToTime(rounded);
    let price = this.price().yToPrice(p.y);
    if (time == null || price == null) return null;
    if (snap && this.magnet) {
      const bar = this.axis.barAtLogical(rounded);
      if (bar) {
        let best = price;
        let bestDist = Infinity;
        for (const v of [bar.open, bar.high, bar.low, bar.close]) {
          const y = this.price().priceToY(v);
          if (y == null) continue;
          const dist = Math.abs(y - p.y);
          if (dist < bestDist) {
            bestDist = dist;
            best = v;
          }
        }
        if (bestDist <= 14) price = best;
      }
    }
    return { time, price };
  }

  private inPlot(p: Px): boolean {
    const r = this.core.pricePlotRect();
    return p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  // ---- pointer handling -------------------------------------------------

  private readonly onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = this.local(e);
    if (!this.inPlot(p)) return;

    if (this.tool) {
      e.stopPropagation();
      e.preventDefault();
      const anchor = this.toAnchor(p, true);
      if (!anchor) return;
      const def = getTool(this.tool)!;
      if (def.anchors === 0) {
        // Freehand: points follow the pointer until it is released.
        this.draft = { id: newId(), tool: this.tool, points: [anchor], style: { ...this.style, ...def.defaultStyle } };
        this.stroking = true;
        this.core.setInteractive(false);
        this.requestRender();
        return;
      }
      if (!this.draft) {
        this.draft = { id: newId(), tool: this.tool, points: [anchor], style: { ...this.style, ...def.defaultStyle } };
      } else {
        this.draft.points = [...this.draft.points.slice(0, -1), anchor];
      }
      if (def.anchors > 0 && this.draft.points.length >= def.anchors) {
        this.finishDraft(false);
      } else {
        this.draft.points = [...this.draft.points, anchor]; // the moving preview point
      }
      this.requestRender();
      return;
    }

    const sel = this.getSelected();
    if (sel && !sel.locked) {
      const i = this.handleAt(sel, p);
      if (i >= 0) {
        this.startDrag(e, { kind: "handle", id: sel.id, index: i });
        return;
      }
    }
    const hit = this.hitTest(p);
    if (hit) {
      this.select(hit.id);
      const start = this.toAnchor(p, false);
      if (!hit.locked && start) this.startDrag(e, { kind: "body", id: hit.id, start, original: hit.points });
      else e.stopPropagation();
      this.requestRender();
      return;
    }
    if (this.selected) {
      this.select(null);
      this.requestRender();
    }
  };

  /** Close the drawing in progress. `dropPreview`: remove the point that follows the pointer. */
  private finishDraft(dropPreview: boolean) {
    const done = this.draft;
    if (!done) return;
    if (dropPreview) done.points = done.points.slice(0, -1);
    this.draft = null;
    if (done.points.length < 2 && getTool(done.tool)!.anchors <= 0) {
      this.requestRender();
      return;
    }
    this.drawings = [...this.drawings, done];
    this.tool = null;
    this.container.style.cursor = "";
    this.select(done.id);
    this.commit();
    this.events.onToolDone();
    this.requestRender();
  }

  /** Open paths (polyline) finish on double-click. */
  private readonly onDblClick = (e: MouseEvent) => {
    if (!this.draft || getTool(this.draft.tool)?.anchors !== -1) return;
    e.stopPropagation();
    e.preventDefault();
    // The double-click's two clicks each added a point: drop the duplicate and the preview.
    const pts = this.draft.points;
    this.draft.points = pts.length > 2 ? pts.slice(0, -1) : pts;
    this.finishDraft(true);
  };

  private startDrag(e: PointerEvent, drag: Drag) {
    e.stopPropagation();
    e.preventDefault();
    this.drag = drag;
    this.core.setInteractive(false);
  }

  private readonly onMove = (e: PointerEvent) => {
    const p = this.local(e);
    this.hover = p;
    if (this.draft && this.stroking) {
      e.stopPropagation();
      const a = this.toAnchor(p, false);
      const last = this.toPx(this.draft.points[this.draft.points.length - 1]);
      if (a && (!last || Math.hypot(last.x - p.x, last.y - p.y) >= 3)) this.draft.points = [...this.draft.points, a];
      this.requestRender();
      return;
    }
    if (this.draft) {
      const a = this.toAnchor(p, true);
      if (a) this.draft.points = [...this.draft.points.slice(0, -1), a];
      this.requestRender();
      return;
    }
    if (this.drag) {
      e.stopPropagation();
      const d = this.drawings.find((x) => x.id === this.drag!.id);
      if (!d) return;
      if (this.drag.kind === "handle") {
        const a = this.toAnchor(p, true);
        if (a) this.replace({ ...d, points: d.points.map((pt, i) => (i === (this.drag as { index: number }).index ? a : pt)) });
      } else {
        const now = this.toAnchor(p, false);
        const { start, original } = this.drag;
        if (now) {
          const l0 = this.axis.timeToLogical(start.time);
          const l1 = this.axis.timeToLogical(now.time);
          const dl = l0 == null || l1 == null ? 0 : l1 - l0;
          const dp = now.price - start.price;
          this.replace({
            ...d,
            points: original.map((pt) => {
              const l = this.axis.timeToLogical(pt.time);
              const t = l == null ? pt.time : (this.axis.logicalToTime(l + dl) ?? pt.time);
              return { time: t, price: pt.price + dp };
            }),
          });
        }
      }
      return;
    }
    if (!this.tool && e.buttons === 0 && this.inPlot(p)) {
      const sel = this.getSelected();
      const overHandle = sel && !sel.locked && this.handleAt(sel, p) >= 0;
      this.container.style.cursor = overHandle ? "move" : this.hitTest(p) ? "pointer" : "";
    }
  };

  private readonly onUp = () => {
    if (this.stroking) {
      this.stroking = false;
      this.core.setInteractive(true);
      this.finishDraft(false);
      return;
    }
    if (!this.drag) return;
    this.drag = null;
    this.core.setInteractive(true);
    this.commit();
  };

  private readonly onKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
    if (e.key === "Enter" && this.draft && getTool(this.draft.tool)?.anchors === -1) {
      e.preventDefault();
      this.finishDraft(true);
      return;
    }
    if (e.key === "Escape") {
      if (this.tool || this.draft) {
        this.setTool(null);
        this.events.onToolDone();
      } else if (this.selected) {
        this.select(null);
        this.requestRender();
      }
    } else if ((e.key === "Delete" || e.key === "Backspace") && this.selected && this.container.isConnected) {
      if (!this.container.matches(":hover")) return; // only the chart under the pointer
      e.preventDefault();
      this.deleteSelected();
    }
  };

  // ---- hit testing ------------------------------------------------------

  private pixels(d: Drawing): Px[] | null {
    const px = d.points.map((a) => this.toPx(a));
    return px.every((p): p is Px => p != null) ? px : null;
  }

  private handleAt(d: Drawing, p: Px): number {
    const px = this.pixels(d);
    if (!px) return -1;
    if (getTool(d.tool)?.anchors === 0) return -1; // freehand strokes move as a whole
    return px.findIndex((h) => Math.hypot(h.x - p.x, h.y - p.y) <= HIT_PX + 2);
  }

  private hitTest(p: Px): Drawing | null {
    const rect = this.core.pricePlotRect();
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i];
      if (d.hidden) continue;
      const px = this.pixels(d);
      if (px && getTool(d.tool)!.hit(px, p, d, rect)) return d;
    }
    return null;
  }

  // ---- state ------------------------------------------------------------

  private replace(next: Drawing) {
    this.drawings = this.drawings.map((d) => (d.id === next.id ? next : d));
    this.requestRender();
  }

  private select(id: string | null) {
    if (this.selected === id) return;
    this.selected = id;
    this.events.onSelect(this.getSelected());
  }

  private commit() {
    if (this.drawings !== this.committed) {
      this.undoStack.push(this.committed);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
      this.committed = this.drawings;
    }
    this.requestRender();
    this.events.onChange(this.drawings);
  }

  // ---- painting ---------------------------------------------------------

  private render() {
    if (this.destroyed) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const rect = this.core.pricePlotRect();
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.clip();
    const dc = {
      ctx,
      rect,
      theme: this.theme,
      formatPrice: (n: number) => this.fmt.format(n),
      barsBetween: (from: number, to: number) => this.axis.barsBetween(from, to),
      priceToY: (price: number) => this.price().priceToY(price),
      timeToX: (time: number) => {
        const l = this.axis.timeToLogical(time);
        return l == null ? null : this.core.logicalToX(l);
      },
    };
    if (this.underlay) {
      ctx.save();
      this.underlay(dc);
      ctx.restore();
    }
    const list = this.draft ? [...this.drawings, this.draft] : this.drawings;
    for (const d of list) {
      if (d.hidden) continue;
      const px = this.pixels(d);
      if (!px) continue;
      const def = getTool(d.tool)!;
      const selected = d.id === this.selected || d === this.draft;
      const logicals = d.points.map((a) => this.axis.timeToLogical(a.time) ?? 0);
      ctx.save();
      ctx.strokeStyle = d.style.color;
      ctx.fillStyle = d.style.color;
      ctx.lineWidth = d.style.width;
      ctx.setLineDash(d.style.dash ? [6, 4] : []);
      def.draw(dc, px, d, logicals, selected);
      ctx.restore();
      if (selected) drawHandles(ctx, getTool(d.tool)?.anchors === 0 ? [px[0], px[px.length - 1]] : px, d.style.color, this.theme.background);
    }
    if (this.tool && this.hover && !this.draft) {
      ctx.fillStyle = withAlpha(this.style.color, 0.8);
      ctx.beginPath();
      ctx.arc(this.hover.x, this.hover.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
