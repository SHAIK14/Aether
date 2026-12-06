"use client";

import { useRef, useState } from "react";
import { copyTickers, tickerBatches } from "@/lib/exportDesk";
import { openInChart } from "@/lib/chartEngine/handoff";

function IconCopy({ className }: { className?: string }) {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="2" />
      <path
        d="M5 15V5a2 2 0 0 1 2-2h10"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconDownload({ className }: { className?: string }) {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 3v12m0 0 4-4m-4 4-4-4M5 21h14"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconTake({ className }: { className?: string }) {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4 7h16M4 12h10M4 17h7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Copy / CSV tucked in a hover menu — Amicro morph is the status word, not a second toolbar. */
export function DeskActions({
  symbols,
  onExport,
  dense,
  selectedSymbols,
  onExportSelected,
  onClearSelection,
  name,
}: {
  symbols: string[];
  /** List name shown in the chart's list tab (defaults to the page title). */
  name?: string;
  onExport: () => void;
  dense?: boolean;
  /** When a row/chart selection exists, this menu also drives it — a
   * "Selected (N)" copy/export/clear block, shown only while N > 0. Replaces
   * the old docked selection bar. */
  selectedSymbols?: string[];
  onExportSelected?: () => void;
  onClearSelection?: () => void;
}) {
  const selCount = selectedSymbols?.length ?? 0;
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const leave = useRef<number | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const flash = (text: string) => {
    setMsg(text);
    window.setTimeout(() => setMsg(null), 1600);
  };

  const openNow = () => {
    if (leave.current) window.clearTimeout(leave.current);
    setOpen(true);
  };
  const closeSoon = () => {
    if (leave.current) window.clearTimeout(leave.current);
    leave.current = window.setTimeout(() => setOpen(false), 140);
  };
  const closeAndReturnFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const item =
    "flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-primary hover:bg-hover disabled:opacity-40";

  return (
    <div
      ref={rootRef}
      className="relative"
      onMouseEnter={openNow}
      onMouseLeave={closeSoon}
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
        disabled={!symbols.length}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-[9px] border border-border bg-raised px-2.5 py-1 text-xs font-semibold text-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-primary disabled:opacity-40"
        title="Open in chart, copy tickers or export CSV"
      >
        <IconTake />
        {!dense && <span>{msg ?? (selCount > 0 ? `Chart / Copy · ${selCount}` : "Chart / Copy")}</span>}
        {dense && msg && <span className="font-data text-xs">{msg}</span>}
        {dense && !msg && selCount > 0 && (
          <span className="ui-badge px-1.5 py-px font-data" data-tone="accent">{selCount}</span>
        )}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-20 min-w-[10rem] overflow-hidden rounded-[12px] border border-border bg-surface p-1 shadow-[var(--shadow-popover)]"
        >
          <button
            type="button"
            role="menuitem"
            disabled={!symbols.length}
            className={item}
            title="Open every stock here in the chart; ↓/↑ steps through them, PageDown fills the grid"
            onClick={() => {
              const list =
                selCount > 0 && selectedSymbols ? selectedSymbols : symbols;
              openInChart(
                name ?? (document.title.split(/[·|–-]/)[0].trim() || "List"),
                list,
              );
              setOpen(false);
            }}
          >
            <span aria-hidden className="w-[14px] text-center">
              ↗
            </span>
            Open {selCount > 0 ? `${selCount} selected` : "all"} in chart
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!symbols.length}
            className={item}
            title="Copy as NSE:SYMBOL,NSE:SYMBOL,… (TradingView)"
            onClick={async () => {
              try {
                const n = await copyTickers(symbols);
                flash(n ? `Copied ${n}` : "Nothing to copy");
              } catch {
                flash("Copy failed");
              }
              setOpen(false);
            }}
          >
            <IconCopy />
            Copy {tickerBatches(symbols).length ? "all" : "tickers"}
          </button>
          {tickerBatches(symbols).length > 0 && (
            <>
              <p className="px-2.5 pb-0.5 pt-1 font-data text-xs text-muted">
                Batches of 30 · TradingView free
              </p>
              {tickerBatches(symbols).map((b) => (
                <button
                  key={b.label}
                  type="button"
                  role="menuitem"
                  className={`${item} justify-between font-data`}
                  onClick={async () => {
                    try {
                      const n = await copyTickers(b.symbols);
                      flash(`Copied ${b.label}`);
                      void n;
                    } catch {
                      flash("Copy failed");
                    }
                    setOpen(false);
                  }}
                >
                  <span className="flex items-center gap-2">
                    <IconCopy />
                    {b.label}
                  </span>
                  <span className="text-xs text-muted">{b.symbols.length}</span>
                </button>
              ))}
              <div className="my-1 border-t border-border" />
            </>
          )}
          <button
            type="button"
            role="menuitem"
            disabled={!symbols.length}
            className={item}
            title="Download CSV (opens in Excel)"
            onClick={() => {
              onExport();
              flash("CSV saved");
              setOpen(false);
            }}
          >
            <IconDownload />
            Export CSV
          </button>

          {selCount > 0 && (
            <>
              <div className="my-1 border-t border-border" />
              <p className="px-2.5 pb-0.5 pt-1 font-data text-xs text-muted">
                Selected · {selCount}
              </p>
              <button
                type="button"
                role="menuitem"
                className={item}
                title="Copy the selected tickers as NSE:SYMBOL,… (TradingView)"
                onClick={async () => {
                  try {
                    const n = await copyTickers(selectedSymbols ?? []);
                    flash(n ? `Copied ${n}` : "Nothing to copy");
                  } catch {
                    flash("Copy failed");
                  }
                  setOpen(false);
                }}
              >
                <IconCopy />
                Copy selected ({selCount})
              </button>
              {tickerBatches(selectedSymbols ?? []).map((b) => (
                <button
                  key={b.label}
                  type="button"
                  role="menuitem"
                  className={`${item} justify-between font-data`}
                  onClick={async () => {
                    try {
                      await copyTickers(b.symbols);
                      flash(`Copied ${b.label}`);
                    } catch {
                      flash("Copy failed");
                    }
                    setOpen(false);
                  }}
                >
                  <span className="flex items-center gap-2">
                    <IconCopy />
                    {b.label}
                  </span>
                  <span className="text-xs text-muted">{b.symbols.length}</span>
                </button>
              ))}
              {onExportSelected && (
                <button
                  type="button"
                  role="menuitem"
                  className={item}
                  title="Download the selected rows as CSV"
                  onClick={() => {
                    onExportSelected();
                    flash("CSV saved");
                    setOpen(false);
                  }}
                >
                  <IconDownload />
                  Export selected ({selCount})
                </button>
              )}
              {onClearSelection && (
                <button
                  type="button"
                  role="menuitem"
                  className={item}
                  onClick={() => {
                    onClearSelection();
                    setOpen(false);
                  }}
                >
                  <IconTake />
                  Clear selection
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
