"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type SelectOption = { value: string; label: string };

/** Button + portalled popover replacement for a native <select> — no OS/Chrome
 * menu, viewport-clamped, keyboard + click-away closed. Shared across scan,
 * industries, sectors, groups. */
export function Select({
  value,
  onChange,
  options,
  className = "",
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: SelectOption[];
  className?: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    const reposition = () => {
      if (!btnRef.current) return;
      const r = btnRef.current.getBoundingClientRect();
      const width = Math.max(r.width, 96);
      const left = Math.min(r.left, window.innerWidth - width - 8);
      setRect({ top: r.bottom + 4, left: Math.max(8, left), width });
    };
    reposition();
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  const current = options.find((o) => o.value === value)?.label ?? value;

  return (
    <div className={`relative ${className}`}>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current}`}
        onClick={() => setOpen((v) => !v)}
        className={`flex min-h-9 w-full items-center justify-between gap-1.5 rounded-[10px] border bg-surface px-2.5 py-1 font-data text-xs font-medium text-primary transition-colors ${
          open ? "border-accent ring-2 ring-accent/15" : "border-border hover:border-border-strong"
        }`}
      >
        <span className="truncate">{current}</span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        >
          <path d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </button>
      {open &&
        rect &&
        typeof document !== "undefined" &&
        createPortal(
          <ul
            ref={popRef}
            role="listbox"
            style={{ position: "fixed", top: rect.top, left: rect.left, minWidth: rect.width }}
            className="z-[80] max-h-56 overflow-auto rounded-[10px] border border-border bg-surface py-1 shadow-[var(--shadow-popover)]"
          >
            {options.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={o.value === value}
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  className={`flex min-h-8 w-full items-center gap-2 whitespace-nowrap px-2.5 py-1.5 text-left font-data text-xs transition-colors hover:bg-hover ${
                    o.value === value ? "bg-accent-soft font-semibold text-accent" : "text-secondary"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${o.value === value ? "bg-accent" : "bg-transparent"}`} />
                  {o.label}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </div>
  );
}

/** ["1d", ["1w", "1 week"]] -> [{value:"1d",label:"1d"}, {value:"1w",label:"1 week"}] */
export const OPT = (arr: (string | [string, string])[]): SelectOption[] =>
  arr.map((x) => (Array.isArray(x) ? { value: x[0], label: x[1] } : { value: x, label: x }));
