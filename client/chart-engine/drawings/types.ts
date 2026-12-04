import type { PlotRect } from "../core/renderCore";
import type { Bar, EngineTheme } from "../types";

/** A drawing anchor: a bar time (UTC seconds; may lie past the last bar) and a price. */
export interface Anchor {
  time: number;
  price: number;
}

export interface DrawingStyle {
  color: string;
  width: 1 | 2 | 3 | 4;
  dash: boolean;
  text?: string;
  fontSize?: number;
}

export interface Drawing {
  id: string;
  tool: string;
  points: Anchor[];
  style: DrawingStyle;
  locked?: boolean;
  hidden?: boolean;
}

export interface Px {
  x: number;
  y: number;
}

export interface DrawContext {
  ctx: CanvasRenderingContext2D;
  rect: PlotRect;
  theme: EngineTheme;
  formatPrice(n: number): string;
  /** Bars with time in [from, to] (volume profile and other data-aware tools). */
  barsBetween(from: number, to: number): Bar[];
  /** Price → y pixel on the price pane. */
  priceToY(price: number): number | null;
  /** Bar time → x pixel (null off-screen in time). */
  timeToX(time: number): number | null;
}

/** One drawing tool. Tools are plugins: one file each, registered with registerTool(). */
export interface ToolDef {
  id: string;
  name: string;
  group: "lines" | "shapes" | "fibonacci" | "gann" | "patterns" | "annotation" | "measure" | "brush";
  /** SVG path data on a 24×24 grid, stroked. */
  icon: string;
  /** Anchor dots on the icon, drawn filled ([x, y] on the 24×24 grid). */
  iconDots?: [number, number][];
  /** Keyboard shortcut shown in tooltips, e.g. "Alt+T". */
  shortcut?: string;
  /** Anchors needed to complete the drawing. 0 = freehand (drag a stroke);
   * -1 = open path (click points, double-click or Enter to finish). */
  anchors: number;
  /** Drawn on top, in pixel space. `logicals` are bar indices of the anchors. */
  draw(dc: DrawContext, px: Px[], d: Drawing, logicals: number[], selected: boolean): void;
  /** Is pixel p on the drawing? */
  hit(px: Px[], p: Px, d: Drawing, rect: PlotRect): boolean;
  defaultStyle?: Partial<DrawingStyle>;
}
