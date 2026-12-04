"use client";

/** Symbol box with suggestions from the DataFeed. Enter opens the typed symbol. */

import { useEffect, useRef, useState } from "react";
import type { DataFeed } from "../connectors";
import type { SymbolInfo } from "../types";
import s from "./workspace.module.css";

export function SymbolSearch({
  dataFeed,
  value,
  onPick,
  placeholder = "Symbol",
  width,
}: {
  dataFeed: DataFeed;
  value: string;
  onPick(symbol: string): void;
  placeholder?: string;
  width?: number;
}) {
  const [text, setText] = useState(value);
  const [hits, setHits] = useState<SymbolInfo[]>([]);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => setText(value), [value]);

  useEffect(() => {
    if (!open) return;
    const q = text.trim();
    if (!q) {
      setHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      void dataFeed
        .searchSymbols(q)
        .then((h) => live && (setHits(h), setCursor(0)))
        .catch(() => live && setHits([]));
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, open, dataFeed]);

  useEffect(() => {
    const down = (e: MouseEvent) => boxRef.current && !boxRef.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);

  function pick(sym: string) {
    const v = sym.trim().toUpperCase();
    if (!v) return;
    setOpen(false);
    setText(v);
    onPick(v);
  }

  return (
    <div className={s.symbolBox} ref={boxRef}>
      <input
        className={`${s.input} ${s.symbolInput}`}
        style={width ? { width } : undefined}
        value={text}
        placeholder={placeholder}
        spellCheck={false}
        aria-label={placeholder}
        onFocus={(e) => (e.target.select(), setOpen(true))}
        onChange={(e) => (setText(e.target.value), setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setCursor((c) => Math.min(hits.length - 1, c + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setCursor((c) => Math.max(0, c - 1));
          } else if (e.key === "Enter") {
            pick(hits[cursor]?.symbol ?? text);
          } else if (e.key === "Escape") {
            setOpen(false);
            setText(value);
          }
        }}
      />
      {open && hits.length > 0 && (
        <div className={s.popover}>
          {hits.map((h, i) => (
            <button key={h.symbol} type="button" className={`${s.menuItem} ${i === cursor ? s.menuItemActive : ""}`} onMouseDown={(e) => (e.preventDefault(), pick(h.symbol))}>
              <b>{h.symbol}</b>
              <span className={s.menuHint} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 220 }}>
                {h.name}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
