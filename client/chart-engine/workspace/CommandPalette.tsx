"use client";

/** ⌘K: one box for everything. Type to filter actions (indicators, layouts, templates,
 * panels, pages the host adds); Enter runs the highlighted one. Text that matches no
 * action can still be opened as a symbol or saved as a template name. */

import { useEffect, useMemo, useRef, useState } from "react";
import s from "./workspace.module.css";

export interface Command {
  id: string;
  label: string;
  group: string;
  hint?: string;
  run(query: string): void;
  /** Shown only when the user has typed something (e.g. "Open symbol HAL"). */
  needsQuery?: boolean;
}

function score(label: string, q: string): number {
  const l = label.toLowerCase();
  if (!q) return 1;
  if (l.startsWith(q)) return 3;
  if (l.includes(q)) return 2;
  // all words present, any order
  return q.split(/\s+/).every((w) => l.includes(w)) ? 1 : 0;
}

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose(): void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return commands
      .filter((c) => !c.needsQuery || t)
      .map((c) => ({ c, sc: c.needsQuery ? 0.5 : score(c.label, t) }))
      .filter((x) => x.sc > 0)
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 40)
      .map((x) => x.c);
  }, [commands, q]);

  useEffect(() => setI(0), [q]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run(q.trim());
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(0,0,0,0.35)", display: "flex", justifyContent: "center", alignItems: "flex-start", paddingTop: "12vh" }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div style={{ width: "min(560px, 92vw)", background: "var(--ce-panel)", color: "var(--ce-text)", border: "1px solid var(--ce-border)", borderRadius: 10, boxShadow: "0 18px 50px rgba(0,0,0,0.35)", overflow: "hidden" }}>
        <input
          ref={input}
          className={s.input}
          value={q}
          placeholder="Search actions, indicators, templates, pages… or type a symbol"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setI((x) => Math.min(x + 1, list.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setI((x) => Math.max(x - 1, 0));
            }
            else if (e.key === "Enter") run(list[i]);
          }}
          style={{ width: "100%", border: 0, borderBottom: "1px solid var(--ce-border)", borderRadius: 0, padding: "12px 14px", fontSize: 14 }}
        />
        <div style={{ maxHeight: "50vh", overflow: "auto", padding: 4 }}>
          {list.length === 0 && <div className={s.empty}>Nothing matches.</div>}
          {list.map((c, n) => (
            <div
              key={c.id}
              role="option"
              aria-selected={n === i}
              onMouseEnter={() => setI(n)}
              onMouseDown={(e) => (e.preventDefault(), run(c))}
              style={{ display: "flex", gap: 8, alignItems: "baseline", padding: "7px 10px", borderRadius: 6, cursor: "pointer", background: n === i ? "var(--ce-hover)" : "transparent" }}
            >
              <span style={{ flex: 1 }}>{c.needsQuery ? c.label.replace("{q}", q.trim()) : c.label}</span>
              {c.hint && <span className={s.menuHint}>{c.hint}</span>}
              <span className={s.muted} style={{ fontSize: 11 }}>
                {c.group}
              </span>
            </div>
          ))}
        </div>
        <div className={s.muted} style={{ fontSize: 11, padding: "6px 12px", borderTop: "1px solid var(--ce-border)" }}>
          ↑ ↓ to move · Enter to run · Esc to close · ↓/↑ on the chart steps through the watchlist · / opens indicators
        </div>
      </div>
    </div>
  );
}
