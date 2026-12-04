"use client";

/** Notes per symbol, saved through the Storage plug as you type. */

import { useEffect, useRef, useState } from "react";
import type { Storage } from "../connectors";
import { KEYS } from "./model";
import s from "./workspace.module.css";

type Note = { text: string; updatedAt: number };

export function NotesPanel({ storage, symbol }: { storage: Storage; symbol: string | null }) {
  const [text, setText] = useState("");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!symbol) return;
    let on = true;
    setText("");
    setSavedAt(null);
    void storage.load<Note>(KEYS.notes(symbol)).then((n) => {
      if (!on || !n) return;
      setText(n.text);
      setSavedAt(n.updatedAt);
    });
    return () => {
      on = false;
    };
  }, [storage, symbol]);

  if (!symbol) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: 8, gap: 6 }}>
      <div className={s.muted} style={{ fontSize: 12 }}>
        Notes on <b style={{ color: "var(--ce-text-strong)" }}>{symbol}</b>
        {savedAt ? ` · saved ${new Date(savedAt).toLocaleString("en-IN")}` : ""}
      </div>
      <textarea
        className={s.input}
        style={{ flex: 1, minHeight: 200, padding: 8, resize: "none", lineHeight: 1.45 }}
        placeholder="Thesis, levels to watch, what would make you sell…"
        value={text}
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            const at = Date.now();
            void storage.save<Note>(KEYS.notes(symbol), { text: v, updatedAt: at }).then(() => setSavedAt(at));
          }, 600);
        }}
      />
    </div>
  );
}
