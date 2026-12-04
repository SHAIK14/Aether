/** Lines and geometry: info line, trend angle, polyline, regression trend, anchored VWAP,
 * Fibonacci fan / time zones / channel / circles, Schiff pitchfork, Gann fan and box. */

import { HIT_PX, distToSegment, extendLine, label, strokeLine } from "../geometry";
import { registerTool } from "../registry";
import type { Px } from "../types";
import { insideBox, nearPath, path, pctText, ray, tag } from "./helpers";

const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

registerTool({
  id: "infoline",
  name: "Info line",
  group: "lines",
  icon: "M5.5 18.5 L18.5 5.5 M13 18 H20 M13 15 H18",
  iconDots: [[5, 19], [19, 5]],
  anchors: 2,
  draw: ({ ctx, formatPrice }, [a, b = a], d, logicals) => {
    strokeLine(ctx, a, b);
    const p0 = d.points[0].price;
    const p1 = d.points[1]?.price ?? p0;
    const bars = Math.round((logicals[1] ?? logicals[0]) - logicals[0]);
    const angle = (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;
    tag(ctx, `${p1 - p0 >= 0 ? "+" : ""}${formatPrice(p1 - p0)} (${pctText(p0, p1)}) · ${bars} bars · ${angle.toFixed(1)}°`, { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) }, d.style.color, -14);
  },
  hit: ([a, b = a], p) => distToSegment(p, a, b) <= HIT_PX,
});

registerTool({
  id: "trendangle",
  name: "Trend angle",
  group: "lines",
  icon: "M5 19 L19 6 M5 19 H20 M11 19 A6 6 0 0 0 9.6 15.2",
  iconDots: [[5, 19], [19, 6]],
  anchors: 2,
  draw: ({ ctx }, [a, b = a], d) => {
    strokeLine(ctx, a, b);
    ctx.save();
    ctx.setLineDash([3, 3]);
    strokeLine(ctx, a, { x: a.x + Math.max(60, Math.abs(b.x - a.x)), y: a.y });
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 30, Math.min(0, ang), Math.max(0, ang));
    ctx.stroke();
    ctx.restore();
    label(ctx, `${(-ang * 180 / Math.PI).toFixed(1)}°`, a.x + 36, a.y + (ang < 0 ? -10 : 10), "#ffffff", d.style.color);
  },
  hit: ([a, b = a], p) => distToSegment(p, a, b) <= HIT_PX,
});

registerTool({
  id: "polyline",
  name: "Path (double-click to finish)",
  group: "lines",
  icon: "M3 18 L9 9 L14 14 L21 5",
  iconDots: [[3, 18], [9, 9], [14, 14], [21, 5]],
  anchors: -1,
  draw: ({ ctx }, px) => path(ctx, px),
  hit: (px, p) => nearPath(px, p),
});

registerTool({
  id: "regression",
  name: "Regression trend",
  group: "lines",
  icon: "M4 15 L20 7 M4 11 L20 3 M4 19 L20 11",
  iconDots: [[4, 15], [20, 7]],
  anchors: 2,
  draw: ({ ctx, barsBetween, timeToX, priceToY }, px, d) => {
    const t0 = d.points[0].time;
    const t1 = d.points[1]?.time ?? t0;
    const bars = barsBetween(Math.min(t0, t1), Math.max(t0, t1));
    if (bars.length < 3) return void strokeLine(ctx, px[0], px[1] ?? px[0]);
    const n = bars.length;
    const xm = (n - 1) / 2;
    const ym = bars.reduce((s, b) => s + b.close, 0) / n;
    let sxy = 0;
    let sxx = 0;
    bars.forEach((b, i) => {
      sxy += (i - xm) * (b.close - ym);
      sxx += (i - xm) ** 2;
    });
    const m = sxy / sxx;
    const fit = (i: number) => ym + m * (i - xm);
    const sd = Math.sqrt(bars.reduce((s, b, i) => s + (b.close - fit(i)) ** 2, 0) / n);
    const x0 = timeToX(bars[0].time);
    const x1 = timeToX(bars[n - 1].time);
    if (x0 == null || x1 == null) return;
    for (const [k, dash] of [[0, false], [2, true], [-2, true]] as const) {
      const y0 = priceToY(fit(0) + k * sd);
      const y1 = priceToY(fit(n - 1) + k * sd);
      if (y0 == null || y1 == null) continue;
      ctx.save();
      if (dash) ctx.setLineDash([5, 4]);
      strokeLine(ctx, { x: x0, y: y0 }, { x: x1, y: y1 });
      ctx.restore();
    }
  },
  hit: ([a, b = a], p) => distToSegment(p, a, b) <= HIT_PX * 3,
});

