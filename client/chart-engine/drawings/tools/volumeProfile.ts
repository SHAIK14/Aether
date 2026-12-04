import { withAlpha } from "../../util/color";
import { label, strokeLine } from "../geometry";
import { registerTool } from "../registry";

const ROWS = 24;
const VALUE_AREA = 0.7;

/** Fixed-range volume profile: volume traded at each price level between two dates.
 * Each bar's volume is spread evenly over its high–low range. POC = busiest level;
 * value area = the levels around the POC holding 70% of the volume. */
registerTool({
  id: "vprofile",
  name: "Volume profile (fixed range)",
  group: "measure",
  icon: "M4 3 V21 M4 6 H11 M4 9 H16 M4 12 H20 M4 15 H13 M4 18 H8",
  anchors: 2,
  draw: ({ ctx, theme, barsBetween, priceToY, formatPrice }, [a, b], d) => {
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    const bars = barsBetween(d.points[0].time, d.points[1]?.time ?? d.points[0].time);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.globalAlpha = 0.5;
    strokeLine(ctx, { x: left, y: Math.min(a.y, b.y) - 2000 }, { x: left, y: Math.max(a.y, b.y) + 2000 });
    strokeLine(ctx, { x: right, y: Math.min(a.y, b.y) - 2000 }, { x: right, y: Math.max(a.y, b.y) + 2000 });
    ctx.restore();
    if (bars.length < 2) return;
    const hi = Math.max(...bars.map((x) => x.high));
    const lo = Math.min(...bars.map((x) => x.low));
    if (!(hi > lo)) return;
    const step = (hi - lo) / ROWS;
    const vol = new Array<number>(ROWS).fill(0);
    for (const bar of bars) {
      const v = bar.volume ?? 0;
      const range = Math.max(bar.high - bar.low, step / 10);
      for (let r = 0; r < ROWS; r++) {
        const top = lo + (r + 1) * step;
        const bottom = lo + r * step;
        const overlap = Math.max(0, Math.min(top, bar.high) - Math.max(bottom, bar.low));
        vol[r] += (v * overlap) / range;
      }
    }
    const total = vol.reduce((x, y) => x + y, 0);
    const poc = vol.indexOf(Math.max(...vol));
    // Grow the value area outward from the POC, taking the busier neighbour each time.
    let inArea = vol[poc];
    let up = poc;
    let down = poc;
    while (inArea < total * VALUE_AREA && (up < ROWS - 1 || down > 0)) {
      const nextUp = up < ROWS - 1 ? vol[up + 1] : -1;
      const nextDown = down > 0 ? vol[down - 1] : -1;
      if (nextUp >= nextDown) inArea += vol[++up];
      else inArea += vol[--down];
    }
    const width = right - left;
    const max = vol[poc] || 1;
    for (let r = 0; r < ROWS; r++) {
      const y0 = priceToY(lo + (r + 1) * step);
      const y1 = priceToY(lo + r * step);
      if (y0 == null || y1 == null) continue;
      const w = (vol[r] / max) * width * 0.7;
      const inside = r >= down && r <= up;
      ctx.fillStyle = withAlpha(r === poc ? theme.down : inside ? (theme.accent ?? "#2962ff") : theme.text, r === poc ? 0.75 : inside ? 0.45 : 0.25);
      ctx.fillRect(left, Math.min(y0, y1) + 0.5, w, Math.max(1, Math.abs(y1 - y0) - 1));
    }
    const pocY = priceToY(lo + (poc + 0.5) * step);
    if (pocY != null) {
      ctx.save();
      ctx.strokeStyle = theme.down;
      ctx.lineWidth = 1;
      strokeLine(ctx, { x: left, y: pocY }, { x: right, y: pocY });
      ctx.restore();
      label(ctx, `POC ${formatPrice(lo + (poc + 0.5) * step)}`, right, pocY, "#ffffff", theme.down, "right");
    }
  },
  // Grab it by its two edge lines, so the chart still pans inside the range.
  hit: ([a, b], p) => Math.abs(p.x - a.x) <= 6 || Math.abs(p.x - (b?.x ?? a.x)) <= 6,
});
