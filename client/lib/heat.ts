// Heat-tile background for a signed % move. Five stepped levels so a +1% and a
// +4% day read differently (the old continuous wash compressed most days into
// one shade). Text on these tiles stays neutral (text-primary): the tint carries
// direction + strength, the printed sign carries it for colour-blind readers.
// Max tint 35% keeps text-primary ≥ 4.5:1 in both themes.
const STEPS = [
  { below: 0.25, mix: 0 },
  { below: 1, mix: 7 },
  { below: 2, mix: 15 },
  { below: 3, mix: 25 },
  { below: Infinity, mix: 35 },
];

export function heatLevel(pct: number): number {
  const a = Math.abs(pct);
  return STEPS.findIndex((s) => a < s.below);
}

export function heatBg(pct: number): string {
  const { mix } = STEPS[heatLevel(pct)];
  if (mix === 0) return "var(--bg-raised)";
  const ink = pct >= 0 ? "var(--up)" : "var(--down)";
  return `color-mix(in srgb, ${ink} ${mix}%, var(--bg-raised))`;
}
