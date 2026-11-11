"use client";

import { useMemo, useRef, useState } from "react";

function IconCalendar({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3.5" width="12" height="10.5" rx="1.5" />
      <path d="M2 6.5h12M5 2v3M11 2v3" />
    </svg>
  );
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseYmd(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

/** Calendar popover restricted to the trading dates the caller actually has data for. */
export function DateDropdown({
  value,
  dates,
  onChange,
}: {
  value: string;
  dates: string[];
  onChange: (d: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState(() => parseYmd(value));
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const allowed = useMemo(() => new Set(dates), [dates]);

  const closeAndReturnFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const startWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = Array(startWeekday).fill(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          closeAndReturnFocus();
        }
      }}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setViewDate(parseYmd(value));
          setOpen((v) => !v);
        }}
        className="flex min-h-9 items-center gap-1.5 rounded-[10px] border border-border bg-raised px-2.5 py-1.5 font-data text-xs font-medium text-primary transition-colors hover:border-border-strong hover:bg-hover"
      >
        <IconCalendar />
        {parseYmd(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Select trading date"
          className="absolute right-0 top-[calc(100%+6px)] z-[100] w-64 rounded-[14px] border border-border bg-surface p-3 shadow-[var(--shadow-popover)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setViewDate(new Date(year, month - 1, 1))}
              aria-label="Previous month"
              className="ui-icon-button !h-8 !min-h-8 !w-8"
            >
              ‹
            </button>
            <span className="text-[12px] font-semibold">
              {viewDate.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
            </span>
            <button
              type="button"
              onClick={() => setViewDate(new Date(year, month + 1, 1))}
              aria-label="Next month"
              className="ui-icon-button !h-8 !min-h-8 !w-8"
            >
              ›
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {WEEKDAYS.map((d, i) => (
              <span key={i} className="py-1 font-data text-xs text-muted">
                {d}
              </span>
            ))}
            {cells.map((date, i) => {
              if (!date) return <span key={i} />;
              const key = ymd(date);
              const isAllowed = allowed.has(key);
              const isSelected = key === value;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={!isAllowed}
                  onClick={() => {
                    onChange(key);
                    closeAndReturnFocus();
                  }}
                  className={`rounded-lg py-1.5 font-data text-xs tabular-nums ${
                    isSelected ? "is-selected-slab" : isAllowed ? "text-primary hover:bg-hover" : "cursor-default text-muted opacity-35"
                  }`}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
