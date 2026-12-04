/** Aether plugged into the chart engine's DataFeed.
 *
 * - Daily bars: Aether's NSE end-of-day prices (split/bonus/dividend adjusted on the server).
 * - Quotes: latest close per symbol; live prices replace them for a signed-in admin.
 * - Live (admin only, private): ticks from the server's live hub over a WebSocket, and
 *   intraday candles (1m–1h) from the broker. Public visitors never receive live data. */

import type { Bar, DataFeed, Quote } from "@/chart-engine";
import { mergeFootprint } from "@/chart-engine/util/interval";
import { api } from "@/lib/api";
import { createLiveSocket, type LiveSocket } from "./liveSocket";
import { priceHistory } from "./priceHistoryCache";

/** The price-history route accepts 30..1000 sessions. */
const MIN_SESSIONS = 30;
const MAX_SESSIONS = 1000;
const IST_OFFSET_S = 5.5 * 3600;

/** "2026-11-18" → UTC seconds at 00:00 of that date. */
function dateToUtcSeconds(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 1000;
}

/** Session date (IST) of a UTC timestamp, as 00:00 UTC of that date: matches daily bar times. */
function sessionDay(utcSeconds: number): number {
  const ist = utcSeconds + IST_OFFSET_S;
  return ist - (ist % 86400);
}

/** Calendar days of intraday candles to request per interval (one Angel request each). */
const INTRADAY_DAYS: Record<string, number> = { "1m": 10, "3m": 30, "5m": 60, "10m": 90, "15m": 120, "30m": 180, "1h": 365 };
const INTRADAY_SECONDS: Record<string, number> = { "1m": 60, "3m": 180, "5m": 300, "10m": 600, "15m": 900, "30m": 1800, "1h": 3600 };
/** NSE opens at 09:15 IST; intraday bars and roll-ups (45m, 2h…) are anchored there. */
const SESSION_START = 9 * 3600 + 15 * 60;

export interface AetherFeedOptions {
  /** Clerk session token getter; live features need an admin session. */
  getToken?: () => Promise<string | null>;
  /** Turn on live prices and intraday intervals (admin, private use). */
  live?: boolean;
}

