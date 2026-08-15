import type { CorpActionMarkerPoint } from "@/lib/api";

function trimRatio(v: string): string {
  const n = parseFloat(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/** Prices are already split/bonus/rights/div-adjusted (see price_history_service.py),
 * so this label is purely informational -- there's no visible price jump at the
 * marker to "explain", just a record of the corporate action that happened. */
export function formatCorpAction(a: CorpActionMarkerPoint): string {
  switch (a.kind) {
    case "split":
      return a.face_from && a.face_to ? `Split ${trimRatio(a.face_from)}:${trimRatio(a.face_to)}` : "Split";
    case "bonus":
      return a.ratio_num && a.ratio_den ? `Bonus ${trimRatio(a.ratio_num)}:${trimRatio(a.ratio_den)}` : "Bonus";
    case "rights": {
      const ratio = a.ratio_num && a.ratio_den ? `${trimRatio(a.ratio_num)}:${trimRatio(a.ratio_den)}` : "";
      const price = a.issue_price ? ` @ ₹${trimRatio(a.issue_price)}` : "";
      return `Rights${ratio ? ` ${ratio}` : ""}${price}`;
    }
    case "dividend":
      return a.cash_amount ? `Div ₹${trimRatio(a.cash_amount)}` : "Dividend";
    default:
      return a.kind;
  }
}

/** Corp-action/earnings event dates don't always land on a trading session
 * (weekends, holidays) -- snap to the most recent bar at/before the event so
 * lightweight-charts (which only accepts marker times that exist in the
 * series) has something real to anchor to. */
export function nearestBarDate(sortedTradingDates: string[], eventDate: string): string | null {
  let result: string | null = null;
  for (const d of sortedTradingDates) {
    if (d > eventDate) break;
    result = d;
  }
  return result;
}
