/** Shapes, notes, measure and brushes: ellipse, triangle, curve, callout, note, arrow
 * marks, signpost, forecast, date-and-price range, bars pattern, cycle lines, sine line,
 * brush, highlighter. */

import { HIT_PX, distToSegment, label, strokeLine } from "../geometry";
import { registerTool } from "../registry";
import type { Px } from "../types";
import { fillPath, insideBox, nearPath, path, pctText } from "./helpers";

registerTool({
  id: "ellipse",
  name: "Ellipse",
  group: "shapes",
  icon: "M12 6 C17 6 21 8.7 21 12 C21 15.3 17 18 12 18 C7 18 3 15.3 3 12 C3 8.7 7 6 12 6 Z",
  iconDots: [[3, 6], [21, 18]],
  anchors: 2,
  draw: ({ ctx }, [a, b = a]) => {
    ctx.beginPath();
    ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fill();
    ctx.restore();
    ctx.stroke();
  },
  hit: ([a, b = a], p) => {
    const rx = Math.abs(b.x - a.x) / 2 || 1;
    const ry = Math.abs(b.y - a.y) / 2 || 1;
    const v = ((p.x - (a.x + b.x) / 2) / rx) ** 2 + ((p.y - (a.y + b.y) / 2) / ry) ** 2;
    return v <= 1.1;
  },
});

registerTool({
  id: "triangle",
  name: "Triangle",
  group: "shapes",
  icon: "M12 4 L21 19 H3 Z",
  iconDots: [[12, 4], [21, 19], [3, 19]],
  anchors: 3,
  draw: ({ ctx }, px) => {
    fillPath(ctx, px);
    path(ctx, px, px.length === 3);
  },
  hit: (px, p) => nearPath(px, p, true),
});

registerTool({
  id: "curve",
  name: "Curve",
  group: "shapes",
  icon: "M4 18 Q10 2 20 16",
  iconDots: [[4, 18], [20, 16]],
  anchors: 3,
  draw: ({ ctx }, [a, c = a, b = c]) => {
    // Clicks: start, end, then the bend.
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(b.x, b.y, c.x, c.y);
    ctx.stroke();
  },
  hit: ([a, c = a, b = c], p) => {
    for (let i = 0; i < 20; i++) {
      const t0 = i / 20;
      const t1 = (i + 1) / 20;
      const q = (t: number) => ({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * b.x + t * t * c.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * b.y + t * t * c.y });
      if (distToSegment(p, q(t0), q(t1)) <= HIT_PX) return true;
    }
    return false;
  },
});

function textBox(ctx: CanvasRenderingContext2D, text: string, at: Px, color: string, bg: string, fontSize: number): { w: number; h: number } {
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
  const lines = text.split("\n");
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
  const h = lines.length * (fontSize + 4) + 10;
  ctx.fillStyle = bg;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.roundRect(at.x, at.y, w, h, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textBaseline = "top";
  lines.forEach((l, i) => ctx.fillText(l, at.x + 8, at.y + 6 + i * (fontSize + 4)));
  ctx.restore();
  return { w, h };
}

registerTool({
  id: "callout",
  name: "Callout",
  group: "annotation",
  icon: "M4 4 H20 V14 H11 L6 20 V14 H4 Z",
  anchors: 2,
  defaultStyle: { text: "Note", fontSize: 13 },
  draw: ({ ctx, theme }, [a, b = a], d) => {
    strokeLine(ctx, a, b);
    textBox(ctx, d.style.text || "Note", { x: b.x, y: b.y - 12 }, d.style.color, theme.panel ?? theme.background, d.style.fontSize ?? 13);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 3, 0, Math.PI * 2);
    ctx.fill();
  },
  hit: ([a, b = a], p) => distToSegment(p, a, b) <= HIT_PX || insideBox(b, { x: b.x + 160, y: b.y + 30 }, p, 0),
});

registerTool({
  id: "note",
  name: "Note",
  group: "annotation",
  icon: "M5 4 H19 V15 L14 20 H5 Z M14 20 V15 H19",
  anchors: 1,
  defaultStyle: { text: "Note", fontSize: 13 },
  draw: ({ ctx, theme }, [a], d) => {
    textBox(ctx, d.style.text || "Note", { x: a.x, y: a.y }, d.style.color, theme.panel ?? theme.background, d.style.fontSize ?? 13);
  },
  hit: ([a], p) => insideBox(a, { x: a.x + 160, y: a.y + 30 }, p, 0),
});

