export function fmtPct(value: string | number | null | undefined): string {
  if (value == null || value === "") return "—";
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (!Number.isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(2)}%`;
}

export function fmtVolume(n: number): string {
  if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(1)}Cr`;
  if (n >= 100_000) return `${(n / 100_000).toFixed(1)}L`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

export function fmtPrice(value: string | number | null | undefined): string {
  if (value == null || value === "") return "—";
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function fmtDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function changeClass(pct: string | number | null | undefined): string {
  if (pct == null || pct === "") return "text-secondary";
  const n = typeof pct === "string" ? parseFloat(pct) : pct;
  if (!Number.isFinite(n)) return "text-secondary";
  if (n > 0.05) return "text-up font-medium";
  if (n < -0.05) return "text-down font-medium";
  return "text-secondary";
}

/** Alias used by older components */
export const changeColor = changeClass;

export function changeBg(pct: string | number): string {
  const n = typeof pct === "string" ? parseFloat(pct) : pct;
  if (n > 0.05) return "bg-[var(--up-bg)]";
  if (n < -0.05) return "bg-[var(--down-bg)]";
  return "";
}
