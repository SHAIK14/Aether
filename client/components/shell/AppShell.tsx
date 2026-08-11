"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SyncStamp } from "@/components/shell/SyncStamp";
import { useTheme } from "@/lib/theme";

const MONITOR = [
  {
    href: "/industries",
    label: "Industry Pulse",
    blurb: "Session / week heat · Hot %",
  },
  {
    href: "/groups",
    label: "Groups",
    blurb: "6-month industry rank · 1 = best",
  },
  {
    href: "/analytics",
    label: "Sector",
    blurb: "Near 52W · stock RS · Above MA",
  },
  {
    href: "/earnings",
    label: "Earnings",
    blurb: "Filings calendar · PPT · concall",
  },
  {
    href: "/deals",
    label: "Deals",
    blurb: "NSE bulk / block · HFT list",
  },
  {
    href: "/flows",
    label: "FII / DII",
    blurb: "NSE cash tape · ₹ Cr",
  },
  {
    href: "/indices",
    label: "Indices",
    blurb: "Which Nifty is trending · membership",
  },
  {
    href: "/breadth",
    label: "Breadth",
    blurb: "A/D line · NH/NL · McClellan",
  },
];

const TOOLS = [
  { href: "/scan", label: "Scan", blurb: "AND tape · our clauses" },
  { href: "/stock", label: "Stock", blurb: "One name · statements · RS" },
  { href: "/explore", label: "Drill", blurb: "Sector → industry → stock" },
  { href: "/map", label: "Atlas", blurb: "NSE taxonomy tree" },
  { href: "/browse", label: "Ledger", blurb: "Full industry list" },
  { href: "/design-lab", label: "Studio", blurb: "UI experiments" },
];

function NavMenu({
  label,
  open,
  setOpen,
  active,
  items,
  menuRef,
  onOpen,
}: {
  label: string;
  open: boolean;
  setOpen: (v: boolean) => void;
  active: boolean;
  items: { href: string; label: string; blurb: string }[];
  menuRef: React.RefObject<HTMLDivElement | null>;
  onOpen: () => void;
}) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="relative shrink-0" ref={menuRef}>
      <button
        type="button"
        onClick={() => {
          onOpen();
          setOpen(!open);
        }}
        className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold md:px-3 md:text-[15px]"
        style={{
          background: active || open ? "var(--accent)" : "transparent",
          color: active || open ? "var(--accent-ink)" : "var(--text-secondary)",
        }}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        {label}
        <span className="text-[10px] opacity-70" aria-hidden>
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 top-full z-[100] mt-1.5 w-56 overflow-hidden rounded-xl border border-border bg-surface shadow-lg"
        >
          {items.map((t) => {
            const on = isActive(t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="block border-b border-border px-3.5 py-3 last:border-b-0 hover:bg-hover"
                style={{
                  background: on ? "var(--accent)" : undefined,
                  color: on ? "var(--accent-ink)" : undefined,
                }}
              >
                <div className="text-sm font-semibold">{t.label}</div>
                <div
                  className="mt-0.5 text-xs"
                  style={{
                    color: on ? "var(--accent-ink)" : "var(--text-secondary)",
                    opacity: on ? 0.75 : 1,
                  }}
                >
                  {t.blurb}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AppShell({
  children,
  tradingDate,
  dates,
  onDateChange,
  dense,
}: {
  children: React.ReactNode;
  tradingDate?: string;
  dates?: string[];
  onDateChange?: (d: string) => void;
  dense?: boolean;
}) {
  const pathname = usePathname();
  const { mode, setMode } = useTheme();
  const [monitorOpen, setMonitorOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const monitorRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const monitorActive = MONITOR.some((t) => isActive(t.href));
  const toolsActive = TOOLS.some((t) => isActive(t.href));
  const dashOn = isActive("/");
  const moversOn = isActive("/movers");

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (monitorRef.current && !monitorRef.current.contains(t)) setMonitorOpen(false);
      if (toolsRef.current && !toolsRef.current.contains(t)) setToolsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMonitorOpen(false);
        setToolsOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="min-h-screen bg-page text-primary">
      {/* overflow-visible so dropdowns are not clipped */}
      <header className="sticky top-0 z-50 overflow-visible border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 overflow-visible px-4 md:h-16 md:gap-5 md:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-ink">
              Æ
            </span>
            <span className="text-lg font-semibold tracking-tight md:text-xl">Aether</span>
          </Link>

          {/* One aligned primary row — no overflow-x-auto (it clipped menus) */}
          <nav className="flex min-w-0 flex-1 flex-wrap items-center gap-1 overflow-visible">
            <Link
              href="/"
              className="shrink-0 rounded-lg px-2.5 py-2 text-sm font-semibold md:px-3 md:text-[15px]"
              style={{
                background: dashOn ? "var(--accent)" : "transparent",
                color: dashOn ? "var(--accent-ink)" : "var(--text-secondary)",
              }}
            >
              Dashboard
            </Link>

            <NavMenu
              label="Market Monitor"
              open={monitorOpen}
              setOpen={setMonitorOpen}
              active={monitorActive}
              items={MONITOR}
              menuRef={monitorRef}
              onOpen={() => setToolsOpen(false)}
            />

            <Link
              href="/movers"
              className="shrink-0 rounded-lg px-2.5 py-2 text-sm font-semibold md:px-3 md:text-[15px]"
              style={{
                background: moversOn ? "var(--accent)" : "transparent",
                color: moversOn ? "var(--accent-ink)" : "var(--text-secondary)",
              }}
            >
              Movers
            </Link>

            <NavMenu
              label="Tools"
              open={toolsOpen}
              setOpen={setToolsOpen}
              active={toolsActive}
              items={TOOLS}
              menuRef={toolsRef}
              onOpen={() => setMonitorOpen(false)}
            />
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <SyncStamp />
            {dates && dates.length > 0 && onDateChange && (
              <select
                value={tradingDate ?? dates[0]}
                onChange={(e) => onDateChange(e.target.value)}
                className="rounded-lg border border-border bg-page px-2.5 py-2 font-data text-xs text-primary md:text-sm"
                aria-label="Trading date"
              >
                {dates.map((d) => (
                  <option key={d} value={d}>
                    {new Date(d).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </option>
                ))}
              </select>
            )}
            <div className="flex rounded-lg p-0.5" style={{ background: "var(--bg-page)" }}>
              {(["light", "dark"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className="rounded-md px-2.5 py-1.5 text-xs font-semibold capitalize"
                  style={{
                    background: mode === m ? "var(--charcoal)" : "transparent",
                    color: mode === m ? "#fff" : "var(--text-secondary)",
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className={`mx-auto max-w-[1600px] ${dense ? "p-2 md:p-3" : "px-4 py-4 md:px-6 md:py-5"}`}>
        {children}
      </main>
    </div>
  );
}
