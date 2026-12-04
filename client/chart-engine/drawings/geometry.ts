import type { PlotRect } from "../core/renderCore";
import type { Px } from "./types";

export const HIT_PX = 6;

export function distToSegment(p: Px, a: Px, b: Px): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Extend the line through a→b to the plot edges. `both` = both directions, else from a through b. */
export function extendLine(a: Px, b: Px, rect: PlotRect, both: boolean): [Px, Px] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return [a, b];
  const far = 4 * (rect.width + rect.height);
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const end = { x: a.x + ux * far, y: a.y + uy * far };
  const start = both ? { x: a.x - ux * far, y: a.y - uy * far } : a;
  return [start, end];
}

export function strokeLine(ctx: CanvasRenderingContext2D, a: Px, b: Px): void {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

export function drawHandles(ctx: CanvasRenderingContext2D, px: Px[], color: string, fill: string): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5;
  for (const p of px) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.restore();
}

export function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, bg: string, align: CanvasTextAlign = "left"): void {
  ctx.save();
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 8;
  const left = align === "left" ? x : align === "right" ? x - w : x - w / 2;
  ctx.fillStyle = bg;
  ctx.fillRect(left, y - 9, w, 18);
  ctx.fillStyle = color;
  ctx.fillText(text, align === "left" ? x + 4 : align === "right" ? x - 4 : x, y);
  ctx.restore();
}