async function authed<T>(path: string, getToken?: () => Promise<string | null>): Promise<T> {
  const token = (await getToken?.()) ?? null;
  const res = await fetch(path, { cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { detail?: string } | null;
    throw new Error(body?.detail ?? `${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

type ApiQuote = { symbol: string; last: number; change: number; change_pct: number; volume: number | null; time: number; live: boolean };
type ApiCandle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type ApiFlow = { minutes: { time: number; buy: number; sell: number; bid_qty: number | null; ask_qty: number | null; levels?: [number, number, number][] }[] };

/** Add today's live order flow (per minute) onto intraday bars: buy/sell volume summed
 * into each bar, the book totals from the bar's last minute. */
function mergeFlow(bars: Bar[], flow: ApiFlow["minutes"], step: number): Bar[] {
  if (!flow.length) return bars;
  const byStart = new Map<number, { buy: number; sell: number; bid: number | null; ask: number | null; fp?: [number, number, number][] }>();
  for (const m of flow) {
    const local = m.time + IST_OFFSET_S;
    const day = local - (local % 86400);
    const start = day + SESSION_START + Math.floor((local - day - SESSION_START) / step) * step;
    const cur = byStart.get(start) ?? { buy: 0, sell: 0, bid: null, ask: null };
    cur.buy += m.buy;
    cur.sell += m.sell;
    if (m.bid_qty != null) cur.bid = m.bid_qty;
    if (m.ask_qty != null) cur.ask = m.ask_qty;
    if (m.levels?.length) cur.fp = mergeFootprint(cur.fp, m.levels);
    byStart.set(start, cur);
  }
  return bars.map((b) => {
    const f = byStart.get(b.time);
    return f ? { ...b, buyVolume: f.buy, sellVolume: f.sell, bidQty: f.bid ?? undefined, askQty: f.ask ?? undefined, footprint: f.fp } : b;
  });
}

export function createAetherDataFeed(opts: AetherFeedOptions = {}): DataFeed & { dispose(): void } {
  const live = Boolean(opts.live && opts.getToken);
  const socket: LiveSocket | null = live ? createLiveSocket(opts.getToken!) : null;

  return {
    supportedIntervals: live ? [...Object.keys(INTRADAY_DAYS), "1D"] : ["1D"],
    sessionStart: SESSION_START,

    async searchSymbols(query) {
      const res = await api.stockSearch(query);
      return res.hits.map((h) => ({ symbol: h.symbol, name: h.name, exchange: "NSE" }));
    },

    async getBars(symbol, interval, { countBack }) {
      if (interval === "1D") {
        const sessions = Math.min(MAX_SESSIONS, Math.max(MIN_SESSIONS, countBack));
        const res = await priceHistory(symbol, sessions);
        return res.points.map(
          (p): Bar => ({
            time: dateToUtcSeconds(p.trading_date),
            open: Number(p.open),
            high: Number(p.high),
            low: Number(p.low),
            close: Number(p.close),
            volume: p.volume,
          })
        );
      }
      if (!live || !INTRADAY_DAYS[interval]) throw new Error(`${interval} needs the live feed (sign in as admin)`);
      const rows = await authed<ApiCandle[]>(
        `/api/v1/live/candles?symbol=${encodeURIComponent(symbol)}&interval=${interval}&days=${INTRADAY_DAYS[interval]}`,
        opts.getToken
      );
      // The engine labels time in UTC; shift intraday bars so the axis reads IST wall-clock time.
      const bars = rows.map((c) => ({ ...c, time: c.time + IST_OFFSET_S }));
      // Today's order flow, recorded by the live hub since it started (empty otherwise).
      const flow = await authed<ApiFlow>(`/api/v1/live/flow?symbol=${encodeURIComponent(symbol)}`, opts.getToken).catch(() => null);
      return flow ? mergeFlow(bars, flow.minutes, INTRADAY_SECONDS[interval]) : bars;
    },

    async getQuotes(symbols) {
      if (!symbols.length) return [];
      const res = await authed<{ quotes: ApiQuote[] }>(`/api/v1/quotes?symbols=${encodeURIComponent(symbols.join(","))}`, live ? opts.getToken : undefined);
      return res.quotes.map((q): Quote => ({ symbol: q.symbol, last: q.last, change: q.change, changePct: q.change_pct, volume: q.volume ?? undefined, time: q.time }));
    },

    subscribeBars: socket
      ? (symbol, interval, onBar) => {
          let bar: Bar | null = null;
          let startVol = 0;
          let lastVol = 0;
          let startBuy = 0;
          let startSell = 0;
          let lastBuy = 0;
          let lastSell = 0;
          return socket.watch([symbol], (t) => {
            if (t.symbol !== symbol) return;
            if (interval === "1D") {
              // The day's bar straight from the exchange's day OHLC.
              onBar({ time: sessionDay(t.time), open: t.open ?? t.ltp, high: t.high ?? t.ltp, low: t.low ?? t.ltp, close: t.ltp, volume: t.volume ?? undefined });
              return;
            }
            const step = INTRADAY_SECONDS[interval];
            const local = t.time + IST_OFFSET_S;
            const day = local - (local % 86400);
            const start = day + SESSION_START + Math.floor((local - day - SESSION_START) / step) * step;
            const dayVol = t.volume ?? 0;
            const dayBuy = t.buy_vol ?? 0;
            const daySell = t.sell_vol ?? 0;
            if (!bar || start > bar.time) {
              // Volume of a bar = growth of the day's cumulative volume since the bar opened.
              startVol = bar ? lastVol : dayVol;
              startBuy = bar ? lastBuy : dayBuy;
              startSell = bar ? lastSell : daySell;
              bar = { time: start, open: t.ltp, high: t.ltp, low: t.ltp, close: t.ltp, volume: Math.max(0, dayVol - startVol) };
            } else {
              bar = { ...bar, high: Math.max(bar.high, t.ltp), low: Math.min(bar.low, t.ltp), close: t.ltp, volume: Math.max(0, dayVol - startVol) };
            }
            if (t.buy_vol != null && t.sell_vol != null) {
              bar.buyVolume = Math.max(0, dayBuy - startBuy);
              bar.sellVolume = Math.max(0, daySell - startSell);
              // Footprint of the forming bar: this tick's new buy/sell volume at its price.
              const db = Math.max(0, dayBuy - lastBuy);
              const dsl = Math.max(0, daySell - lastSell);
              if (lastBuy + lastSell > 0 && db + dsl > 0) bar.footprint = mergeFootprint(bar.footprint, [[Math.round(t.ltp * 100) / 100, db, dsl]]);
            }
            if (t.bid_qty != null && t.ask_qty != null) {
              bar.bidQty = t.bid_qty;
              bar.askQty = t.ask_qty;
            }
            lastVol = dayVol;
            lastBuy = dayBuy;
            lastSell = daySell;
            onBar(bar);
          });
        }
      : undefined,

    subscribeQuotes: socket
      ? (symbols, onQuote) =>
          socket.watch(symbols, (t) => {
            const prev = t.prev_close ?? t.ltp;
            const change = t.ltp - prev;
            onQuote({ symbol: t.symbol, last: t.ltp, change, changePct: prev ? (change / prev) * 100 : 0, volume: t.volume ?? undefined, time: t.time });
          })
      : undefined,

    isLive: () => socket?.connected() ?? false,

    onReconnect: socket ? (listener) => socket.onReconnect(listener) : undefined,

    dispose: () => socket?.close(),
  };
}
