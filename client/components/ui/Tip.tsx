"use client";

import { useId, useState } from "react";

/** Compact heading with hover explanation — keeps the desk clean. */
export function TipHeading({
  children,
  tip,
  as: Tag = "h2",
  className = "",
}: {
  children: React.ReactNode;
  tip: string;
  as?: "h1" | "h2" | "h3" | "span";
  className?: string;
}) {
  return (
    <Tag className={`inline-flex max-w-full items-baseline gap-1.5 ${className}`}>
      <span>{children}</span>
      <Tip tip={tip} />
    </Tag>
  );
}

export function Tip({ tip, label = "?" }: { tip: string; label?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex shrink-0"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        aria-label="More info"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-border text-[10px] font-bold leading-none text-secondary hover:border-primary hover:text-primary"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {label}
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className="absolute left-1/2 top-[calc(100%+6px)] z-[80] w-64 -translate-x-1/2 rounded-lg border border-border bg-surface px-3 py-2 text-left text-[11px] font-normal leading-snug text-secondary shadow-lg normal-case tracking-normal"
        >
          {tip}
        </span>
      )}
    </span>
  );
}
