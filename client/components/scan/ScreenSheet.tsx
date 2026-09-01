"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  WIDGETS,
  DESK_WIDGETS,
  clauseCaption,
  encodeBand,
  encodeGrowth,
  encodeMa,
  encodeRet,
  encodeStreak,
  parsePipe,
  stampWidget,
  widgetKey,
  type ScanClause,
  type ScanGroup,
  type Widget,
} from "@/lib/scanAtoms";
import { PRESET_FOLDERS, PRESETS, type ScanPreset } from "@/lib/scanPresets";
import type { SavedScan } from "@/lib/scanStore";
import { useScanTaxonomy } from "@/lib/scanTaxonomy";

/* ---------- sections ---------- */

const SECTIONS: { cat: Widget["cat"]; label: string; hint: string }[] = [
  { cat: "Price & volume", label: "Size, liquidity & returns", hint: "Market cap, turnover, volume, price moves, position vs 52-week" },
  { cat: "Technicals", label: "Trend & strength", hint: "RS rating, moving averages, structure, volume character" },
  { cat: "Print", label: "Earnings", hint: "Growth, streaks, margins, acceleration" },
  { cat: "Quality", label: "Quality & ownership", hint: "Returns on capital, valuation, pledge, institutions, F&O" },
];

function clauseKey(c: ScanClause): string {
  if (c.id === "band") return `band:${parsePipe(c.value)[0]}`;
  if (c.id === "ma" || c.id === "ret" || c.id === "growth" || c.id === "streak") return c.id;
  const w = WIDGETS.find((x) => "clause" in x && x.clause === c.id);
  return w ? widgetKey(w) : c.id;
}

/* ---------- custom Select (no native <select> — button + popover) ---------- */

