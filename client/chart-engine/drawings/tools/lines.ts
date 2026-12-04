import { HIT_PX, distToSegment, extendLine, strokeLine } from "../geometry";
import { registerTool } from "../registry";
import type { Px } from "../types";

registerTool({
  id: "trendline",
  name: "Trend line",
  group: "lines",
  icon: "M5.5 18.5 L18.5 5.5",
  iconDots: [[5, 19], [19, 5]],
  shortcut: "Alt+T",
  anchors: 2,
  draw: ({ ctx }, [a, b]) => strokeLine(ctx, a, b),
  hit: ([a, b], p) => distToSegment(p, a, b) <= HIT_PX,
});

registerTool({
  id: "ray",
  name: "Ray",
  group: "lines",
  icon: "M5.5 18.5 L21 3",
  iconDots: [[5, 19]],
  anchors: 2,
  draw: ({ ctx, rect }, [a, b]) => {
    const [s, e] = extendLine(a, b, rect, false);
    strokeLine(ctx, s, e);
  },
  hit: ([a, b], p, _d, rect) => {
    const [s, e] = extendLine(a, b, rect, false);
    return distToSegment(p, s, e) <= HIT_PX;
  },
});

registerTool({
  id: "extended",
  name: "Extended line",
  group: "lines",
  icon: "M2 22 L22 2",
  iconDots: [[8, 16], [16, 8]],
  anchors: 2,
  draw: ({ ctx, rect }, [a, b]) => {
    const [s, e] = extendLine(a, b, rect, true);
    strokeLine(ctx, s, e);
  },
  hit: ([a, b], p, _d, rect) => {
    const [s, e] = extendLine(a, b, rect, true);
    return distToSegment(p, s, e) <= HIT_PX;
  },
});

registerTool({
  id: "hline",
  name: "Horizontal line",
  group: "lines",
  icon: "M3 12 H21",
  iconDots: [[12, 12]],
  shortcut: "Alt+H",
  anchors: 1,
  draw: ({ ctx, rect, formatPrice }, [a], d) => {
    strokeLine(ctx, { x: rect.left, y: a.y }, { x: rect.left + rect.width, y: a.y });
    ctx.save();
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillStyle = d.style.color;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(formatPrice(d.points[0].price), rect.left + rect.width - 4, a.y - 3);
    ctx.restore();
  },
  hit: ([a], p) => Math.abs(p.y - a.y) <= HIT_PX,
});

registerTool({
  id: "hray",
  name: "Horizontal ray",
  group: "lines",
  icon: "M6.5 12 H21",
  iconDots: [[5, 12]],
  shortcut: "Alt+J",
  anchors: 1,
  draw: ({ ctx, rect }, [a]) => strokeLine(ctx, a, { x: rect.left + rect.width, y: a.y }),
  hit: ([a], p) => p.x >= a.x - HIT_PX && Math.abs(p.y - a.y) <= HIT_PX,
});

registerTool({
  id: "vline",
  name: "Vertical line",
  group: "lines",
  icon: "M12 3 V21",
  iconDots: [[12, 12]],
  shortcut: "Alt+V",
  anchors: 1,
  draw: ({ ctx, rect }, [a]) => strokeLine(ctx, { x: a.x, y: rect.top }, { x: a.x, y: rect.top + rect.height }),
  hit: ([a], p) => Math.abs(p.x - a.x) <= HIT_PX,
});

/** Two anchors set the base line; the third sets the parallel line's offset. */
registerTool({
  id: "channel",
  name: "Parallel channel",
  group: "lines",
  icon: "M4.5 14.5 L14.5 4.5 M9.5 19.5 L19.5 9.5",
  iconDots: [[4, 15], [15, 4], [20, 9]],
  anchors: 3,
  draw: ({ ctx }, px) => {
    const [a, b] = px;
    strokeLine(ctx, a, b);
    if (px.length < 3) return;
    const off = offsetOf(px);
    const a2 = { x: a.x, y: a.y + off };
    const b2 = { x: b.x, y: b.y + off };
    strokeLine(ctx, a2, b2);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = 0.6;
    strokeLine(ctx, { x: a.x, y: a.y + off / 2 }, { x: b.x, y: b.y + off / 2 });
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b2.x, b2.y);
    ctx.lineTo(a2.x, a2.y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  },
  hit: (px, p) => {
    const [a, b] = px;
    if (distToSegment(p, a, b) <= HIT_PX) return true;
    if (px.length < 3) return false;
    const off = offsetOf(px);
    return distToSegment(p, { x: a.x, y: a.y + off }, { x: b.x, y: b.y + off }) <= HIT_PX;
  },
});

/** Vertical distance from the base line a→b to the third anchor, at its x. */
function offsetOf([a, b, c]: Px[]): number {
  const t = b.x === a.x ? 0 : (c.x - a.x) / (b.x - a.x);
  return c.y - (a.y + t * (b.y - a.y));
}
