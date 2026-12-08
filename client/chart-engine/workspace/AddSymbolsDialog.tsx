"use client";

/** "+" on a watchlist: one box that does both jobs.
 *  - Type a name or symbol: matches appear; ↑/↓ and Enter add one, and the box stays open.
 *  - Paste many (commas, spaces or one per line; NSE: prefixes are fine): each ticker is
 *    checked first and shown as a chip, found or unknown, then "Add N" adds the found ones.
 *  - Optional host sources ("Today's shortlist", an index…) fill the paste preview. */

import { useEffect, useMemo, useRef, useState } from "react";
import type { DataFeed } from "../connectors";
import type { SymbolInfo } from "../types";
import { parseTickers } from "./model";
import s from "./workspace.module.css";

export interface AddSource {
  label: string;
  load(): Promise<string[]>;
}

export function AddSymbolsDialog({
  listName,
  inList,
  dataFeed,
  sources,
  onAdd,
  onClose,
}: {
  listName: string;
  inList: Set<string>;
  dataFeed: DataFeed;
  sources?: AddSource[];
  onAdd(symbols: string[]): Promise<{ added: string[]; unknown: string[] }>;
  onClose(): void;
}) {
  const [text, setText] = useState("");
  const [hits, setHits] = useState<SymbolInfo[]>([]);
  const [hi, setHi] = useState(0);
  const [checked, setChecked] = useState<{ found: string[]; unknown: string[] } | null>(null);
  const [checking, setChecking] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => box.current?.focus(), []);

  const tickers = useMemo(() => parseTickers(text), [text]);
  // More than one token = paste mode; one token = search mode.
  const paste = tickers.length > 1 || /[,\n;]/.test(text.trim());

  // Search mode: live matches.
  useEffect(() => {
    if (paste) return setHits([]);
    const q = text.trim();
    if (!q) return setHits([]);
    let live = true;
    const id = window.setTimeout(() => {
      void dataFeed
        .searchSymbols(q)
        .then((r) => live && (setHits(r.slice(0, 8)), setHi(0)))
        .catch(() => live && setHits([]));
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, [text, paste, dataFeed]);

  // Paste mode: check every ticker exists before adding.
  useEffect(() => {
    if (!paste || !tickers.length) return setChecked(null);
    let live = true;
    setChecking(true);
    const id = window.setTimeout(async () => {
      let found = tickers;
      if (dataFeed.getQuotes) {
        const ok = new Set<string>();
        for (let i = 0; i < tickers.length; i += 200) {
          const q = await dataFeed.getQuotes(tickers.slice(i, i + 200)).catch(() => []);
          q.forEach((x) => ok.add(x.symbol));
        }
        found = tickers.filter((t) => ok.has(t));
      }
      if (!live) return;
      setChecked({ found, unknown: tickers.filter((t) => !found.includes(t)) });
      setChecking(false);
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, [paste, tickers, dataFeed]);

  const addOne = async (sym: string) => {
    if (inList.has(sym) || added.includes(sym)) return;
    const r = await onAdd([sym]);
    if (r.added.length) {
      setAdded((a) => [...a, ...r.added]);
      setMsg(`Added ${sym}`);
      setText("");
      box.current?.focus();
    } else setMsg(`${sym} was not found`);
  };

  const addAll = async () => {
    const want = (checked?.found ?? []).filter((t) => !inList.has(t) && !added.includes(t));
    if (!want.length) return;
    const r = await onAdd(want);
    setAdded((a) => [...a, ...r.added]);
    setMsg(`Added ${r.added.length} to ${listName}${r.unknown.length ? ` · ${r.unknown.length} not found` : ""}`);
    setText("");
    setChecked(null);
  };

  const fresh = (checked?.found ?? []).filter((t) => !inList.has(t) && !added.includes(t));
  const already = (checked?.found ?? []).filter((t) => inList.has(t) || added.includes(t));

  return (
    <div className={s.dialogBack} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="add-sym-title" className={s.addDialog}>
        <div className={s.addDialogHead}>
          <h2 id="add-sym-title" className={s.addDialogTitle}>
            Add to <span>{listName}</span>
          </h2>
          <button type="button" className={`${s.btn} ${s.iconBtn}`} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <textarea
          ref={box}
          rows={paste ? 4 : 1}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setMsg(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") return onClose();
            if (!paste && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setHi((x) => Math.max(0, Math.min(hits.length - 1, x + step)));
            } else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (paste) void addAll();
              else if (hits[hi]) void addOne(hits[hi].symbol);
            }
          }}
          placeholder="Search a stock, or paste many: TCS, INFY, NSE:HDFCBANK"
          aria-label="Search a stock or paste many tickers"
          className={s.addDialogInput}
        />

        <div className={s.addDialogBody} aria-live="polite">
          {!paste && hits.length > 0 && (
            <ul role="listbox" aria-label="Matches" className={s.addHits}>
              {hits.map((h, i) => {
                const have = inList.has(h.symbol) || added.includes(h.symbol);
                return (
                  <li
                    key={h.symbol}
                    role="option"
                    aria-selected={i === hi}
                    className={`${s.addHit} ${i === hi ? s.addHitOn : ""}`}
                    onMouseEnter={() => setHi(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void addOne(h.symbol);
                    }}
                  >
                    <b>{h.symbol}</b>
                    <span className={s.addHitName}>{h.name}</span>
                    <span className={have ? s.addHitHave : s.addHitAdd}>{have ? "In list ✓" : "Add"}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {!paste && text.trim() && hits.length === 0 && <p className={s.addHint}>No match for “{text.trim()}”.</p>}

          {paste && (
            <div className={s.addPreview}>
              {checking && <p className={s.addHint}>Checking {tickers.length} tickers…</p>}
              {checked && (
                <>
                  <div className={s.addChips}>
                    {fresh.map((t) => (
                      <span key={t} className={`${s.addChip} ${s.addChipOk}`}>
                        {t}
                      </span>
                    ))}
                    {already.map((t) => (
                      <span key={t} className={s.addChip} title="Already in this list">
                        {t} ✓
                      </span>
                    ))}
                    {checked.unknown.map((t) => (
                      <span key={t} className={`${s.addChip} ${s.addChipBad}`} title="Not found on NSE">
                        {t} ?
                      </span>
                    ))}
                  </div>
                  <p className={s.addHint}>
                    {fresh.length} to add{already.length ? ` · ${already.length} already in the list` : ""}
                    {checked.unknown.length ? ` · ${checked.unknown.length} not found` : ""}
                  </p>
                </>
              )}
            </div>
          )}

          {!text.trim() && (
            <div className={s.addEmpty}>
              <p className={s.addHint}>Type a name or symbol to search. Paste a list (commas, spaces or one per line) to add many at once.</p>
              {sources && sources.length > 0 && (
                <>
                  <div className={s.addSourcesTitle}>Add from</div>
                  <div className={s.addSources}>
                    {sources.map((src) => (
                      <button key={src.label} type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => void src.load().then((list) => setText(list.join(", ")))}>
                        {src.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className={s.addDialogFoot}>
          <span className={s.addHint}>{msg ?? (added.length ? `${added.length} added` : "↑ ↓ to choose · Enter to add · Esc to close")}</span>
          {paste ? (
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={!fresh.length} onClick={() => void addAll()}>
              Add {fresh.length || ""}
            </button>
          ) : (
            <button type="button" className={s.btn} onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
