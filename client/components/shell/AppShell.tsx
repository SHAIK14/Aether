"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SyncStamp } from "@/components/shell/SyncStamp";
import { useTheme } from "@/lib/theme";

type NavItem = { href: string; label: string; blurb: string };

const MONITOR: NavItem[] = [
  { href: "/industries", label: "Industry Pulse", blurb: "Session / week heat · Hot %" },
  { href: "/groups", label: "Groups", blurb: "6-month industry rank · 1 = best" },
  { href: "/analytics", label: "Sector", blurb: "Near 52W · stock RS · Above MA" },
  { href: "/sectors", label: "Sector Indices", blurb: "Breadth · conviction score · turnover · RSI · PE" },
  { href: "/breadth", label: "Breadth", blurb: "A/D line · NH/NL · McClellan" },
  { href: "/rotation", label: "Rotation", blurb: "RS-Ratio / RS-Momentum quadrants" },
];

const FLOWS: NavItem[] = [
  { href: "/deals", label: "Deals", blurb: "NSE bulk / block · HFT list" },
  { href: "/flows", label: "FII / DII", blurb: "NSE cash tape · ₹ Cr" },
];

const SCREENER: NavItem[] = [
  { href: "/scan", label: "Scan", blurb: "AND tape · our clauses" },
];

function pathOn(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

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
  items: NavItem[];
  menuRef: React.RefObject<HTMLDivElement | null>;
  onOpen: () => void;
}) {
  const pathname = usePathname();

  return (
    <div className="relative shrink-0" ref={menuRef}>
      <button
        type="button"
        onClick={() => {
          onOpen();
          setOpen(!open);
        }}
        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold md:px-3 md:text-[15px] ${
          active || open ? "is-nav-active" : ""
        }`}
        style={
          active || open ? undefined : { color: "var(--text-secondary)" }
        }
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
            const on = pathOn(pathname, t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={`block border-b border-border px-3.5 py-3 last:border-b-0 hover:bg-hover ${
                  on ? "is-nav-active" : ""
                }`}
              >
                <div className="text-sm font-semibold">{t.label}</div>
                <div className={`mt-0.5 text-xs ${on ? "opacity-75" : "text-secondary"}`}>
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

function NavLink({ href, label, on }: { href: string; label: string; on: boolean }) {
  return (
    <Link
      href={href}
      className={`shrink-0 rounded-lg px-2.5 py-2 text-sm font-semibold md:px-3 md:text-[15px] ${
        on ? "is-nav-active" : ""
      }`}
      style={on ? undefined : { color: "var(--text-secondary)" }}
    >
      {label}
    </Link>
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
  const [flowsOpen, setFlowsOpen] = useState(false);
  const [screenerOpen, setScreenerOpen] = useState(false);
  const monitorRef = useRef<HTMLDivElement>(null);
  const flowsRef = useRef<HTMLDivElement>(null);
  const screenerRef = useRef<HTMLDivElement>(null);

  const monitorActive = MONITOR.some((t) => pathOn(pathname, t.href));
  const flowsActive = FLOWS.some((t) => pathOn(pathname, t.href));
  const screenerActive = SCREENER.some((t) => pathOn(pathname, t.href));
  const exploreActive =
    pathOn(pathname, "/explore") ||
    pathOn(pathname, "/map") ||
    pathOn(pathname, "/browse") ||
    pathOn(pathname, "/stock");

  const closeAll = () => {
    setMonitorOpen(false);
    setFlowsOpen(false);
    setScreenerOpen(false);
  };

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (monitorRef.current && !monitorRef.current.contains(t)) setMonitorOpen(false);
      if (flowsRef.current && !flowsRef.current.contains(t)) setFlowsOpen(false);
      if (screenerRef.current && !screenerRef.current.contains(t)) setScreenerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAll();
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
      <header className="sticky top-0 z-50 overflow-visible border-b border-border bg-surface">
        <div className="flex h-14 w-full items-center gap-3 overflow-visible px-4 md:h-16 md:gap-4 md:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-charcoal text-sm font-bold text-accent">
              Æ
            </span>
            <span className="text-lg font-semibold tracking-tight md:text-xl">Aether</span>
          </Link>

          <nav className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 overflow-visible md:gap-1">
            <NavLink href="/" label="Dashboard" on={pathOn(pathname, "/")} />

            <NavMenu
              label="Market Monitor"
              open={monitorOpen}
              setOpen={setMonitorOpen}
              active={monitorActive}
              items={MONITOR}
              menuRef={monitorRef}
              onOpen={() => {
                setFlowsOpen(false);
                setScreenerOpen(false);
              }}
            />

            <NavLink href="/indices" label="Indices" on={pathOn(pathname, "/indices")} />
            <NavLink href="/movers" label="Movers" on={pathOn(pathname, "/movers")} />

            <NavMenu
              label="Flows"
              open={flowsOpen}
              setOpen={setFlowsOpen}
              active={flowsActive}
              items={FLOWS}
              menuRef={flowsRef}
              onOpen={() => {
                setMonitorOpen(false);
                setScreenerOpen(false);
              }}
            />

            <NavLink href="/earnings" label="Earnings" on={pathOn(pathname, "/earnings")} />

            <NavMenu
              label="Screener"
              open={screenerOpen}
              setOpen={setScreenerOpen}
              active={screenerActive}
              items={SCREENER}
              menuRef={screenerRef}
              onOpen={() => {
                setMonitorOpen(false);
                setFlowsOpen(false);
              }}
            />

            <NavLink href="/explore" label="Explore" on={exploreActive} />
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

      <main className={`w-full ${dense ? "p-2 md:p-3" : "px-4 py-4 md:px-6 md:py-5"}`}>
        {children}
      </main>
    </div>
  );
}
