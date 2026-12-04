import { HIT_PX, distToSegment, strokeLine } from "../geometry";
import { registerTool } from "../registry";

const LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];

/** Retracement levels between two anchors: level 0 at the second anchor, 1 at the first. */
registerTool({
  id: "fib",
  name: "Fibonacci retracement",
  group: "fibonacci",
  icon: "M3 5 H21 M3 9.67 H21 M3 14.33 H21 M3 19 H21 M6.2 17.8 L17.8 6.2",
  iconDots: [[5, 19], [19, 5]],
  shortcut: "Alt+F",
  anchors: 2,
  draw: ({ ctx, formatPrice }, [a, b], d) => {
    const p0 = d.points[0].price;
    const p1 = d.points[1]?.price ?? p0;
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    ctx.save();
    ctx.setLineDash([]);
    ctx.font = "11px system-ui, sans-serif";
    ctx.textBaseline = "bottom";
    for (const lv of LEVELS) {
      const y = b.y + (a.y - b.y) * lv;
      ctx.globalAlpha = lv === 0 || lv === 1 ? 1 : 0.75;
      strokeLine(ctx, { x: left, y }, { x: right, y });
      const price = p1 + (p0 - p1) * lv;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(`${lv} (${formatPrice(price)})`, left + 2, y - 2);
    }
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([3, 3]);
    strokeLine(ctx, a, b);
    ctx.restore();
  },
  hit: ([a, b], p) => {
    const left = Math.min(a.x, b.x) - HIT_PX;
    const right = Math.max(a.x, b.x) + HIT_PX;
    if (p.x < left || p.x > right) return false;
    if (distToSegment(p, a, b) <= HIT_PX) return true;
    return LEVELS.some((lv) => Math.abs(p.y - (b.y + (a.y - b.y) * lv)) <= HIT_PX);
  },
});
