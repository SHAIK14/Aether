"use client";

/** A button that opens a popover; closes on outside click or Escape. */

import { useEffect, useRef, useState, type ReactNode } from "react";
import s from "./workspace.module.css";

export function Menu({
  label,
  title,
  children,
  align = "left",
  className,
}: {
  label: ReactNode;
  title?: string;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button type="button" title={title} aria-expanded={open} className={className ?? s.btn} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && <div className={`${s.popover} ${align === "right" ? s.popRight : ""}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function Dialog({ title, onClose, children, actions }: { title: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className={s.dialogBack} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={s.dialog} role="dialog" aria-modal="true">
        <div className={s.dialogHead}>
          <span style={{ flex: 1 }}>{title}</span>
          {actions}
          <button type="button" className={`${s.btn} ${s.iconBtn}`} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className={s.dialogBody}>{children}</div>
      </div>
    </div>
  );
}
