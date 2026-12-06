/** News events for scripts: event("order_win"), story_priority(). The host loads them
 * per symbol (a plug, e.g. Aether's news engine) and puts them here; scripts on the
 * chart, the tester and alerts read them. Without a host they are empty and event()
 * returns 0 on every bar. Same rules as the server's script engine (script/run.py). */

export interface ScriptEvent {
  /** Reaction day as the daily bar time (UTC midnight, seconds): after-hours filings
   * land on the next session. */
  day: number;
  /** Exact publish time (seconds), for intraday bars. */
  at: number;
  type: string;
  group: string;
  priority: number;
  direction: number;
}

export const EVENT_STRONG = 50;

const store = new Map<string, ScriptEvent[]>();
const listeners = new Set<(symbol: string) => void>();

export function setScriptEvents(symbol: string, events: ScriptEvent[]): void {
  store.set(symbol.toUpperCase(), events);
  for (const l of listeners) l(symbol.toUpperCase());
}

export function getScriptEvents(symbol: string | null | undefined): ScriptEvent[] {
  return symbol ? (store.get(symbol.toUpperCase()) ?? []) : [];
}

export function onScriptEvents(fn: (symbol: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Does this script use news events (so the host should load them)? */
export const usesEvents = (code: string) => /\b(?:event|story_priority)\s*\(/.test(code);

function barIndex(times: number[], t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

function place(events: ScriptEvent[], times: number[]): { i: number; e: ScriptEvent }[] {
  if (!times.length) return [];
  const daily = times.length < 2 || times[times.length - 1] - times[times.length - 2] >= 20 * 3600;
  const out: { i: number; e: ScriptEvent }[] = [];
  for (const e of events) {
    const t = daily ? e.day : e.at;
    if (t < times[0]) continue;
    const i = barIndex(times, t);
    if (i >= 0) out.push({ i, e });
  }
  return out;
}

export function eventSeries(events: ScriptEvent[], times: number[], key: string): Float64Array {
  const out = new Float64Array(times.length);
  const k = key.trim().toLowerCase();
  const hit = (e: ScriptEvent) =>
    k === "good" ? e.direction > 0 && e.priority >= EVENT_STRONG : k === "bad" ? e.direction < 0 && e.priority >= EVENT_STRONG : k === "any" ? e.priority >= EVENT_STRONG : e.type === k || e.group === k;
  for (const { i, e } of place(events, times)) if (hit(e)) out[i] += 1;
  return out;
}

export function storyPrioritySeries(events: ScriptEvent[], times: number[]): Float64Array {
  const out = new Float64Array(times.length);
  for (const { i, e } of place(events, times)) out[i] = Math.max(out[i], e.priority);
  return out;
}