registerTool({
  id: "signpost",
  name: "Signpost",
  group: "annotation",
  icon: "M12 21 V9 M6 3 H18 L20 6 L18 9 H6 Z",
  anchors: 1,
  defaultStyle: { text: "Idea", fontSize: 12 },
  draw: ({ ctx, theme }, [a], d) => {
    strokeLine(ctx, a, { x: a.x, y: a.y - 40 });
    textBox(ctx, d.style.text || "Idea", { x: a.x - 10, y: a.y - 66 }, d.style.color, theme.panel ?? theme.background, d.style.fontSize ?? 12);
  },
  hit: ([a], p) => insideBox({ x: a.x - 10, y: a.y - 66 }, { x: a.x + 120, y: a.y }, p, 0),
});

for (const dir of ["up", "down"] as const) {
  registerTool({
    id: `mark${dir}`,
    name: dir === "up" ? "Arrow mark up" : "Arrow mark down",
    group: "annotation",
    icon: dir === "up" ? "M12 4 L19 12 H15 V20 H9 V12 H5 Z" : "M12 20 L19 12 H15 V4 H9 V12 H5 Z",
    anchors: 1,
    defaultStyle: { color: dir === "up" ? "#16a34a" : "#dc2626" },
    draw: ({ ctx }, [a]) => {
      const s = dir === "up" ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + 9, a.y + 10 * s);
      ctx.lineTo(a.x + 4, a.y + 10 * s);
      ctx.lineTo(a.x + 4, a.y + 22 * s);
      ctx.lineTo(a.x - 4, a.y + 22 * s);
      ctx.lineTo(a.x - 4, a.y + 10 * s);
      ctx.lineTo(a.x - 9, a.y + 10 * s);
      ctx.closePath();
      ctx.fill();
    },
    hit: ([a], p) => Math.abs(p.x - a.x) <= 10 && (dir === "up" ? p.y >= a.y - 2 && p.y <= a.y + 24 : p.y <= a.y + 2 && p.y >= a.y - 24),
  });
}

registerTool({
  id: "forecast",
  name: "Forecast",
  group: "measure",
  icon: "M4 18 L11 12 M11 12 L20 5 M17 5 H20 V8",
  iconDots: [[4, 18], [11, 12]],
  anchors: 2,
  draw: ({ ctx }, [a, b = a], d, logicals) => {
    ctx.save();
    ctx.setLineDash([6, 4]);
    strokeLine(ctx, a, b);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
    ctx.stroke();
    const p0 = d.points[0].price;
    const p1 = d.points[1]?.price ?? p0;
    const bars = Math.round((logicals[1] ?? logicals[0]) - logicals[0]);
    label(ctx, `${pctText(p0, p1)} in ${bars} bars`, b.x + 8, b.y, "#ffffff", d.style.color);
  },
  hit: ([a, b = a], p) => distToSegment(p, a, b) <= HIT_PX,
});

registerTool({
  id: "dprange",
  name: "Date and price range",
  group: "measure",
  icon: "M4 4 H20 V20 H4 Z M12 7 V17 M7 12 H17",
  anchors: 2,
  draw: ({ ctx, formatPrice, theme }, [a, b = a], d, logicals) => {
    const p0 = d.points[0].price;
    const p1 = d.points[1]?.price ?? p0;
    const color = p1 >= p0 ? theme.up : theme.down;
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = color;
    ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = color;
    strokeLine(ctx, { x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y });
    strokeLine(ctx, { x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 });
    ctx.restore();
    const bars = Math.round(Math.abs((logicals[1] ?? logicals[0]) - logicals[0]));
    const days = Math.round(Math.abs((d.points[1]?.time ?? d.points[0].time) - d.points[0].time) / 86400);
    label(ctx, `${p1 - p0 >= 0 ? "+" : ""}${formatPrice(p1 - p0)} (${pctText(p0, p1)}) · ${bars} bars, ${days}d`, (a.x + b.x) / 2, Math.max(a.y, b.y) + 12, "#ffffff", color, "center");
  },
  hit: ([a, b = a], p) => insideBox(a, b, p, 0),
});