function Select({
  value,
  onChange,
  options,
  className = "",
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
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
      setRect({ top: r.bottom + 4, left: r.left, width: r.width });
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
        className={`flex w-full items-center justify-between gap-1.5 rounded-md border bg-surface px-2 py-1 font-data text-[12px] font-medium text-primary transition-colors ${
          open ? "border-primary" : "border-border hover:border-border-strong"
        }`}
      >
        <span className="truncate">{current}</span>
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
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
            style={{ position: "fixed", top: rect.top, left: rect.left, minWidth: Math.max(rect.width, 96) }}
            className="z-[80] max-h-56 overflow-auto rounded-md border border-border bg-surface py-1 shadow-xl"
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
                  className={`flex w-full items-center gap-2 whitespace-nowrap px-2.5 py-1.5 text-left font-data text-[12px] transition-colors hover:bg-hover ${
                    o.value === value ? "font-semibold text-primary" : "text-secondary"
                  }`}
                >
                  <span className={`h-1 w-1 rounded-full ${o.value === value ? "bg-primary" : "bg-transparent"}`} />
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

const OPT = (arr: (string | [string, string])[]) =>
  arr.map((x) => (Array.isArray(x) ? { value: x[0], label: x[1] } : { value: x, label: x }));

/* ---------- number box ---------- */

function NumBox({
  value,
  placeholder,
  label,
  onCommit,
  onClear,
}: {
  value: number | "";
  placeholder?: string;
  label: string;
  onCommit: (n: number) => void;
  onClear: () => void;
}) {
  const [raw, setRaw] = useState(value === "" ? "" : String(value));
  useEffect(() => setRaw(value === "" ? "" : String(value)), [value]);
  return (
    <input
      inputMode="decimal"
      aria-label={label}
      value={raw}
      placeholder={placeholder}
      onChange={(e) => {
        setRaw(e.target.value);
        if (e.target.value.trim() === "") return onClear();
        const n = parseFloat(e.target.value);
        if (Number.isFinite(n)) onCommit(n);
      }}
      className="w-16 rounded-md border border-border bg-surface px-2 py-1 text-right font-data text-[13px] font-medium tabular-nums text-primary outline-none transition-colors placeholder:font-normal placeholder:text-muted focus:border-primary"
    />
  );
}

/* ---------- one always-visible filter row ---------- */

function ControlWrap({ children }: { children: ReactNode }) {
  return <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">{children}</span>;
}

function FilterRow({
  widget,
  clause,
  onUpsert,
  onRemove,
}: {
  widget: Widget;
  clause: ScanClause | undefined;
  onUpsert: (value: ScanClause["value"]) => void;
  onRemove: () => void;
}) {
  const tax = useScanTaxonomy();
  const active = clause != null;
  const p = clause ? parsePipe(clause.value) : [];
  const isMax = /≤|max|below/i.test(widget.label);

  return (
    <div
      className={`flex min-w-0 items-center gap-3 rounded-md px-2 py-2 transition-colors ${
        active ? "bg-active-wash shadow-[inset_2px_0_0_var(--active-mark)]" : "hover:bg-hover/60"
      }`}
    >
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className={`truncate text-[13px] ${active ? "font-semibold text-primary" : "font-medium text-primary"}`}>
          {widget.label}
        </span>
        <button
          type="button"
          aria-label={`${widget.label} — what this filter means`}
          title={widget.hint}
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border-strong font-data text-[11px] leading-none text-secondary hover:border-primary hover:text-primary"
        >
          i
        </button>
        {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-active-mark" aria-hidden />}
        {active && <span className="sr-only">— modified</span>}
      </span>

      <ControlWrap>
        {widget.kind === "band" && (
          <>
            <NumBox
              label={`${widget.label} minimum`}
              value={p[1] != null && Number(p[1]) > widget.lo ? Number(p[1]) : ""}
              placeholder={String(widget.lo)}
              onCommit={(lo) => {
                const hi = p[2] ?? String(widget.hi);
                if (lo <= widget.lo && Number(hi) >= widget.hi) onRemove();
                else onUpsert(encodeBand(widget.field, String(lo), hi));
              }}
              onClear={() => {
                const hi = p[2] ?? String(widget.hi);
                if (Number(hi) >= widget.hi) onRemove();
                else onUpsert(encodeBand(widget.field, String(widget.lo), hi));
              }}
            />
            <span className="text-[11px] text-muted">to</span>
            <NumBox
              label={`${widget.label} maximum`}
              value={p[2] != null && Number(p[2]) < widget.hi ? Number(p[2]) : ""}
              placeholder={String(widget.hi)}
              onCommit={(hi) => {
                const lo = p[1] ?? String(widget.lo);
                if (Number(lo) <= widget.lo && hi >= widget.hi) onRemove();
                else onUpsert(encodeBand(widget.field, lo, String(hi)));
              }}
              onClear={() => {
                const lo = p[1] ?? String(widget.lo);
                if (Number(lo) <= widget.lo) onRemove();
                else onUpsert(encodeBand(widget.field, lo, String(widget.hi)));
              }}
            />
            {widget.unit && <span className="w-5 text-[11px] text-muted">{widget.unit}</span>}
          </>
        )}

        {widget.kind === "min" && (
          <>
            <span className="font-data text-[12px] font-semibold text-secondary">{isMax ? "≤" : "≥"}</span>
            <NumBox
              label={`${widget.label} threshold`}
              value={active && typeof clause!.value === "number" ? (clause!.value as number) : ""}
              placeholder={String(widget.suggest)}
              onCommit={(n) => onUpsert(n)}
              onClear={onRemove}
            />
            {widget.unit && <span className="w-5 text-[11px] text-muted">{widget.unit}</span>}
          </>
        )}

        {widget.kind === "flag" && (
          <button
            type="button"
            role="switch"
            aria-checked={active}
            aria-label={widget.label}
            onClick={() => (active ? onRemove() : onUpsert(widget.clause === "no_circuit" ? 5 : true))}
            className={`flex h-[18px] w-8 items-center rounded-full p-0.5 transition-colors ${active ? "bg-primary" : "bg-track"}`}
          >
            <span className={`h-3.5 w-3.5 rounded-full bg-surface shadow-sm transition-transform ${active ? "translate-x-[14px]" : ""}`} />
          </button>
        )}

        {widget.kind === "ret" && (
          <>
            <Select label="Return window" className="w-[58px]" value={p[0] ?? "1w"} onChange={(v) => onUpsert(encodeRet(v, p[1] ?? "ge", p[2] ?? "5", p[3] ?? "20"))} options={OPT([["1d", "1D"], ["1w", "1W"], ["1m", "1M"], ["3m", "3M"], ["6m", "6M"], ["1y", "1Y"]])} />
            <Select label="Return comparison" className="w-[50px]" value={p[1] ?? "ge"} onChange={(v) => onUpsert(encodeRet(p[0] ?? "1w", v, p[2] ?? "5", p[3] ?? "20"))} options={OPT([["ge", "≥"], ["le", "≤"], ["between", "↔"]])} />
            <NumBox
              label={`${widget.label} percent`}
              value={active && p[2] ? Number(p[2]) : ""}
              placeholder="5"
              onCommit={(n) => onUpsert(encodeRet(p[0] ?? "1w", p[1] ?? "ge", String(n), p[3] ?? ""))}
              onClear={onRemove}
            />
            <span className="w-5 text-[11px] text-muted">%</span>
          </>
        )}

        {widget.kind === "ma" &&
          (active ? (
            <>
              <Select label="Moving-average type" className="w-[64px]" value={p[0] ?? "sma"} onChange={(v) => {
                const per = (v === "ema" ? ["20", "50"] : ["50", "150", "200"]).includes(p[1]) ? p[1] : v === "ema" ? "20" : "50";
                onUpsert(encodeMa(v, per, p[2] ?? "below"));
              }} options={OPT(["sma", "ema"].map((k) => [k, k.toUpperCase()]))} />
              <Select label="Moving-average length" className="w-[62px]" value={p[1] ?? "50"} onChange={(v) => onUpsert(encodeMa(p[0] ?? "sma", v, p[2] ?? "below"))} options={OPT(p[0] === "ema" ? ["20", "50"] : ["50", "150", "200"])} />
              <Select label="Price vs moving average" className="w-[112px]" value={p[2] ?? "below"} onChange={(v) => onUpsert(encodeMa(p[0] ?? "sma", p[1] ?? "50", v))} options={OPT([["above", "Above price"], ["below", "Below price"], ["above_pct", "Above 0–10%"], ["below_pct", "Below 0–10%"]])} />
              <button type="button" onClick={onRemove} aria-label="Remove moving-average rule" className="text-[14px] leading-none text-muted hover:text-down">×</button>
            </>
          ) : (
            <button type="button" onClick={() => onUpsert(encodeMa("sma", "50", "above"))} className="rounded-md border border-border px-2.5 py-1 font-data text-[11px] font-semibold text-secondary hover:border-primary hover:text-primary">
              Add rule
            </button>
          ))}

        {widget.kind === "growth" && (
          <>
            <Select label="Growth metric" className="w-[68px]" value={p[0] ?? "sales"} onChange={(v) => onUpsert(encodeGrowth(v, p[1] ?? "yoy", p[2] ?? "ge", p[3] ?? "15"))} options={OPT([["sales", "Sales"], ["pat", "PAT"], ["eps", "EPS"], ["opm", "OPM"]])} />
            <Select label="Growth period" className="w-[60px]" value={p[1] ?? "yoy"} onChange={(v) => onUpsert(encodeGrowth(p[0] ?? "sales", v, p[2] ?? "ge", p[3] ?? "15"))} options={OPT([["yoy", "YoY"], ["qoq", "QoQ"]])} />
            <NumBox label={`${widget.label} percent`} value={active && p[3] ? Number(p[3]) : ""} placeholder="15" onCommit={(n) => onUpsert(encodeGrowth(p[0] ?? "sales", p[1] ?? "yoy", p[2] ?? "ge", String(n)))} onClear={onRemove} />
            <span className="w-5 text-[11px] text-muted">%</span>
          </>
        )}

        {widget.kind === "streak" && (
          <>
            <Select label="Streak metric" className="w-[92px]" value={p[0] ?? "sales"} onChange={(v) => onUpsert(encodeStreak(v, p[1] ?? "3"))} options={OPT([["sales", "Sales ↑"], ["pat", "PAT ↑"], ["eps", "EPS ↑"], ["opm", "OPM ↑"], ["pat_pos", "PAT +ve"]])} />
            <NumBox label={`${widget.label} quarters`} value={active && p[1] ? Number(p[1]) : ""} placeholder="3" onCommit={(n) => onUpsert(encodeStreak(p[0] ?? "sales", String(n)))} onClear={onRemove} />
            <span className="w-5 text-[11px] text-muted">Q</span>
          </>
        )}

        {widget.kind === "pick" && (
          <Select
            label={widget.label}
            className="w-[172px]"
            value={active && typeof clause!.value === "string" ? (clause!.value as string) : ""}
            onChange={(v) => (v ? onUpsert(v) : onRemove())}
            options={[
              { value: "", label: "any" },
              ...(widget.pick === "sector"
                ? tax.sectors.map((s) => ({ value: s, label: s }))
                : tax.industries.map((i) => ({ value: i.industry, label: i.industry }))),
            ]}
          />
        )}

        {widget.kind === "text" && (
          <input
            className="w-28 rounded-md border border-border bg-surface px-2 py-1 font-data text-[12px] text-primary outline-none focus:border-primary"
            placeholder="contains…"
            value={active && typeof clause!.value === "string" ? (clause!.value as string) : ""}
            onChange={(e) => (e.target.value.trim() ? onUpsert(e.target.value) : onRemove())}
          />
        )}
      </ControlWrap>
    </div>
  );
}

/* ---------- screen picker ---------- */

function ScreenPicker({
  name,
  activeId,
  defaultId,
  saved,
  onPreset,
  onSaved,
}: {
  name: string;
  activeId: string | null;
  defaultId: string | null;
  saved: SavedScan[];
  onPreset: (p: ScanPreset) => void;
  onSaved: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-primary transition-colors hover:border-border-strong"
      >
        <span className="truncate">{name || "Custom — unsaved"}</span>
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden><path d="M3 4.5 6 7.5 9 4.5" /></svg>
      </button>
      {open && (
        <div className="absolute left-0 top-[calc(100%+4px)] z-40 max-h-[440px] w-[360px] overflow-auto rounded-lg border border-border bg-surface py-1 shadow-xl">
          {PRESET_FOLDERS.map((folder) => {
            const rows = PRESETS.filter((p) => p.folder === folder);
            if (!rows.length) return null;
            return (
              <div key={folder} className="px-1 py-0.5">
                <p className="px-2.5 py-1 font-data text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{folder}</p>
                {rows.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onPreset(p);
                      setOpen(false);
                    }}
                    className={`block w-full rounded-md px-2.5 py-2 text-left transition-colors hover:bg-hover ${activeId === p.id ? "bg-hover" : ""}`}
                  >
                    <span className="block text-[12px] font-semibold text-primary">{p.name}</span>
                    <span title={p.note} className="mt-0.5 block text-[11px] leading-snug text-secondary line-clamp-2">{p.note}</span>
                  </button>
                ))}
              </div>
            );
          })}
          {saved.length > 0 && (
            <div className="mt-1 border-t border-border px-1 pt-1">
              <p className="px-2.5 py-1 font-data text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Saved</p>
              {saved.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onSaved(s.id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[12px] font-medium text-primary transition-colors hover:bg-hover ${activeId === s.id ? "bg-hover" : ""}`}
                >
                  {s.name}
                  {s.id === defaultId && <span className="ml-auto font-data text-[11px] text-muted">default</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- the sheet ---------- */

export function ScreenSheet({
  open,
  onClose,
  name,
  groups,
  hits,
  universe,
  loading,
  saved,
  activeId,
  defaultId,
  onAdd,
  onSetVal,
  onPeel,
  onReset,
  onOpenPreset,
  onOpenSaved,
  universeCode,
  universeOptions,
  onUniverseChange,
  chrome,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  groups: ScanGroup[];
  hits: number;
  universe: number;
  loading: boolean;
  saved: SavedScan[];
  activeId: string | null;
  defaultId: string | null;
  onAdd: (c: ScanClause) => void;
  onSetVal: (gid: string, key: string, value: number | string) => void;
  onPeel: (gid: string, key: string) => void;
  onReset: () => void;
  onOpenPreset: (p: ScanPreset) => void;
  onOpenSaved: (id: string) => void;
  universeCode: string;
  universeOptions: { code: string; name: string; members: number }[];
  onUniverseChange: (code: string) => void;
  chrome?: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const panelRef = useRef<HTMLElement>(null);
  // portal target only exists on the client — match the server (null) on the
  // first client render, then mount, so hydration doesn't mismatch.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    // move focus into the panel and keep the background out of the tab order
    const t = window.setTimeout(() => {
      panelRef.current?.querySelector<HTMLElement>("button, [href], input, select, [tabindex]")?.focus();
    }, 0);
    const shell = document.getElementById("app-shell");
    shell?.setAttribute("inert", "");
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      shell?.removeAttribute("inert");
      document.body.style.overflow = "";
      opener?.focus?.();
    };
  }, [open, onClose]);

  const active = useMemo(
    () => groups.flatMap((g) => g.clauses.map((c) => ({ gid: g.id, c }))),
    [groups],
  );
  const byKey = useMemo(() => {
    const m = new Map<string, { gid: string; c: ScanClause }>();
    for (const row of active) m.set(clauseKey(row.c), row);
    return m;
  }, [active]);

  const advanced = groups.length > 1 || groups.some((g) => g.mode === "any");
  const sentence =
    active.length === 0
      ? "Whole universe — set any filter below to narrow it."
      : active.map(({ c }) => clauseCaption(c)).join("  ·  ");

  function upsert(w: Widget, value: ScanClause["value"]) {
    const hit = byKey.get(widgetKey(w));
    if (hit) onSetVal(hit.gid, hit.c.uid ?? hit.c.id, value as number | string);
    else {
      const c = stampWidget(w);
      c.value = value;
      onAdd(c);
    }
  }
  function remove(w: Widget) {
    const hit = byKey.get(widgetKey(w));
    if (hit) onPeel(hit.gid, hit.c.uid ?? hit.c.id);
  }

  if (!mounted) return null;
  return createPortal(
    <div className={`fixed inset-0 z-[60] overflow-hidden ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        onClick={onClose}
        aria-hidden
        className={`absolute inset-0 bg-black/30 motion-safe:transition-opacity motion-safe:duration-200 ${open ? "opacity-100" : "opacity-0"}`}
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="screen-sheet-title"
        className={`absolute inset-y-0 right-0 flex w-[900px] max-w-[96vw] flex-col overscroll-contain border-l border-border bg-surface shadow-2xl motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* header */}
        <div className="shrink-0 border-b border-border px-6 py-3.5">
          <div className="flex items-center gap-3">
            <h2 id="screen-sheet-title" className="text-[15px] font-semibold tracking-tight">Screen</h2>
            <div className="w-[300px]">
              <ScreenPicker name={name} activeId={activeId} defaultId={defaultId} saved={saved} onPreset={onOpenPreset} onSaved={onOpenSaved} />
            </div>
            <button
              type="button"
              onClick={() => setCollapsed(collapsed.size ? new Set() : new Set(SECTIONS.map((s) => s.cat)))}
              className="font-data text-[11px] font-medium text-secondary hover:text-primary"
            >
              {collapsed.size ? "Expand all" : "Collapse all"}
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="ml-auto text-[20px] leading-none text-muted hover:text-primary">×</button>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2.5 font-data">
            <span className="text-[22px] font-semibold tabular-nums text-primary">{loading ? "…" : hits.toLocaleString("en-IN")}</span>
            <span className="text-[12px] text-secondary">of {universe ? universe.toLocaleString("en-IN") : "—"} matches</span>
            {active.length > 0 && (
              <button type="button" onClick={onReset} className="ml-auto text-[11px] font-medium text-secondary underline decoration-border underline-offset-2 hover:text-primary">
                Reset
              </button>
            )}
          </div>
          <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-secondary">{sentence}</p>
          {advanced && <p className="mt-1 font-data text-[11px] text-muted">advanced AND/ANY groups active — filters still edit here</p>}
        </div>

        {/* body */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Universe — a filter, so it lives with the filters */}
          <div className="flex items-center gap-3 border-b border-border px-6 py-3">
            <span className="font-data text-[11px] font-bold uppercase tracking-[0.14em] text-primary">Universe</span>
            <div className="w-[220px]">
              <Select
                label="Universe"
                value={universeCode}
                onChange={onUniverseChange}
                options={[
                  { value: "", label: "All equities" },
                  ...universeOptions.map((u) => ({ value: u.code, label: `${u.name}${u.members ? ` · ${u.members}` : ""}` })),
                ]}
              />
            </div>
          </div>
          {SECTIONS.map(({ cat, label, hint }, i) => {
            const widgets = DESK_WIDGETS.filter((w) => w.cat === cat);
            const isCollapsed = collapsed.has(cat);
            const activeCount = widgets.filter((w) => byKey.has(widgetKey(w))).length;
            return (
              <section key={cat} className={i === 0 ? "" : "border-t-8 border-page"}>
                <button
                  type="button"
                  onClick={() =>
                    setCollapsed((s) => {
                      const n = new Set(s);
                      n.has(cat) ? n.delete(cat) : n.add(cat);
                      return n;
                    })
                  }
                  className="flex w-full items-center gap-2.5 border-b border-border bg-page/60 px-6 py-2.5 text-left"
                >
                  <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-muted transition-transform ${isCollapsed ? "" : "rotate-90"}`} aria-hidden><path d="M4 2 8 6 4 10" /></svg>
                  <span className="font-data text-[11px] font-bold uppercase tracking-[0.14em] text-primary">{label}</span>
                  {activeCount > 0 && (
                    <span className="rounded-full bg-primary px-1.5 py-0.5 font-data text-[11px] font-semibold text-page">{activeCount}</span>
                  )}
                  <span className="ml-auto hidden truncate text-[11px] text-muted lg:block">{hint}</span>
                </button>
                {!isCollapsed && (
                  <div className="grid grid-cols-1 gap-x-10 px-4 py-2 lg:grid-cols-2">
                    {widgets.map((w) => (
                      <FilterRow
                        key={widgetKey(w)}
                        widget={w}
                        clause={byKey.get(widgetKey(w))?.c}
                        onUpsert={(v) => upsert(w, v)}
                        onRemove={() => remove(w)}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* footer */}
        <div className="flex shrink-0 items-center gap-3 border-t border-border px-6 py-2.5">
          {chrome}
          <span className="font-data text-[11px] text-secondary">
            {active.length} filter{active.length === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md border border-border-strong px-5 py-1.5 text-[12px] font-semibold text-primary transition-colors hover:bg-hover"
          >
            Done
          </button>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
