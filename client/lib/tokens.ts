export const tokens = {
  void: "#07090C",
  stratum: "#0E1218",
  mist: "#161C26",
  frost: "#8B95A8",
  signal: "#E8ECF2",
  ember: "#FF4D3A",
  aurora: "#2EE6A6",
  current: "#4DA3FF",
  dawn: "#F5C842",
  heatZero: "#1A2230",
} as const;

export function heatColor(pct: number): string {
  const cap = Math.max(-8, Math.min(8, pct));
  if (cap > 0) {
    const t = cap / 8;
    return `color-mix(in srgb, ${tokens.heatZero} ${(1 - t) * 100}%, ${tokens.aurora})`;
  }
  if (cap < 0) {
    const t = Math.abs(cap) / 8;
    return `color-mix(in srgb, ${tokens.heatZero} ${(1 - t) * 100}%, ${tokens.ember})`;
  }
  return tokens.heatZero;
}

export function heatBg(pct: number): string {
  const color = heatColor(pct);
  return `color-mix(in srgb, ${color} 35%, transparent)`;
}
