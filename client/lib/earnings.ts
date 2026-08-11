export const Q_COLOR: Record<string, string> = {
  excellent: "#0f8a4b",
  great: "#2f9e6b",
  good: "#3b6fd4",
  ok: "#c47b14",
  weak: "#c9143a",
};

export function ymdLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
