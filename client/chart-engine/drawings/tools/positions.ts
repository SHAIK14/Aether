import { label, strokeLine } from "../geometry";
import { registerTool } from "../registry";
import type { DrawContext, Drawing, Px } from "../types";

/** Long or short position: entry, target, stop (three clicks). Green zone to the target,
 * red zone to the stop, with % moves and the reward-to-risk ratio. */
function drawPosition(side: "long" | "short") {
  return ({ ctx, theme, formatPrice }: DrawContext, px: Px[], d: Drawing) => {
    const [e, t = px[0], st = px[0]] = px;
    const entry = d.points[0].price;
    const target = d.points[1]?.price ?? entry;
    const stop = d.points[2]?.price ?? entry;
    const left = e.x;
    const right = Math.max(t.x, st.x, e.x + 40);
    ctx.save();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = theme.up;
    ctx.fillRect(left, Math.min(e.y, t.y), right - left, Math.abs(t.y - e.y));
    ctx.fillStyle = theme.down;
    ctx.fillRect(left, Math.min(e.y, st.y), right - left, Math.abs(st.y - e.y));
    ctx.globalAlpha = 1;
    ctx.strokeStyle = theme.textStrong ?? theme.text;
    ctx.lineWidth = 1;
    strokeLine(ctx, { x: left, y: e.y }, { x: right, y: e.y });
    ctx.restore();
    const pct = (p: number) => ((p - entry) / entry) * 100;
    const risk = Math.abs(entry - stop);
    const reward = Math.abs(target - entry);
    const rr = risk > 0 ? reward / risk : 0;
    const mid = (left + right) / 2;
    const tPct = pct(target);
    const sPct = pct(stop);
    const wrongWay = side === "long" ? target < entry || stop > entry : target > entry || stop < entry;
    label(ctx, `Target ${formatPrice(target)} (${tPct >= 0 ? "+" : ""}${tPct.toFixed(2)}%)`, mid, t.y + (t.y < e.y ? -10 : 10), "#ffffff", theme.up, "center");
    label(ctx, `Stop ${formatPrice(stop)} (${sPct >= 0 ? "+" : ""}${sPct.toFixed(2)}%)`, mid, st.y + (st.y < e.y ? -10 : 10), "#ffffff", theme.down, "center");
    label(ctx, `${side === "long" ? "Long" : "Short"} ${formatPrice(entry)} · R:R ${rr.toFixed(2)}${wrongWay ? " · check sides" : ""}`, mid, e.y, theme.textStrong ?? "#000", theme.panel ?? theme.background, "center");
  };
}

function hitPosition(px: Px[], p: Px): boolean {
  const [e, t = px[0], st = px[0]] = px;
  const right = Math.max(t.x, st.x, e.x + 40);
  const top = Math.min(e.y, t.y, st.y);
  const bottom = Math.max(e.y, t.y, st.y);
  return p.x >= e.x && p.x <= right && p.y >= top && p.y <= bottom;
}

registerTool({
  id: "long",
  name: "Long position",
  group: "measure",
  icon: "M4 4 H20 V12 H4 Z M4 12 H20 V19 H4 Z M12 10 V6 M10 8 L12 6 L14 8",
  anchors: 3,
  draw: drawPosition("long"),
  hit: hitPosition,
});

registerTool({
  id: "short",
  name: "Short position",
  group: "measure",
  icon: "M4 5 H20 V12 H4 Z M4 12 H20 V20 H4 Z M12 14 V18 M10 16 L12 18 L14 16",
  anchors: 3,
  draw: drawPosition("short"),
  hit: hitPosition,
});

/** Time between two points: bars, calendar days. */
registerTool({
  id: "daterange",
  name: "Date range",
  group: "measure",
  icon: "M4 4 V20 M20 4 V20 M5 12 H19 M7.5 9 L4.5 12 L7.5 15 M16.5 9 L19.5 12 L16.5 15",
  anchors: 2,
  draw: ({ ctx }, [a, b], d, logicals) => {
    const x0 = Math.min(a.x, b.x);
    const x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y);
    const y1 = Math.max(a.y, b.y);
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = d.style.color;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
    strokeLine(ctx, { x: x0, y: (y0 + y1) / 2 }, { x: x1, y: (y0 + y1) / 2 });
    const bars = Math.round(Math.abs((logicals[1] ?? logicals[0]) - logicals[0]));
    const days = Math.round(Math.abs((d.points[1]?.time ?? d.points[0].time) - d.points[0].time) / 86400);
    label(ctx, `${bars} bars · ${days} days`, (x0 + x1) / 2, y1 + 12, "#ffffff", d.style.color, "center");
  },
  hit: ([a, b], p) => p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) - 6 && p.y <= Math.max(a.y, b.y) + 6,
});
