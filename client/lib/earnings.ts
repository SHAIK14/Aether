export function ymdLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Expanders = excellent + great + good (for ink-only mix bar). */
export function expanderShare(counts: Record<string, number>): number {
  const filed = counts.filed ?? 0;
  if (filed <= 0) return 0;
  const expanders =
    (counts.excellent ?? 0) + (counts.great ?? 0) + (counts.good ?? 0);
  return Math.min(100, (expanders / filed) * 100);
}

/** Human “why this tag” from the two inputs the grade uses. */
export function printWhy(
  salesYoy: string | null | undefined,
  opmYoyPp: string | null | undefined
): string {
  const s = salesYoy != null ? parseFloat(salesYoy) : NaN;
  const o = opmYoyPp != null ? parseFloat(opmYoyPp) : NaN;
  if (!Number.isFinite(s) || !Number.isFinite(o)) return "—";
  const sPct = `${s > 0 ? "+" : ""}${(s * 100).toFixed(1)}%`;
  const oPp = `${o > 0 ? "+" : ""}${o.toFixed(1)}pp`;
  return `Sales ${sPct} · OPM ${oPp}`;
}

/** Broadcast date + time in IST for the blotter. */
export function fmtBroadcastAt(
  broadcastAt: string | null | undefined,
  broadcastDate: string,
  upcoming: boolean
): string {
  if (upcoming) {
    return `due ${broadcastDate.slice(5)}`;
  }
  if (!broadcastAt) return broadcastDate.slice(5);
  const d = new Date(broadcastAt);
  if (!Number.isFinite(d.getTime())) return broadcastDate.slice(5);
  const date = d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
  const time = d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
  return `${date} ${time}`;
}

export function fmtCr(raw: string | null | undefined): string {
  if (raw == null || raw === "") return "—";
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

export function fmtMcap(raw: string | null | undefined): string {
  if (raw == null || raw === "") return "—";
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return "—";
  if (n >= 10000) return `${(n / 1000).toFixed(0)}k`;
  return n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
}
