"use client";

import { useMemo } from "react";
import { StockLink } from "@/components/stock/StockLink";
import type { EarningsEvent } from "@/lib/api";
import { ymdLocal } from "@/lib/earnings";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

type Props = {
  label: string;
  from: string;
  grid: Array<{ iso: string; n: number } | null>;
  byDay: Map<string, EarningsEvent[]>;
  selectedDay: string | null;
  onSelectDay: (iso: string | null) => void;
  onShiftMonth: (dir: -1 | 1) => void;
  filed: number;
  upcoming: number;
};

/** Notion-style event pill inside a day cell. */
function EventPill({
  e,
  selected,
}: {
  e: EarningsEvent;
  selected: boolean;
}) {
  const upcoming = e.status === "scheduled";
  return (
    <span
      // One cue for "not filed yet": a dashed border. No italics, no fading (both failed contrast).
      className={`block truncate rounded px-1.5 py-0.5 font-data text-xs font-medium leading-tight ${
        selected
          ? "border border-transparent bg-accent-soft text-primary"
          : upcoming
            ? "border border-dashed border-border-strong text-secondary"
            : "border border-transparent bg-raised text-primary"
      }`}
    >
      <StockLink
        symbol={e.symbol}
        className="font-data text-xs leading-tight hover:underline"
      />
    </span>
  );
}

/** Shadcn-style dot row for busy-day glance (max 5 dots). */
function DotRow({ count, max }: { count: number; max: number }) {
  if (count <= 0) return null;
  const dots = Math.min(5, Math.ceil((count / Math.max(1, max)) * 5));
  return (
    <div className="mt-auto flex gap-0.5 pt-1">
      {Array.from({ length: dots }, (_, i) => (
        <span
          key={i}
          className="size-1 rounded-full bg-primary"
          style={{ opacity: 0.25 + (i / 5) * 0.55 }}
        />
      ))}
    </div>
  );
}

export function EarningsMonthCalendar({
  label,
  from,
  grid,
  byDay,
  selectedDay,
  onSelectDay,
  onShiftMonth,
  filed,
  upcoming,
}: Props) {
  const today = ymdLocal(new Date());
  const maxCount = Math.max(1, ...Array.from(byDay.values()).map((v) => v.length));

  const monthLong = useMemo(() => {
    const d = new Date(`${from}T00:00:00`);
    return d.toLocaleString("en-IN", { month: "long", year: "numeric" });
  }, [from]);

  return (
    <section className="overflow-hidden ui-surface">
      {/* Notion-like month header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-0.5 rounded-lg border border-border bg-page p-0.5">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => onShiftMonth(-1)}
              className="rounded-md px-2.5 py-1.5 text-[13px] text-secondary transition-colors hover:bg-hover hover:text-primary"
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => onShiftMonth(1)}
              className="rounded-md px-2.5 py-1.5 text-[13px] text-secondary transition-colors hover:bg-hover hover:text-primary"
            >
              ›
            </button>
          </div>
          <div>
            <h2 className="text-[22px] font-semibold tracking-tight text-primary">{monthLong}</h2>
            <p className="font-data text-xs text-muted">
              {label} · {filed} filed
              {upcoming > 0 ? ` · ${upcoming} upcoming` : ""}
            </p>
          </div>
        </div>
        <p className="text-xs text-muted">
          Select a day to slice the blotter · optional: calendar follows table filters
        </p>
      </div>

      <div className="overflow-x-auto">
      <div className="grid min-w-[42rem] grid-cols-7 border-b border-border bg-raised">
        {WEEK.map((d) => (
          <div
            key={d}
            className="py-2 text-center text-xs font-semibold text-muted"
          >
            {d}
          </div>
        ))}
      </div>

      {/* Calendar grid — continuous borders (Notion week rows) */}
      <div className="grid min-w-[42rem] grid-cols-7">
        {grid.map((cell, i) => {
          if (!cell) {
            return (
              <div
                key={`pad-${i}`}
                className="min-h-[96px] border-b border-r border-border bg-page/40 last:border-r-0"
              />
            );
          }

          const dayEvents = byDay.get(cell.iso) ?? [];
          const isSelected = selectedDay === cell.iso;
          const isToday = cell.iso === today;
          const hasEvents = dayEvents.length > 0;
          const preview = dayEvents.slice(0, 2);
          const col = i % 7;
          const isWeekend = col >= 5;

          return (
            <div
              key={cell.iso}
              role="button"
              tabIndex={0}
              onClick={() => onSelectDay(isSelected ? null : cell.iso)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelectDay(isSelected ? null : cell.iso);
                }
              }}
              className={`group relative flex min-h-[96px] flex-col border-b border-r border-border p-2 text-left transition-colors last:border-r-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset ${
                isWeekend && !isSelected ? "bg-page/30" : "bg-surface"
              } ${hasEvents || isSelected ? "hover:bg-hover" : "cursor-default"}`}
              style={
                isSelected
                  ? {
                      background: "var(--select-surface-bg)",
                      color: "var(--select-surface-fg)",
                    }
                  : undefined
              }
            >
              <div className="flex items-start justify-between gap-1">
                <span
                  className={`inline-flex size-7 items-center justify-center rounded-full font-data text-[13px] font-semibold ${
                    isToday && !isSelected
                      ? "bg-accent text-accent-ink"
                      : isSelected
                        ? ""
                        : "text-primary"
                  }`}
                >
                  {cell.n}
                </span>
                {hasEvents && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-data text-xs font-semibold tabular-nums ${
                      isSelected ? "bg-surface text-primary" : "bg-raised text-secondary"
                    }`}
                  >
                    {dayEvents.length}
                  </span>
                )}
              </div>

              {hasEvents ? (
                <div className="mt-1.5 flex min-h-0 flex-1 flex-col gap-0.5">
                  {preview.map((e, j) => (
                    <EventPill key={`${e.symbol}-${j}`} e={e} selected={isSelected} />
                  ))}
                  {dayEvents.length > preview.length && (
                    <span className="px-0.5 font-data text-xs text-secondary">
                      +{dayEvents.length - preview.length} more
                    </span>
                  )}
                  {!isSelected && <DotRow count={dayEvents.length} max={maxCount} />}
                </div>
              ) : (
                <div className="mt-auto pt-2 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden>
                  <span className="text-xs text-muted">—</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
      </div>
    </section>
  );
}
