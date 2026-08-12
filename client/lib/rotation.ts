export const QUADRANT_LABEL: Record<string, string> = {
  leading: "Leading",
  improving: "Improving",
  weakening: "Weakening",
  lagging: "Lagging",
};

/** @deprecated UI uses ink-only labels — do not use for fills/strokes. */
export const QUADRANT_COLOR: Record<string, string> = {
  leading: "var(--text-muted)",
  improving: "var(--text-muted)",
  weakening: "var(--text-muted)",
  lagging: "var(--text-muted)",
};

type HeadingPoint = { rs_ratio: number; rs_momentum: number | null };

/**
 * Heading of the trail's last leg, in data-space degrees (0-360, standard
 * math convention: 0° = ratio rising/momentum flat, 90° = momentum rising
 * fastest, CCW). Needs the last two trail points with non-null momentum;
 * returns null otherwise (too little history yet).
 */
export function headingDeg(trail: HeadingPoint[]): number | null {
  const pts = trail.filter((p) => p.rs_momentum != null);
  if (pts.length < 2) return null;
  const prev = pts[pts.length - 2];
  const last = pts[pts.length - 1];
  const dx = last.rs_ratio - prev.rs_ratio;
  const dy = (last.rs_momentum as number) - (prev.rs_momentum as number);
  if (dx === 0 && dy === 0) return null;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return deg;
}

/** Our own convention, not an official JdK term -- a plain-language read on
 * which way the last leg of the trail is pointing. */
export function headingLabel(deg: number | null): string {
  if (deg == null) return "—";
  if (deg < 90) return "Strengthening";
  if (deg < 180) return "Losing steam";
  if (deg < 270) return "Weakening";
  return "Basing";
}
