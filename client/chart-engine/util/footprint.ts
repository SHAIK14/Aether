/** Footprint painter: inside each bar, sell × buy volume per price row, coloured where one
 * side outweighs the other 3:1, with the bar's point of control boxed. Drawn only when
 * bars are wide enough to read; otherwise a hint to zoom in. */

import type { DrawContext } from "../drawings/types";
import type { Bar } from "../types";
import { floorIndex } from "./bars";
import { withAlpha } from "./color";

const MIN_BAR_PX = 56;
const ROW_PX = 13;
const NICE = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

const compact = (v: number) => (v >= 1e7 ? `${(v / 1e7).toFixed(1)}Cr` : v >= 1e5 ? `${(v / 1e5).toFixed(1)}L` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : `${Math.round(v)}`);

export function paintFootprint(dc: DrawContext, bars: Bar[]): void {
  const { ctx, rect, theme, timeToX, priceToY } = dc;
  const withFp = bars.filter((b) => b.footprint?.length);
  if (!withFp.length) {
    label(dc, "Footprint needs live order flow (admin, intraday, market hours)");
    return;
  }
  // Bar width from two neighbours on screen.
  const lastIdx = bars.length - 1;
  const x1 = timeToX(bars[lastIdx].time);
  const x0 = lastIdx > 0 ? timeToX(bars[lastIdx - 1].time) : null;
  const barPx = x1 != null && x0 != null ? Math.abs(x1 - x0) : 0;
  if (barPx < MIN_BAR_PX) {
    label(dc, "Zoom in to read the footprint");
    return;
  }
  // Row size: a round price step that is at least ROW_PX tall.
  const yA = priceToY(withFp[withFp.length - 1].high);
  const yB = priceToY(withFp[withFp.length - 1].low);
  const pricePerPx = yA != null && yB != null && yA !== yB ? (withFp[withFp.length - 1].high - withFp[withFp.length - 1].low) / Math.abs(yB - yA) : 0.05;
  const row = NICE.find((n) => n / pricePerPx >= ROW_PX) ?? NICE[NICE.length - 1];
  ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const from = Math.max(0, floorIndex(bars, bars[0].time));
  for (let i = from; i < bars.length; i++) {
    const b = bars[i];
    if (!b.footprint?.length) continue;
    const x = timeToX(b.time);
    if (x == null || x < rect.left - barPx || x > rect.left + rect.width + barPx) continue;
    const rows = new Map<number, [number, number]>();
    for (const [p, buy, sell] of b.footprint) {
      const k = Math.floor(p / row + 1e-9) * row;
      const r = rows.get(k) ?? [0, 0];
      r[0] += buy;
      r[1] += sell;
      rows.set(k, r);
    }
    let poc = -1;
    let pocVol = -1;
    for (const [k, [buy, sell]] of rows) if (buy + sell > pocVol) [poc, pocVol] = [k, buy + sell];
    const w = barPx * 0.9;
    for (const [k, [buy, sell]] of rows) {
      const yTop = priceToY(k + row);
      const yBot = priceToY(k);
      if (yTop == null || yBot == null) continue;
      const yc = (yTop + yBot) / 2;
      const h = Math.max(1, Math.abs(yBot - yTop) - 1);
      const tone = buy > 3 * sell ? theme.up : sell > 3 * buy ? theme.down : null;
      ctx.fillStyle = tone ? withAlpha(tone, 0.18) : withAlpha(theme.textMuted ?? theme.text, 0.06);
      ctx.fillRect(x - w / 2, yc - h / 2, w, h);
      if (k === poc) {
        ctx.strokeStyle = theme.accent ?? "#2962ff";
        ctx.lineWidth = 1;
        ctx.strokeRect(x - w / 2 + 0.5, yc - h / 2 + 0.5, w - 1, h - 1);
      }
      ctx.fillStyle = tone ?? (theme.textStrong ?? theme.text);
      ctx.fillText(`${compact(sell)} × ${compact(buy)}`, x, yc);
    }
  }
}

function label(dc: DrawContext, text: string) {
  const { ctx, rect, theme } = dc;
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = theme.textMuted ?? theme.text;
  ctx.fillText(text, rect.left + rect.width / 2, rect.top + 18);
}
