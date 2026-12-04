import { HIT_PX, distToSegment, label, strokeLine } from "../geometry";
import { registerTool } from "../registry";

registerTool({
  id: "rect",
  name: "Rectangle",
  group: "shapes",
  icon: "M5 6 H20 V18 H5 Z",
  iconDots: [[4, 6], [20, 18]],
  anchors: 2,
  draw: ({ ctx }, [a, b]) => {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    ctx.strokeRect(x, y, w, h);
  },
  hit: ([a, b], p) => {
    const inX = p.x >= Math.min(a.x, b.x) - HIT_PX && p.x <= Math.max(a.x, b.x) + HIT_PX;
    const inY = p.y >= Math.min(a.y, b.y) - HIT_PX && p.y <= Math.max(a.y, b.y) + HIT_PX;
    return inX && inY;
  },
});

registerTool({
  id: "arrow",
  name: "Arrow",
  group: "shapes",
  icon: "M5 19 L18.5 5.5 M18.5 5.5 H11.5 M18.5 5.5 V12.5",
  anchors: 2,
  draw: ({ ctx }, [a, b]) => {
    strokeLine(ctx, a, b);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = 10;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - len * Math.cos(ang - 0.45), b.y - len * Math.sin(ang - 0.45));
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - len * Math.cos(ang + 0.45), b.y - len * Math.sin(ang + 0.45));
    ctx.stroke();
  },
  hit: ([a, b], p) => distToSegment(p, a, b) <= HIT_PX,
});

/** Price and bar distance between two points: change, %, bars. */
registerTool({
  id: "measure",
  name: "Price range",
  group: "measure",
  icon: "M12 5 V19 M9 8 L12 5 L15 8 M9 16 L12 19 L15 16 M5 3 H19 M5 21 H19",
  anchors: 2,
  draw: ({ ctx, theme, formatPrice }, [a, b], d, logicals) => {
    const p0 = d.points[0].price;
    const p1 = d.points[1]?.price ?? p0;
    const up = p1 >= p0;
    const color = up ? theme.up : theme.down;
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = color;
    strokeLine(ctx, { x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y });
    ctx.restore();
    const change = p1 - p0;
    const pct = p0 === 0 ? 0 : (change / p0) * 100;
    const bars = Math.round(Math.abs((logicals[1] ?? logicals[0]) - logicals[0]));
    const text = `${change >= 0 ? "+" : ""}${formatPrice(change)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%) · ${bars} bars`;
    label(ctx, text, (a.x + b.x) / 2, up ? y - 12 : y + Math.abs(b.y - a.y) + 12, "#ffffff", color, "center");
  },
  hit: ([a, b], p) =>
    p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y),
});