registerTool({
  id: "barspattern",
  name: "Bars pattern (copy bars)",
  group: "measure",
  icon: "M5 6 V14 M4 8 H6 V12 H4 Z M9 4 V12 M14 10 V18 M13 12 H15 V16 H13 Z M18 8 V16",
  iconDots: [[5, 10], [9, 8], [14, 14]],
  anchors: 3,
  draw: ({ ctx, barsBetween, timeToX, priceToY, theme }, px, d) => {
    // Clicks: first bar, last bar, where to paste. The copy keeps its shape.
    if (px.length < 3) return void path(ctx, px);
    const [t0, t1] = [d.points[0].time, d.points[1].time].sort((x, y) => x - y);
    const bars = barsBetween(t0, t1);
    if (!bars.length) return;
    const x0 = timeToX(bars[0].time);
    if (x0 == null) return;
    const dx = px[2].x - x0;
    const dp = d.points[2].price - bars[0].open;
    const step = bars.length > 1 ? ((timeToX(bars[bars.length - 1].time) ?? x0) - x0) / (bars.length - 1) : 6;
    const w = Math.max(1, step * 0.6);
    ctx.save();
    ctx.globalAlpha = 0.55;
    for (const b of bars) {
      const x = (timeToX(b.time) ?? x0) + dx;
      const [yo, yc, yh, yl] = [b.open, b.close, b.high, b.low].map((v) => priceToY(v + dp));
      if (yo == null || yc == null || yh == null || yl == null) continue;
      ctx.strokeStyle = ctx.fillStyle = b.close >= b.open ? theme.up : theme.down;
      strokeLine(ctx, { x, y: yh }, { x, y: yl });
      ctx.fillRect(x - w / 2, Math.min(yo, yc), w, Math.max(1, Math.abs(yc - yo)));
    }
    ctx.restore();
  },
  hit: (px, p) => (px[2] ? Math.hypot(px[2].x - p.x, px[2].y - p.y) <= 12 : false) || nearPath(px.slice(0, 2), p),
});

registerTool({
  id: "cyclelines",
  name: "Cycle lines",
  group: "measure",
  icon: "M4 4 V20 M9 4 V20 M14 4 V20 M19 4 V20",
  iconDots: [[4, 12], [9, 12]],
  anchors: 2,
  draw: ({ ctx, rect }, [a, b = a]) => {
    const step = b.x - a.x;
    if (Math.abs(step) < 4) return;
    for (let x = a.x, i = 0; x <= rect.left + rect.width && i < 400; x += Math.abs(step), i++) strokeLine(ctx, { x, y: rect.top }, { x, y: rect.top + rect.height });
  },
  hit: ([a, b = a], p) => {
    const step = Math.abs(b.x - a.x);
    if (step < 4 || p.x < a.x - HIT_PX) return false;
    const r = (p.x - a.x) % step;
    return r <= HIT_PX || step - r <= HIT_PX;
  },
});

registerTool({
  id: "sine",
  name: "Sine line",
  group: "measure",
  icon: "M2 12 C5 2 8 2 11 12 C14 22 17 22 20 12",
  iconDots: [[5, 5], [17, 19]],
  anchors: 2,
  draw: ({ ctx, rect }, [a, b = a]) => {
    // a = a crest, b = the next trough: half a cycle.
    const half = b.x - a.x;
    if (Math.abs(half) < 4) return;
    const amp = (b.y - a.y) / 2;
    const midY = (a.y + b.y) / 2;
    ctx.beginPath();
    for (let x = rect.left; x <= rect.left + rect.width; x += 2) {
      const y = midY - amp * Math.cos((Math.PI * (x - a.x)) / half);
      if (x === rect.left) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  },
  hit: ([a, b = a], p) => {
    const half = b.x - a.x;
    if (Math.abs(half) < 4) return false;
    const y = (a.y + b.y) / 2 - ((b.y - a.y) / 2) * Math.cos((Math.PI * (p.x - a.x)) / half);
    return Math.abs(y - p.y) <= HIT_PX;
  },
});

/** Smooth a freehand stroke with quadratic curves through midpoints. */
function smooth(ctx: CanvasRenderingContext2D, px: Px[]) {
  if (px.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(px[0].x, px[0].y);
  for (let i = 1; i < px.length - 1; i++) ctx.quadraticCurveTo(px[i].x, px[i].y, (px[i].x + px[i + 1].x) / 2, (px[i].y + px[i + 1].y) / 2);
  ctx.lineTo(px[px.length - 1].x, px[px.length - 1].y);
  ctx.stroke();
}

registerTool({
  id: "brush",
  name: "Brush",
  group: "brush",
  icon: "M4 19 C6 14 9 17 11 12 C13 7 17 9 20 4",
  anchors: 0,
  draw: ({ ctx }, px) => {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    smooth(ctx, px);
  },
  hit: (px, p) => nearPath(px, p),
});

registerTool({
  id: "highlighter",
  name: "Highlighter",
  group: "brush",
  icon: "M5 17 L15 7 L18 10 L8 20 H5 Z M3 21 H21",
  anchors: 0,
  defaultStyle: { color: "#facc15", width: 4 },
  draw: ({ ctx }, px) => {
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 14;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    smooth(ctx, px);
  },
  hit: (px, p) => px.some((q, i) => i > 0 && distToSegment(p, px[i - 1], q) <= 9),
});
