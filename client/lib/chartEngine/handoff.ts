/** Hand a list of symbols (scan results) to the chart workspace in a new tab.
 * localStorage carries it across tabs once; the new tab keeps it in sessionStorage
 * so a refresh still shows it. */

const KEY = "aether-chart-handoff";

/** `start`: the symbol to open first (defaults to the first in the list). */
export type Handoff = { name: string; symbols: string[]; start?: string };

export function openInChart(name: string, symbols: string[], start?: string): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ name, symbols, start, at: Date.now() }));
  } catch {
    // Storage blocked: open the first symbol only.
    window.open(`/chart?symbol=${encodeURIComponent(symbols[0] ?? "")}`, "_blank");
    return;
  }
  window.open("/chart?list=handoff", "_blank");
}

export function readHandoff(): Handoff | null {
  try {
    const fresh = window.localStorage.getItem(KEY);
    if (fresh) {
      window.localStorage.removeItem(KEY);
      window.sessionStorage.setItem(KEY, fresh);
    }
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Handoff>;
    return Array.isArray(v.symbols) && v.symbols.length
      ? { name: String(v.name ?? "Scan"), symbols: v.symbols.map(String), start: v.start ? String(v.start) : undefined }
      : null;
  } catch {
    return null;
  }
}
