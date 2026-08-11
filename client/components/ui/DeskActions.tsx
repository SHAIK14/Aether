"use client";

import { useState } from "react";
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

export function DeskActions({
  symbols,
  onExport,
  dense,
}: {
  symbols: string[];
  onExport: () => void;
  dense?: boolean;
}) {
  const [msg, setMsg] = useState<string | null>(null);

  const flash = (text: string) => {
    setMsg(text);
    window.setTimeout(() => setMsg(null), 1800);
  };

  const btn =
    "inline-flex items-center gap-1.5 rounded-md border border-border bg-page px-2 py-1 text-[11px] font-semibold text-secondary transition-colors hover:border-primary hover:bg-hover hover:text-primary disabled:opacity-40";

  return (
    <div className="flex items-center gap-1.5">
      {msg && <span className="font-data text-[10px] text-secondary">{msg}</span>}
      <button
        type="button"
        disabled={!symbols.length}
        title="Copy as NSE:SYMBOL,NSE:SYMBOL,… (TradingView)"
        onClick={async () => {
          try {
            const n = await copyTickers(symbols);
            flash(n ? `Copied ${n}` : "Nothing to copy");
          } catch {
            flash("Copy failed");
          }
        }}
        className={btn}
      >
        <IconCopy />
        {!dense && <span>Copy</span>}
      </button>
      <button
        type="button"
        disabled={!symbols.length}
        title="Download CSV (opens in Excel)"
        onClick={() => {
          onExport();
          flash("CSV saved");
        }}
        className={btn}
      >
        <IconDownload />
        {!dense && <span>Export</span>}
      </button>
    </div>
  );
}
