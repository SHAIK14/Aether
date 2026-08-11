/** Desk copy / CSV helpers — Excel opens CSV; no xlsx dependency. */

/** TradingView-style: NSE:RELIANCE,NSE:TCS,... */
export async function copyTickers(symbols: string[]): Promise<number> {
  const uniq = [
    ...new Set(
      symbols
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .map((s) => (s.startsWith("NSE:") ? s : `NSE:${s}`))
    ),
  ];
  if (!uniq.length) return 0;
  await navigator.clipboard.writeText(uniq.join(","));
  return uniq.length;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): void {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export type PulseExportRow = {
  symbol: string;
  name: string;
  change_pct: string;
  rs_rating?: number | null;
  close?: string | null;
  volume?: number | null;
};

export function exportPulseCsv(filename: string, rows: PulseExportRow[], retLabel: string): void {
  downloadCsv(
    filename,
    ["symbol", "name", retLabel, "rs", "close", "volume"],
    rows.map((r) => [
      r.symbol,
      r.name,
      r.change_pct,
      r.rs_rating ?? "",
      r.close ?? "",
      r.volume ?? "",
    ])
  );
}
