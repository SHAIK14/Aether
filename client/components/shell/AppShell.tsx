"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LayoutGroup, motion, useReducedMotion } from "framer-motion";
import { Show, SignInButton, UserButton, useAuth } from "@clerk/nextjs";
import { DateDropdown } from "@/components/shell/DateDropdown";
import { SyncStamp } from "@/components/shell/SyncStamp";
import { api } from "@/lib/api";
import { useTheme } from "@/lib/theme";

type NavItem = { href: string; label: string; blurb: string };

const MONITOR: NavItem[] = [
  { href: "/industries", label: "Industry Pulse", blurb: "Session / week heat · Hot %" },
  { href: "/groups", label: "Rotation Groups", blurb: "1D–YTD industry rank · vol/RVOL · 1 = best" },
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

/** Shared-layout active pill (beUI motion pattern) — slides between nav items on route change. */
function NavPill() {
  const reduceMotion = useReducedMotion();
  return (
    <motion.span
      layoutId="nav-active-pill"
      className="absolute inset-0 rounded-lg"
      style={{ background: "var(--text-primary)" }}
      transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
    />
  );
}

function NavMenu({
  label,
  active,
  items,
}: {
  label: string;
  active: boolean;
  items: NavItem[];
}) {
  const pathname = usePathname();

  return (
    <div className="nav-dropdown shrink-0">
      <button
        type="button"
        className="nav-trigger relative flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold md:px-3 md:text-[15px]"
        style={active ? undefined : { color: "var(--text-secondary)" }}
        aria-haspopup="menu"
      >
        {active && <NavPill />}
        <span className="relative" style={active ? { color: "var(--bg-page)" } : undefined}>
          {label}
        </span>
        <span className="nav-caret relative text-[10px] opacity-70" aria-hidden>
          ▾
        </span>
      </button>
      <div role="menu" className="nav-panel absolute left-0 top-full z-[100] w-56 pt-1.5">
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-lg">
          {items.map((t) => {
            const on = pathOn(pathname, t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                role="menuitem"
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
      </div>
    </div>
  );
}

function NavLink({ href, label, on }: { href: string; label: string; on: boolean }) {
  return (
    <Link
      href={href}
      className="relative shrink-0 rounded-lg px-2.5 py-2 text-sm font-semibold hover:bg-hover md:px-3 md:text-[15px]"
      style={on ? undefined : { color: "var(--text-secondary)" }}
    >
      {on && <NavPill />}
      <span className="relative" style={on ? { color: "var(--bg-page)" } : undefined}>
        {label}
      </span>
    </Link>
  );
}

function MobileNavSection({ heading, items, pathname }: { heading?: string; items: NavItem[]; pathname: string }) {
  return (
    <div className="py-1.5">
      {heading && <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">{heading}</p>}
      {items.map((t) => {
        const on = pathOn(pathname, t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`block rounded-lg px-3 py-2.5 ${on ? "is-nav-active" : ""}`}
            style={on ? undefined : { color: "var(--text-secondary)" }}
          >
            <div className="text-[15px] font-semibold">{t.label}</div>
            {t.blurb && <div className={`mt-0.5 text-xs ${on ? "opacity-75" : "text-secondary"}`}>{t.blurb}</div>}
          </Link>
        );
      })}
    </div>
  );
}

export function AppShell({
  children,
  tradingDate,
  dates,
  onDateChange,
  dense,
  fill,
}: {
  children: React.ReactNode;
  tradingDate?: string;
  dates?: string[];
  onDateChange?: (d: string) => void;
  dense?: boolean;
  fill?: boolean;
}) {
  const pathname = usePathname();
  const { mode, setMode } = useTheme();
  const { isSignedIn, getToken } = useAuth();
  const [isAdmin, setIsAdmin] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isSignedIn) {
      setIsAdmin(false);
      return;
    }
    let on = true;
    void getToken()
      .then((token) => api.me(token))
      .then((me) => on && setIsAdmin(me.is_admin))
      .catch(() => on && setIsAdmin(false));
    return () => {
      on = false;
    };
  }, [isSignedIn, getToken]);
  const monitorActive = MONITOR.some((t) => pathOn(pathname, t.href));
  const flowsActive = FLOWS.some((t) => pathOn(pathname, t.href));
  const screenerActive = SCREENER.some((t) => pathOn(pathname, t.href));
  const exploreActive =
    pathOn(pathname, "/explore") ||
    pathOn(pathname, "/map") ||
    pathOn(pathname, "/browse") ||
    pathOn(pathname, "/stock");

  return (
    <div className="min-h-screen bg-page text-primary">
      <header className="sticky top-0 z-50 overflow-visible border-b border-border bg-surface">
        <div className="flex h-14 w-full items-center gap-3 overflow-visible px-4 md:h-16 md:gap-4 md:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-charcoal text-sm font-bold text-[#f5f5f2]">
              Æ
            </span>
            <span className="text-lg font-semibold tracking-tight md:text-xl">Aether</span>
          </Link>

          <nav
            className="hidden min-w-0 flex-1 flex-wrap items-center gap-0.5 overflow-visible md:flex md:gap-1"
            onKeyDown={(e) => {
              if (e.key === "Escape") (document.activeElement as HTMLElement | null)?.blur();
            }}
          >
            <LayoutGroup id="nav-pill">
              <NavLink href="/" label="Dashboard" on={pathOn(pathname, "/")} />

              <NavMenu label="Market Monitor" active={monitorActive} items={MONITOR} />

              <NavLink href="/indices" label="Indices" on={pathOn(pathname, "/indices")} />
              <NavLink href="/movers" label="Movers" on={pathOn(pathname, "/movers")} />

              <NavMenu label="Flows" active={flowsActive} items={FLOWS} />

              <NavLink href="/earnings" label="Earnings" on={pathOn(pathname, "/earnings")} />

              <NavMenu label="Screener" active={screenerActive} items={SCREENER} />

              <NavLink href="/explore" label="Explore" on={exploreActive} />
              {isAdmin && (
                <NavLink href="/admin/schedulers" label="Admin" on={pathOn(pathname, "/admin/schedulers")} />
              )}
            </LayoutGroup>
          </nav>

          <button
            type="button"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border md:hidden"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
              {mobileOpen ? <path d="M3 3l10 10M13 3 3 13" /> : <path d="M2 4.5h12M2 8h12M2 11.5h12" />}
            </svg>
          </button>

          <div className="hidden shrink-0 items-center gap-2 border-l border-border pl-3 md:flex md:pl-4">
            <SyncStamp />
            {dates && dates.length > 0 && onDateChange && (
              <DateDropdown value={tradingDate ?? dates[0]} dates={dates} onChange={onDateChange} />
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
            <Show when="signed-out">
              <SignInButton mode="redirect" forceRedirectUrl="/">
                <button type="button" className="rounded-lg border border-border px-2.5 py-2 text-xs font-semibold text-secondary">
                  Sign in
                </button>
              </SignInButton>
            </Show>
            <Show when="signed-in">
              <UserButton />
            </Show>
          </div>
        </div>

        {mobileOpen && (
          <div className="border-t border-border bg-surface md:hidden">
            <nav
              className="max-h-[calc(100vh-var(--header-h))] overflow-y-auto px-3 py-2"
              onKeyDown={(e) => {
                if (e.key === "Escape") setMobileOpen(false);
              }}
            >
              <MobileNavSection items={[{ href: "/", label: "Dashboard", blurb: "" }]} pathname={pathname} />
              <MobileNavSection heading="Market Monitor" items={MONITOR} pathname={pathname} />
              <MobileNavSection
                items={[
                  { href: "/indices", label: "Indices", blurb: "" },
                  { href: "/movers", label: "Movers", blurb: "" },
                ]}
                pathname={pathname}
              />
              <MobileNavSection heading="Flows" items={FLOWS} pathname={pathname} />
              <MobileNavSection items={[{ href: "/earnings", label: "Earnings", blurb: "" }]} pathname={pathname} />
              <MobileNavSection heading="Screener" items={SCREENER} pathname={pathname} />
              <MobileNavSection
                items={[
                  { href: "/explore", label: "Explore", blurb: "" },
                  ...(isAdmin ? [{ href: "/admin/schedulers", label: "Admin", blurb: "" }] : []),
                ]}
                pathname={pathname}
              />

              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                {dates && dates.length > 0 && onDateChange && (
                  <DateDropdown value={tradingDate ?? dates[0]} dates={dates} onChange={onDateChange} />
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
                <Show when="signed-out">
                  <SignInButton mode="redirect" forceRedirectUrl="/">
                    <button type="button" className="rounded-lg border border-border px-2.5 py-2 text-xs font-semibold text-secondary">
                      Sign in
                    </button>
                  </SignInButton>
                </Show>
                <Show when="signed-in">
                  <UserButton />
                </Show>
              </div>
            </nav>
          </div>
        )}
      </header>

      <main
        className={`w-full ${dense ? "p-2 md:p-3" : "px-4 py-4 md:px-6 md:py-5"} ${
          fill ? "flex min-h-[calc(100vh-var(--header-h))] flex-col" : ""
        }`}
      >
        {children}
      </main>
    </div>
  );
}
