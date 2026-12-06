"use client";

/** What a dashboard section shows before its data arrives, or when it failed. */

import { DeskLoader } from "@/components/ui/DeskLoader";

export type LoadState = "loading" | "error" | "ok";

export function SectionState({ title, state, onRetry, height = "h-40" }: { title: string; state: LoadState; onRetry?: () => void; height?: string }) {
  return (
    <section className={`ui-surface shrink-0 px-3 py-3 ${height}`} aria-busy={state === "loading"}>
      <h2 className="text-[12px] font-medium text-muted">{title}</h2>
      {state === "loading" ? (
        <DeskLoader variant="inline" label={`Loading ${title.toLowerCase()}…`} />
      ) : (
        <div className="flex h-full items-center justify-center gap-3 pb-6 text-[12px] text-muted">
          Could not load this section.
          {onRetry && (
            <button type="button" onClick={onRetry} className="rounded-md border border-border px-2 py-0.5 font-medium text-primary hover:bg-hover">
              Retry
            </button>
          )}
        </div>
      )}
    </section>
  );
}