registerTool({
  id: "avwap",
  name: "Anchored VWAP",
  group: "lines",
  icon: "M4 18 C8 16 9 9 13 10 C16 11 17 7 21 6 M4 21 V15",
  iconDots: [[4, 18]],
  anchors: 1,
  draw: ({ ctx, barsBetween, timeToX, priceToY }, [a], d) => {
    const bars = barsBetween(d.points[0].time, Number.MAX_SAFE_INTEGER);
    let pv = 0;
    let v = 0;
    let p2v = 0;
    const mid: Px[] = [];
    const up: Px[] = [];
    const dn: Px[] = [];
    for (const b of bars) {
      const tp = (b.high + b.low + b.close) / 3;
      const vol = b.volume ?? 1;
      pv += tp * vol;
      v += vol;
      p2v += tp * tp * vol;
      const vw = pv / v;
      const sd = Math.sqrt(Math.max(0, p2v / v - vw * vw));
      const x = timeToX(b.time);
      const y = priceToY(vw);
      if (x == null || y == null) continue;
      mid.push({ x, y });
      const yu = priceToY(vw + sd);
      const yd = priceToY(vw - sd);
      if (yu != null) up.push({ x, y: yu });
      if (yd != null) dn.push({ x, y: yd });
    }
    ctx.save();
    ctx.lineWidth = Math.max(2, d.style.width);
    path(ctx, mid);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    path(ctx, up);
    path(ctx, dn);
    ctx.restore();
    label(ctx, "AVWAP", a.x + 4, a.y + 14, "#ffffff", d.style.color);
  },
  hit: ([a], p) => Math.hypot(a.x - p.x, a.y - p.y) <= HIT_PX + 4,
});

registerTool({
  id: "fibfan",
  name: "Fib speed fan",
  group: "fibonacci",
  icon: "M4 20 L20 4 M4 20 L20 9 M4 20 L20 14 M4 20 L20 19",
  iconDots: [[4, 20], [20, 4]],
  anchors: 2,
  draw: ({ ctx, rect }, [a, b = a]) => {
    for (const lv of FIB.slice(1)) {
      const end = ray(a, { x: b.x, y: a.y + (b.y - a.y) * lv }, 4 * (rect.width + rect.height));
      ctx.save();
      ctx.globalAlpha = lv === 1 ? 1 : 0.7;
      strokeLine(ctx, a, end);
      ctx.restore();
      label(ctx, String(lv), b.x + 4, a.y + (b.y - a.y) * lv, ctx.strokeStyle as string, "transparent");
    }
  },
  hit: ([a, b = a], p) => FIB.slice(1).some((lv) => distToSegment(p, a, ray(a, { x: b.x, y: a.y + (b.y - a.y) * lv })) <= HIT_PX),
});

const FIB_TIME = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89];

registerTool({
  id: "fibtime",
  name: "Fib time zones",
  group: "fibonacci",
  icon: "M4 4 V20 M7 4 V20 M10 4 V20 M14 4 V20 M20 4 V20",
  iconDots: [[4, 12], [7, 12]],
  anchors: 2,
  draw: ({ ctx, rect }, [a, b = a]) => {
    const unit = b.x - a.x;
    if (Math.abs(unit) < 1) return;
    for (const f of FIB_TIME) {
      const x = a.x + unit * f;
      if (x < rect.left - 2 || x > rect.left + rect.width + 2) continue;
      strokeLine(ctx, { x, y: rect.top }, { x, y: rect.top + rect.height });
      label(ctx, String(f), x + 3, rect.top + 12, ctx.strokeStyle as string, "transparent");
    }
  },
  hit: ([a, b = a], p) => FIB_TIME.some((f) => Math.abs(p.x - (a.x + (b.x - a.x) * f)) <= HIT_PX),
});

registerTool({
  id: "fibchannel",
  name: "Fib channel",
  group: "fibonacci",
  icon: "M3 15 L15 3 M6 18 L18 6 M9 21 L21 9",
  iconDots: [[3, 15], [15, 3], [9, 21]],
  anchors: 3,
  draw: ({ ctx, rect }, [a, b = a, c = b]) => {
    // Offset of c from line a-b, applied at Fibonacci multiples.
    const dx = c.x - a.x;
    const dy = c.y - a.y;
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const len2 = ux * ux + uy * uy || 1;
    const t = (dx * ux + dy * uy) / len2;
    const off = { x: dx - t * ux, y: dy - t * uy };
    for (const lv of [0, 0.382, 0.618, 1, 1.618]) {
      const p0 = { x: a.x + off.x * lv, y: a.y + off.y * lv };
      const p1 = { x: b.x + off.x * lv, y: b.y + off.y * lv };
      const [s, e] = extendLine(p0, p1, rect, false);
      ctx.save();
      ctx.globalAlpha = lv === 0 || lv === 1 ? 1 : 0.6;
      strokeLine(ctx, s, e);
      ctx.restore();
      label(ctx, String(lv), p0.x - 4, p0.y, ctx.strokeStyle as string, "transparent", "right");
    }
  },
  hit: ([a, b = a, c = b], p) => distToSegment(p, a, ray(a, b)) <= HIT_PX || distToSegment(p, c, ray(c, { x: c.x + b.x - a.x, y: c.y + b.y - a.y })) <= HIT_PX,
});

