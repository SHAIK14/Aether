"use client";

import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";

export type ShariahStandard = "tasis" | "aaoifi";
/** c compliant · n non-compliant · d doubtful (ambiguous business or missing data) */
export type ShariahCode = "c" | "n" | "d";

export type ShariahSettings = {
  /** Hide / mark everything that is not compliant, across the app. */
  enabled: boolean;
  standard: ShariahStandard;
  /** Treat doubtful names as allowed. Off = strict. */
  includeDoubtful: boolean;
};

type State = {
  settings: ShariahSettings;
  /** symbol -> two letters (TASIS, AAOIFI); null until loaded. */
  statuses: Record<string, string> | null;
};

const KEY = "aether-shariah";
const DEFAULT: State = {
  settings: { enabled: false, standard: "tasis", includeDoubtful: false },
  statuses: null,
};

export const STANDARD_LABEL: Record<ShariahStandard, string> = {
  tasis: "Nifty Shariah (TASIS)",
  aaoifi: "AAOIFI Standard 21",
};

export const STATUS_LABEL: Record<ShariahCode, string> = {
  c: "Compliant",
  n: "Non-compliant",
  d: "Doubtful",
};

export const STATUS_TONE: Record<ShariahCode, string> = {
  c: "text-up",
  n: "text-down",
  d: "text-muted",
};

let state: State = DEFAULT;
let booted = false;
let loading = false;
const listeners = new Set<() => void>();

function emit(next: State) {
  state = next;
  listeners.forEach((fn) => fn());
}

function readSettings(): ShariahSettings {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT.settings;
    const p = JSON.parse(raw) as Partial<ShariahSettings>;
    return {
      enabled: p.enabled === true,
      standard: p.standard === "aaoifi" ? "aaoifi" : "tasis",
      includeDoubtful: p.includeDoubtful === true,
    };
  } catch {
    return DEFAULT.settings;
  }
}

/** Fetch the verdict map once; safe to call repeatedly. */
export function ensureShariahStatuses() {
  if (state.statuses || loading) return;
  loading = true;
  api
    .shariahSymbols()
    .then((r) => emit({ ...state, statuses: r?.symbols ?? {} }))
    .catch(() => {})
    .finally(() => {
      loading = false;
    });
}

function boot() {
  if (booted || typeof window === "undefined") return;
  booted = true;
  const settings = readSettings();
  state = { ...state, settings };
  if (settings.enabled) ensureShariahStatuses();
}

function subscribe(fn: () => void) {
  boot();
  listeners.add(fn);
  // The first subscriber may have changed `state` in boot(); let it re-read.
  queueMicrotask(fn);
  return () => listeners.delete(fn);
}

export function setShariahSettings(patch: Partial<ShariahSettings>) {
  const settings = { ...state.settings, ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* private mode: keep the in-memory value */
  }
  emit({ ...state, settings });
  if (settings.enabled) ensureShariahStatuses();
}

export function getShariahState(): State {
  return state;
}

export function shariahCode(s: State, symbol: string): ShariahCode | null {
  const pair = s.statuses?.[symbol.toUpperCase()];
  if (!pair) return null;
  return (s.settings.standard === "aaoifi" ? pair[1] : pair[0]) as ShariahCode;
}

/** Should this symbol be shown while the filter is on? */
export function shariahAllowed(s: State, symbol: string): boolean {
  if (!s.settings.enabled || !s.statuses) return true;
  const code = shariahCode(s, symbol);
  if (code === "c") return true;
  // Not screened yet counts as doubtful.
  return (code === "d" || code === null) && s.settings.includeDoubtful;
}

/** Scanner clause value for the active setting, e.g. "tasis|strict". */
export function shariahClauseValue(s: ShariahSettings): string {
  return `${s.standard}|${s.includeDoubtful ? "doubtful" : "strict"}`;
}

export function useShariah() {
  const s = useSyncExternalStore(subscribe, getShariahState, () => DEFAULT);
  return {
    settings: s.settings,
    ready: s.statuses !== null,
    statuses: s.statuses,
    codeOf: (symbol: string) => shariahCode(s, symbol),
    allowed: (symbol: string) => shariahAllowed(s, symbol),
  };
}
