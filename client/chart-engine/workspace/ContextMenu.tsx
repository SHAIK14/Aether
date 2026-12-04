"use client";

/** A right-click menu at the pointer. Items can open a sub-menu. Closes on outside
 * click, Escape, scroll or after a choice. */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import s from "./workspace.module.css";

export type MenuItem =
  | { kind?: "item"; label: ReactNode; hint?: string; onClick?: () => void; disabled?: boolean; danger?: boolean; submenu?: MenuItem[]; swatch?: string }
  | { kind: "separator" }
  | { kind: "title"; label: string };

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [open, setOpen] = useState<number | null>(null);

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.min(x, window.innerWidth - r.width - 8), y: Math.min(y, window.innerHeight - r.height - 8) });
  }, [x, y]);

  useEffect(() => {
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} className={s.ctxMenu} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      <MenuList items={items} open={open} setOpen={setOpen} onClose={onClose} />
    </div>
  );
}

function MenuList({ items, open, setOpen, onClose }: { items: MenuItem[]; open: number | null; setOpen(i: number | null): void; onClose(): void }) {
  return (
    <>
      {items.map((it, i) => {
        if (it.kind === "separator") return <div key={i} className={s.ctxSep} />;
        if (it.kind === "title") return <div key={i} className={s.menuTitle}>{it.label}</div>;
        return (
          <div key={i} style={{ position: "relative" }} onMouseEnter={() => setOpen(it.submenu ? i : null)}>
            <button
              type="button"
              disabled={it.disabled}
              className={`${s.menuItem} ${it.danger ? s.down : ""} ${open === i ? s.menuItemActive : ""}`}
              onClick={() => {
                if (it.submenu) return setOpen(open === i ? null : i);
                it.onClick?.();
                onClose();
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                {it.swatch && <span className={s.flagDot} style={{ background: it.swatch }} />}
                {it.label}
              </span>
              <span className={s.menuHint}>{it.submenu ? "›" : it.hint}</span>
            </button>
            {it.submenu && open === i && (
              <div className={s.ctxMenu} style={{ position: "absolute", left: "100%", top: -4 }}>
                <SubList items={it.submenu} onClose={onClose} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function SubList({ items, onClose }: { items: MenuItem[]; onClose(): void }) {
  const [open, setOpen] = useState<number | null>(null);
  return <MenuList items={items} open={open} setOpen={setOpen} onClose={onClose} />;
}