registerTool({
  id: "fibcircles",
  name: "Fib circles",
  group: "fibonacci",
  icon: "M12 12 m-3 0 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0 M12 12 m-6 0 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0 M12 12 m-9 0 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0",
  iconDots: [[12, 12]],
  anchors: 2,
  draw: ({ ctx }, [a, b = a]) => {
    const r = Math.hypot(b.x - a.x, b.y - a.y);
    for (const lv of [0.382, 0.618, 1, 1.618, 2.618]) {
      ctx.beginPath();
      ctx.arc(a.x, a.y, r * lv, 0, Math.PI * 2);
      ctx.save();
      ctx.globalAlpha = lv === 1 ? 1 : 0.6;
      ctx.stroke();
      ctx.restore();
    }
  },
  hit: ([a, b = a], p) => {
    const r = Math.hypot(b.x - a.x, b.y - a.y);
    const dist = Math.hypot(p.x - a.x, p.y - a.y);
    return [0.382, 0.618, 1, 1.618, 2.618].some((lv) => Math.abs(dist - r * lv) <= HIT_PX);
  },
});

registerTool({
  id: "schiff",
  name: "Schiff pitchfork",
  group: "fibonacci",
  icon: "M7 15 H21 M10.5 8 H21 M10.5 20 H21 M4 18 L9 7",
  iconDots: [[4, 18], [9, 7], [10, 20]],
  anchors: 3,
  draw: ({ ctx, rect }, [p0, p1 = p0, p2 = p1]) => {
    const origin = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    const m = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const far = 4 * (rect.width + rect.height);
    const dir = { x: m.x - origin.x, y: m.y - origin.y };
    const along = (from: Px) => ray(from, { x: from.x + dir.x, y: from.y + dir.y }, far);
    strokeLine(ctx, origin, along(origin));
    strokeLine(ctx, p1, along(p1));
    strokeLine(ctx, p2, along(p2));
    ctx.save();
    ctx.setLineDash([3, 3]);
    strokeLine(ctx, p1, p2);
    strokeLine(ctx, p0, origin);
    ctx.restore();
  },
  hit: ([p0, p1 = p0, p2 = p1], p) => {
    const origin = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    const m = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    return distToSegment(p, origin, ray(origin, m)) <= HIT_PX || distToSegment(p, p1, p2) <= HIT_PX;
  },
});

const GANN = [
  [8, "1×8"],
  [4, "1×4"],
  [3, "1×3"],
  [2, "1×2"],
  [1, "1×1"],
  [0.5, "2×1"],
  [1 / 3, "3×1"],
  [0.25, "4×1"],
  [0.125, "8×1"],
] as const;

registerTool({
  id: "gannfan",
  name: "Gann fan",
  group: "gann",
  icon: "M4 20 L20 4 M4 20 L12 4 M4 20 L20 12 M4 20 L8 4 M4 20 L20 16",
  iconDots: [[4, 20], [20, 4]],
  anchors: 2,
  draw: ({ ctx, rect }, [a, b = a]) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    for (const [k, name] of GANN) {
      const end = ray(a, { x: a.x + dx, y: a.y + dy * k }, 4 * (rect.width + rect.height));
      ctx.save();
      ctx.globalAlpha = k === 1 ? 1 : 0.55;
      strokeLine(ctx, a, end);
      ctx.restore();
      label(ctx, name, a.x + dx + 4, a.y + dy * k, ctx.strokeStyle as string, "transparent");
    }
  },
  hit: ([a, b = a], p) => GANN.some(([k]) => distToSegment(p, a, ray(a, { x: b.x, y: a.y + (b.y - a.y) * k })) <= HIT_PX),
});

registerTool({
  id: "gannbox",
  name: "Gann box",
  group: "gann",
  icon: "M4 4 H20 V20 H4 Z M4 12 H20 M12 4 V20 M4 8 H20 M8 4 V20 M4 4 L20 20",
  iconDots: [[4, 20], [20, 4]],
  anchors: 2,
  draw: ({ ctx }, [a, b = a]) => {
    const levels = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.restore();
    for (const lv of levels) {
      const x = a.x + (b.x - a.x) * lv;
      const y = a.y + (b.y - a.y) * lv;
      ctx.save();
      ctx.globalAlpha = lv === 0 || lv === 1 ? 1 : 0.45;
      strokeLine(ctx, { x, y: a.y }, { x, y: b.y });
      strokeLine(ctx, { x: a.x, y }, { x: b.x, y });
      ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha = 0.6;
    strokeLine(ctx, a, b);
    strokeLine(ctx, { x: a.x, y: b.y }, { x: b.x, y: a.y });
    ctx.restore();
  },
  hit: ([a, b = a], p) => insideBox(a, b, p),
});
