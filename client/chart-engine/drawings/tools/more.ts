import { HIT_PX, distToSegment, extendLine, label, strokeLine } from "../geometry";
import { registerTool } from "../registry";

const EXT_LEVELS = [0, 0.618, 1, 1.618, 2.618];

/** Trend-based Fibonacci extension: A→B is the move, levels project from C. */
registerTool({
  id: "fibext",
  name: "Fib extension",
  group: "fibonacci",
  icon: "M4.6 17.6 L8.4 8.4 M9.6 8.6 L13.4 13.6 M15.5 15 H21 M15.5 10 H21 M15.5 5 H21",
  iconDots: [[4, 19], [9, 7], [14, 15]],
  anchors: 3,
  draw: ({ ctx, formatPrice, rect }, px, d) => {
    const [a, b, c] = px;
    ctx.save();
    ctx.setLineDash([3, 3]);
    strokeLine(ctx, a, b);
    if (c) strokeLine(ctx, b, c);
    ctx.restore();
    if (!c) return;
    const move = (d.points[1]?.price ?? 0) - d.points[0].price;
    const base = d.points[2]?.price ?? 0;
    const dy = b.y - a.y;
    ctx.save();
    ctx.font = "11px system-ui, sans-serif";
    ctx.textBaseline = "bottom";
    for (const lv of EXT_LEVELS) {
      const y = c.y + dy * lv;
      strokeLine(ctx, { x: c.x, y }, { x: rect.left + rect.width, y });
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(`${lv} (${formatPrice(base + move * lv)})`, c.x + 2, y - 2);
    }
    ctx.restore();
  },
  hit: (px, p) => {
    const [a, b, c] = px;
    if (distToSegment(p, a, b) <= HIT_PX) return true;
    if (!c) return false;
    const dy = b.y - a.y;
    return p.x >= c.x && EXT_LEVELS.some((lv) => Math.abs(p.y - (c.y + dy * lv)) <= HIT_PX);
  },
});

/** Andrews' pitchfork: median line from A through the middle of B–C, parallels through B and C. */
registerTool({
  id: "pitchfork",
  name: "Pitchfork",
  group: "fibonacci",
  icon: "M4.5 12 H21 M10.5 6 H21 M10.5 18 H21 M4 11 L8.5 6.5 M4 13 L8.5 17.5",
  iconDots: [[3, 12], [9, 6], [9, 18]],
  anchors: 3,
  draw: ({ ctx, rect }, px) => {
    const [a, b, c] = px;
    if (!c) return strokeLine(ctx, a, b);
    const m = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    const dir = { x: m.x - a.x, y: m.y - a.y };
    for (const start of [a, b, c]) {
      const [, end] = extendLine(start, { x: start.x + dir.x, y: start.y + dir.y }, rect, false);
      strokeLine(ctx, start, end);
    }
    ctx.save();
    ctx.globalAlpha = 0.5;
    strokeLine(ctx, b, c);
    ctx.restore();
  },
  hit: (px, p, _d, rect) => {
    const [a, b, c] = px;
    if (!c) return distToSegment(p, a, b) <= HIT_PX;
    const m = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    const dir = { x: m.x - a.x, y: m.y - a.y };
    return [a, b, c].some((s) => {
      const [, e] = extendLine(s, { x: s.x + dir.x, y: s.y + dir.y }, rect, false);
      return distToSegment(p, s, e) <= HIT_PX;
    });
  },
});

registerTool({
  id: "circle",
  name: "Circle",
  group: "shapes",
  icon: "M12 4 a8 8 0 1 0 0.01 0",
  iconDots: [[12, 12]],
  anchors: 2,
  draw: ({ ctx }, [a, b]) => {
    const rx = Math.abs(b.x - a.x);
    const ry = Math.abs(b.y - a.y);
    ctx.beginPath();
    ctx.ellipse(a.x, a.y, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
    ctx.restore();
    ctx.stroke();
  },
  hit: ([a, b], p) => {
    const rx = Math.max(1, Math.abs(b.x - a.x));
    const ry = Math.max(1, Math.abs(b.y - a.y));
    return ((p.x - a.x) / rx) ** 2 + ((p.y - a.y) / ry) ** 2 <= 1.1;
  },
});

registerTool({
  id: "crossline",
  name: "Cross line",
  group: "lines",
  icon: "M12 3 V21 M3 12 H21",
  iconDots: [[12, 12]],
  shortcut: "Alt+C",
  anchors: 1,
  draw: ({ ctx, rect }, [a]) => {
    strokeLine(ctx, { x: a.x, y: rect.top }, { x: a.x, y: rect.top + rect.height });
    strokeLine(ctx, { x: rect.left, y: a.y }, { x: rect.left + rect.width, y: a.y });
  },
  hit: ([a], p) => Math.abs(p.x - a.x) <= HIT_PX || Math.abs(p.y - a.y) <= HIT_PX,
});

registerTool({
  id: "pricelabel",
  name: "Price label",
  group: "annotation",
  icon: "M3 8 H15 L20 12 L15 16 H3 Z M7 12 H12",
  anchors: 1,
  draw: ({ ctx, formatPrice }, [a], d) => {
    ctx.beginPath();
    ctx.arc(a.x, a.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = d.style.color;
    ctx.fill();
    label(ctx, formatPrice(d.points[0].price), a.x + 8, a.y - 12, "#ffffff", d.style.color);
  },
  hit: ([a], p) => p.x >= a.x - HIT_PX && p.x <= a.x + 80 && p.y >= a.y - 24 && p.y <= a.y + HIT_PX,
});
