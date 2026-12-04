/** One WebSocket to the server's live hub, shared by every chart and list in the tab.
 * Reconnects with back-off; re-sends the union of watched symbols on every change. */

export interface LiveTick {
  symbol: string;
  ltp: number;
  open: number | null;
  high: number | null;
  low: number | null;
  prev_close: number | null;
  volume: number | null;
  time: number;
  /** Order book totals and today's tick-rule buy / sell volume (quote mode). */
  bid_qty?: number | null;
  ask_qty?: number | null;
  buy_vol?: number | null;
  sell_vol?: number | null;
}

export interface LiveSocket {
  watch(symbols: string[], onTick: (t: LiveTick) => void): () => void;
  connected(): boolean;
  /** Called after the socket comes back from a drop (charts refill the missed bars). */
  onReconnect(listener: () => void): () => void;
  /** Last error from the server (e.g. keys missing, broker login failed). */
  error(): string | null;
  close(): void;
}

function wsUrl(token: string): string {
  // The Next.js rewrite proxies HTTP only; WebSockets go straight to the API.
  const api = process.env.NEXT_PUBLIC_API_URL ?? `${window.location.protocol}//${window.location.hostname}:8001`;
  return `${api.replace(/^http/, "ws")}/api/v1/live/ws?token=${encodeURIComponent(token)}`;
}

export function createLiveSocket(getToken: () => Promise<string | null>): LiveSocket {
  const watchers = new Set<{ symbols: Set<string>; onTick: (t: LiveTick) => void }>();
  let ws: WebSocket | null = null;
  let open = false;
  let closed = false;
  let lastError: string | null = null;
  let backoff = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let everOpened = false;
  const reconnectListeners = new Set<() => void>();

  const symbols = () => {
    const all = new Set<string>();
    for (const w of watchers) w.symbols.forEach((s) => all.add(s));
    return [...all];
  };

  const send = () => {
    if (ws && open) ws.send(JSON.stringify({ symbols: symbols() }));
  };

  const connect = async () => {
    if (closed || ws || !watchers.size) return;
    const token = await getToken().catch(() => null);
    if (!token || closed) return;
    const sock = new WebSocket(wsUrl(token));
    ws = sock;
    sock.onopen = () => {
      open = true;
      backoff = 1000;
      send();
      if (everOpened) reconnectListeners.forEach((l) => l());
      everOpened = true;
    };
    sock.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as { ticks?: LiveTick[]; error?: string };
      if (msg.error) lastError = msg.error;
      if (!msg.ticks) return;
      lastError = null;
      for (const t of msg.ticks) for (const w of watchers) if (w.symbols.has(t.symbol)) w.onTick(t);
    };
    sock.onclose = () => {
      ws = null;
      open = false;
      if (closed || !watchers.size) return;
      timer = setTimeout(() => void connect(), backoff);
      backoff = Math.min(60_000, backoff * 2);
    };
  };

  return {
    watch(list, onTick) {
      const w = { symbols: new Set(list.map((s) => s.toUpperCase())), onTick };
      watchers.add(w);
      if (ws) send();
      else void connect();
      return () => {
        watchers.delete(w);
        send();
      };
    },
    connected: () => open,
    onReconnect(listener) {
      reconnectListeners.add(listener);
      return () => reconnectListeners.delete(listener);
    },
    error: () => lastError,
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    },
  };
}
