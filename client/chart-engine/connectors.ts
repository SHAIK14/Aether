/** The plugs. Anything that supplies data or keeps state implements one of these;
 * the engine only ever talks to these interfaces. */

import type { Bar, Interval, Quote, SymbolInfo } from "./types";

export interface BarsRequest {
  /** How many bars back from `to` (or from the latest bar when `to` is absent). */
  countBack: number;
  /** UTC seconds, exclusive. */
  to?: number;
}

/** Prices: history, quotes and (optionally) live updates. */
export interface DataFeed {
  /** Intervals served directly. Others are built from these (45m from 15m, W/M from 1D). */
  readonly supportedIntervals: readonly Interval[];
  /** Seconds after midnight (in bar time) when the session opens; anchors intraday roll-ups. NSE: 09:15. */
  readonly sessionStart?: number;
  searchSymbols(query: string): Promise<SymbolInfo[]>;
  getBars(symbol: string, interval: Interval, request: BarsRequest): Promise<Bar[]>;
  /** Latest prices for many symbols. Unknown symbols are left out of the result. */
  getQuotes?(symbols: string[]): Promise<Quote[]>;
  /** Live updates for the last bar or a new bar. Returns an unsubscribe function.
   * End-of-day feeds leave this out. */
  subscribeBars?(symbol: string, interval: Interval, onBar: (bar: Bar) => void): () => void;
  /** Live quotes for many symbols. Returns an unsubscribe function. */
  subscribeQuotes?(symbols: string[], onQuote: (quote: Quote) => void): () => void;
  /** True while a live source is connected. */
  isLive?(): boolean;
  /** The live source came back after a drop: the engine re-fetches to fill missed bars. */
  onReconnect?(listener: () => void): () => void;
}

/** "signal" is for setups the host computes itself (pocket pivots, breakouts, volume records). */
export type EventCategory = "catalyst" | "results" | "news" | "insider" | "deal" | "corporate" | "price" | "signal" | "other";

/** Something that happened to a symbol on a date: a catalyst, a result, a news item. */
export interface ChartEvent {
  time: number;
  category: EventCategory;
  /** Short badge text, one or two characters. */
  badge: string;
  label: string;
  detail?: string;
  note?: string;
  url?: string;
  tone?: "up" | "down" | "neutral";
}

export interface DetailRow {
  label: string;
  value: string;
  tone?: "up" | "down" | "neutral";
  /** Stable id, so the user can choose and order rows ("Customise"). */
  key?: string;
  /** What the number means and how it is computed (shown on hover). */
  hint?: string;
  /** Hidden until the user picks it in "Customise". */
  optional?: boolean;
}

export interface DetailSection {
  title: string;
  rows: DetailRow[];
}

export interface SymbolDetails {
  symbol: string;
  name: string;
  subtitle?: string;
  sections: DetailSection[];
  /** Short tags: "F&O", "Shariah ✓", "Setup: …". */
  tags?: string[];
  links?: { label: string; href: string }[];
}

/** "Why it moved": badges on the chart and the side panel. */
export interface ContextFeed {
  getEvents(symbol: string, from: number, to: number): Promise<ChartEvent[]>;
  getDetails?(symbol: string): Promise<SymbolDetails>;
}

/** A short note shown next to a symbol in the watchlist (e.g. "Order win" from a news
 * feed). tone colours it; title is the hover text; href opens on click. */
export interface SymbolNote {
  text: string;
  tone?: "up" | "down" | "warn" | "muted";
  title?: string;
  href?: string;
}

/** Optional plug: notes for the symbols in the current watchlist. */
export interface NotesFeed {
  notes(symbols: string[]): Promise<Record<string, SymbolNote>>;
  /** How often to ask again, in ms (default 120000). */
  refreshMs?: number;
}

/** Watchlists, layouts, drawings, alerts, settings. Values must be JSON. */
export interface Storage {
  load<T>(key: string): Promise<T | null>;
  save<T>(key: string, value: T): Promise<void>;
}
