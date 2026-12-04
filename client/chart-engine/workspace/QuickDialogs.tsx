"use client";

/** Type anywhere, like TradingView: letters open the symbol search, digits open the
 * interval box ("45" → 45 minutes, "4h", "W"). */

import { useEffect, useState } from "react";
import type { DataFeed } from "../connectors";
import type { SymbolInfo } from "../types";
import { formatInterval, normalizeInterval, parseInterval } from "../util/interval";
import s from "./workspace.module.css";

function Overlay({ children, onClose }: { children: React.ReactNode; onClose(): void }) {
  return (
    <div className={s.dialogBack} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={s.dialog} role="dialog" aria-modal="true" style={{ width: "min(460px, calc(100vw - 32px))" }}>
        {children}
      </div>
    </div>
  );
}

export function QuickSymbol({ dataFeed, initial, onPick, onClose }: { dataFeed: DataFeed; initial: string; onPick(symbol: string): void; onClose(): void }) {
  const [text, setText] = useState(initial);
  const [hits, setHits] = useState<SymbolInfo[]>([]);
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    const q = text.trim();
    if (!q) return setHits([]);
    let on = true;
    const t = setTimeout(() => void dataFeed.searchSymbols(q).then((h) => on && (setHits(h), setCursor(0))).catch(() => on && setHits([])), 120);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [text, dataFeed]);

  const pick = (sym: string) => {
    if (!sym.trim()) return;
    onPick(sym.trim().toUpperCase());
    onClose();
  };

  return (
    <Overlay onClose={onClose}>
      <div className={s.dialogHead}>Symbol search</div>
      <div className={s.dialogBody}>
        <input
          autoFocus
          className={s.input}
          style={{ width: "100%", height: 38, fontSize: 16, textTransform: "uppercase" }}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "Enter") pick(hits[cursor]?.symbol ?? text);
            else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setCursor((c) => Math.max(0, Math.min(hits.length - 1, c + step)));
            }
          }}
          aria-label="Symbol"
          spellCheck={false}
        />
        <div style={{ marginTop: 6 }}>
          {hits.map((h, i) => (
            <button key={h.symbol} type="button" className={`${s.menuItem} ${i === cursor ? s.menuItemActive : ""}`} onClick={() => pick(h.symbol)}>
              <b>{h.symbol}</b>
              <span className={s.menuHint} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 280 }}>
                {h.name}
              </span>
            </button>
          ))}
        </div>
      </div>
    </Overlay>
  );
}

const UNIT_WORDS: Record<string, string> = { m: "minute", h: "hour", D: "day", W: "week", M: "month" };

export function QuickInterval({ initial, supports, onPick, onClose }: { initial: string; supports(i: string): boolean; onPick(interval: string): void; onClose(): void }) {
  const [text, setText] = useState(initial);
  const norm = normalizeInterval(text);
  const p = norm ? parseInterval(norm) : null;
  const ok = norm != null && supports(norm);
  const describe = p ? `${p.n} ${UNIT_WORDS[p.unit]}${p.n > 1 ? "s" : ""}` : "Type a number (minutes), or 2h, D, W, M";
  return (
    <Overlay onClose={onClose}>
      <div className={s.dialogHead}>Change interval</div>
      <div className={s.dialogBody}>
        <input
          autoFocus
          className={s.input}
          style={{ width: "100%", height: 38, fontSize: 16 }}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "Enter" && ok) {
              onPick(norm!);
              onClose();
            }
          }}
          aria-label="Interval"
        />
        <div className={ok ? "" : s.muted} style={{ padding: "8px 2px" }}>
          {describe}
          {norm && !ok ? " · not available from this data feed" : ok ? ` · press Enter for ${formatInterval(norm!)}` : ""}
        </div>
      </div>
    </Overlay>
  );
}
