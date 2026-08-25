"use client";

import { useRef, useState } from "react";
import { copyTickers } from "@/lib/exportDesk";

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
}: {
  symbols: string[];
  onExport: () => void;
  dense?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] font-semibold text-primary hover:bg-hover disabled:opacity-40";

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
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-page px-2 py-1 text-[11px] font-semibold text-secondary hover:border-primary hover:text-primary disabled:opacity-40"
        title="Copy tickers or export CSV"
      >
        <IconTake />
        {!dense && <span>{msg ?? "Copy / Export"}</span>}
        {dense && msg && <span className="font-data text-[10px]">{msg}</span>}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+4px)] z-20 min-w-[9.5rem] overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-lg"
        >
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
            Copy tickers
          </button>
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
        </div>
      )}
    </div>
  );
}
