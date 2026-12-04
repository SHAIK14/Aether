/** Small canvas helpers shared by the second wave of drawing tools. */

import { HIT_PX, distToSegment, label } from "../geometry";
import type { Px } from "../types";

export function path(ctx: CanvasRenderingContext2D, pts: Px[], close = false): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  if (close) ctx.closePath();
  ctx.stroke();
}

export function fillPath(ctx: CanvasRenderingContext2D, pts: Px[], alpha = 0.12): void {
  if (pts.length < 3) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function nearPath(pts: Px[], p: Px, close = false): boolean {
  for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= HIT_PX) return true;
  return close && pts.length > 2 && distToSegment(p, pts[pts.length - 1], pts[0]) <= HIT_PX;
}

/** A small round-cornered tag with white text on the drawing's colour. */
export function tag(ctx: CanvasRenderingContext2D, text: string, at: Px, color: string, dy = 0): void {
  label(ctx, text, at.x, at.y + dy, "#ffffff", color, "center");
}

export function insideBox(a: Px, b: Px, p: Px, pad = HIT_PX): boolean {
  return p.x >= Math.min(a.x, b.x) - pad && p.x <= Math.max(a.x, b.x) + pad && p.y >= Math.min(a.y, b.y) - pad && p.y <= Math.max(a.y, b.y) + pad;
}

/** Ray from `a` through `b`, long enough to leave the plot. */
export function ray(a: Px, b: Px, length = 8000): Px {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: a.x + (dx / len) * length, y: a.y + (dy / len) * length };
}

export const pctText = (from: number, to: number) => {
  const pct = from ? ((to - from) / from) * 100 : 0;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
};
