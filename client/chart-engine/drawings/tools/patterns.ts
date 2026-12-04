/** Chart patterns: XABCD (harmonic), ABCD, head and shoulders, Elliott impulse and
 * correction, triangle. Each point is labelled; harmonic ratios are shown on the legs. */

import { strokeLine } from "../geometry";
import { registerTool } from "../registry";
import type { DrawContext, Drawing, Px } from "../types";
import { fillPath, nearPath, path, tag } from "./helpers";

function ratio(d: Drawing, a: number, b: number, c: number, e: number): string {
  const p = d.points.map((x) => x.price);
  if (p[e] == null || p[c] == null) return "";
  const den = Math.abs(p[b] - p[a]);
  return den ? (Math.abs(p[e] - p[c]) / den).toFixed(3) : "";
}

const mid = (a: Px, b: Px): Px => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function labelled(names: string[], extra?: (dc: DrawContext, px: Px[], d: Drawing) => void) {
  return (dc: DrawContext, px: Px[], d: Drawing) => {
    const { ctx } = dc;
    path(ctx, px);
    extra?.(dc, px, d);
    px.forEach((p, i) => {
      if (!names[i]) return;
      // Label above a peak, below a trough.
      const prev = px[i - 1] ?? px[i + 1];
      const peak = prev ? p.y <= prev.y : true;
      tag(ctx, names[i], p, d.style.color, peak ? -14 : 14);
    });
  };
}

registerTool({
  id: "xabcd",
  name: "XABCD pattern",
  group: "patterns",
  icon: "M3 18 L8 6 L12 14 L17 4 L21 16",
  iconDots: [[3, 18], [8, 6], [12, 14], [17, 4], [21, 16]],
  anchors: 5,
  draw: labelled(["X", "A", "B", "C", "D"], ({ ctx }, px, d) => {
    if (px.length >= 3) fillPath(ctx, [px[0], px[1], px[2]]);
    if (px.length >= 5) fillPath(ctx, [px[2], px[3], px[4]]);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = 0.7;
    if (px.length >= 3) strokeLine(ctx, px[0], px[2]);
    if (px.length >= 5) {
      strokeLine(ctx, px[2], px[4]);
      strokeLine(ctx, px[0], px[4]);
    }
    ctx.restore();
    const legs: [number, number, number, number, number, number][] = [
      [0, 1, 1, 2, 0, 2], // AB / XA on X–B
      [1, 2, 2, 3, 1, 3], // BC / AB on A–C
      [2, 3, 3, 4, 2, 4], // CD / BC on B–D
      [0, 1, 0, 4, 0, 4], // AD / XA on X–D
    ];
    for (const [a, b, c, e, f, g] of legs) {
      if (!px[g]) continue;
      const r = ratio(d, a, b, c, e);
      if (r) tag(ctx, r, mid(px[f], px[g]), "#64748b");
    }
  }),
  hit: (px, p) => nearPath(px, p),
});

registerTool({
  id: "abcd",
  name: "ABCD pattern",
  group: "patterns",
  icon: "M4 18 L9 6 L14 13 L20 4",
  iconDots: [[4, 18], [9, 6], [14, 13], [20, 4]],
  anchors: 4,
  draw: labelled(["A", "B", "C", "D"], ({ ctx }, px, d) => {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = 0.7;
    if (px.length >= 3) strokeLine(ctx, px[0], px[2]);
    if (px.length >= 4) strokeLine(ctx, px[1], px[3]);
    ctx.restore();
    if (px.length >= 3) tag(ctx, ratio(d, 0, 1, 1, 2), mid(px[0], px[2]), "#64748b");
    if (px.length >= 4) tag(ctx, ratio(d, 1, 2, 2, 3), mid(px[1], px[3]), "#64748b");
  }),
  hit: (px, p) => nearPath(px, p),
});

registerTool({
  id: "headshoulders",
  name: "Head and shoulders",
  group: "patterns",
  icon: "M2 18 L5 11 L8 14 L12 4 L16 14 L19 11 L22 18 M6 14 H18",
  iconDots: [[5, 11], [12, 4], [19, 11]],
  anchors: 7,
  draw: labelled(["", "Left shoulder", "", "Head", "", "Right shoulder", ""], ({ ctx, rect }, px) => {
    if (px.length >= 5) {
      // Neckline through the two troughs, extended to the right.
      const a = px[2];
      const b = px[4];
      const dx = b.x - a.x || 1;
      const end = { x: rect.left + rect.width, y: a.y + ((b.y - a.y) / dx) * (rect.left + rect.width - a.x) };
      ctx.save();
      ctx.setLineDash([6, 4]);
      strokeLine(ctx, a, end);
      ctx.restore();
      fillPath(ctx, px.slice(0, Math.min(7, px.length)), 0.08);
    }
  }),
  hit: (px, p) => nearPath(px, p),
});

registerTool({
  id: "elliott5",
  name: "Elliott impulse wave (1-5)",
  group: "patterns",
  icon: "M3 19 L6 12 L9 15 L14 5 L17 10 L21 3",
  iconDots: [[3, 19], [6, 12], [9, 15], [14, 5], [17, 10], [21, 3]],
  anchors: 6,
  draw: labelled(["(0)", "(1)", "(2)", "(3)", "(4)", "(5)"]),
  hit: (px, p) => nearPath(px, p),
});

registerTool({
  id: "elliott3",
  name: "Elliott correction (A-B-C)",
  group: "patterns",
  icon: "M4 5 L9 15 L14 9 L20 19",
  iconDots: [[4, 5], [9, 15], [14, 9], [20, 19]],
  anchors: 4,
  draw: labelled(["(0)", "(A)", "(B)", "(C)"]),
  hit: (px, p) => nearPath(px, p),
});

registerTool({
  id: "trianglepattern",
  name: "Triangle pattern",
  group: "patterns",
  icon: "M3 5 L21 11 M3 19 L21 13 M3 5 L8 17 L13 8 L17 14",
  iconDots: [[3, 5], [8, 17], [13, 8], [17, 14]],
  anchors: 4,
  draw: ({ ctx, rect }, px, d) => {
    path(ctx, px);
    ctx.save();
    ctx.setLineDash([5, 4]);
    // Upper line through points 0 and 2, lower through 1 and 3, run to where they meet.
    const extend = (a: Px, b: Px) => {
      const dx = b.x - a.x || 1;
      const x = Math.min(rect.left + rect.width, b.x + Math.abs(dx) * 2);
      return { x, y: a.y + ((b.y - a.y) / dx) * (x - a.x) };
    };
    if (px.length >= 3) strokeLine(ctx, px[0], extend(px[0], px[2]));
    if (px.length >= 4) strokeLine(ctx, px[1], extend(px[1], px[3]));
    ctx.restore();
    if (px.length >= 4) fillPath(ctx, [px[0], px[2], px[3], px[1]], 0.08);
    ["A", "B", "C", "D"].forEach((n, i) => px[i] && tag(ctx, n, px[i], d.style.color, i % 2 ? 14 : -14));
  },
  hit: (px, p) => nearPath(px, p),
});
