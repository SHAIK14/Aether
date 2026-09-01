"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Show, SignInButton, UserButton, useAuth } from "@clerk/nextjs";
import { DateDropdown } from "@/components/shell/DateDropdown";
import { SyncStamp } from "@/components/shell/SyncStamp";
import { api } from "@/lib/api";
import { useTheme } from "@/lib/theme";

type NavItem = { href: string; label: string; blurb: string; icon?: React.ReactNode };

/** 15px stroke glyph — inherits currentColor so it works on hover / ink slab. */
function Gl({ children }: { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

const MONITOR: NavItem[] = [
  { href: "/industries", label: "Industry Pulse", blurb: "Session / week heat · Hot %", icon: <Gl><path d="M1.5 9h3l1.5-4 2.5 7 2-5 1.5 2h2.5" /></Gl> },
  { href: "/groups", label: "Rotation Groups", blurb: "1D–YTD industry rank · vol/RVOL · 1 = best", icon: <Gl><path d="M2.5 13V8M6.5 13V4M10.5 13V9M14 13V6" /></Gl> },
  { href: "/analytics", label: "Sector", blurb: "Near 52W · stock RS · Above MA", icon: <Gl><path d="M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z" /></Gl> },
  { href: "/sectors", label: "Sector Indices", blurb: "Breadth · conviction score · turnover · RSI · PE", icon: <Gl><path d="M8 2 2 5l6 3 6-3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3" /></Gl> },
  { href: "/breadth", label: "Breadth", blurb: "A/D line · NH/NL · McClellan", icon: <Gl><path d="M2 8h12M8 2v12" /><circle cx="8" cy="8" r="2.4" /></Gl> },
  { href: "/rotation", label: "Rotation", blurb: "RS-Ratio / RS-Momentum quadrants", icon: <Gl><path d="M13.5 6A6 6 0 1 0 14 9" /><path d="M14 3v3h-3" /></Gl> },
];

const FLOWS: NavItem[] = [
  { href: "/deals", label: "Deals", blurb: "NSE bulk / block · HFT list", icon: <Gl><path d="M3 6h8l-2-2M13 10H5l2 2" /></Gl> },
  { href: "/flows", label: "FII / DII", blurb: "NSE cash tape · ₹ Cr", icon: <Gl><path d="M2 11l4-4 3 2 5-6" /><path d="M14 3v3h-3" /></Gl> },
];

const SCREENER: NavItem[] = [
  { href: "/scan", label: "Scan", blurb: "Filter the universe · our clauses", icon: <Gl><path d="M2 3h12l-4.5 5.5V13L6.5 11V8.5L2 3z" /></Gl> },
];

function pathOn(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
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
        className={`nav-trigger flex items-center gap-1 rounded-md px-2 py-1.5 text-sm transition-colors hover:text-primary md:px-2.5 ${
          active ? "font-semibold text-primary" : "font-medium text-secondary"
        }`}
        aria-haspopup="menu"
      >
        <span>{label}</span>
        <svg className="nav-caret" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </button>
      <div role="menu" className="nav-panel absolute left-0 top-full z-[100] w-72 pt-1.5">
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-lg">
          {items.map((t) => {
            const on = pathOn(pathname, t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                role="menuitem"
                className={`flex gap-2.5 border-b border-border px-3 py-2.5 last:border-b-0 hover:bg-hover ${
                  on ? "is-nav-active" : ""
                }`}
              >
                <span className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border text-secondary">
                  {t.icon}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{t.label}</span>
                  <span className={`mt-0.5 block text-xs ${on ? "opacity-75" : "text-secondary"}`}>
                    {t.blurb}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Single ghost icon button — click toggles light/dark (shadcn pattern). */
function ThemeToggle({ mode, setMode }: { mode: string; setMode: (m: "light" | "dark") => void }) {
  const next = mode === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setMode(next)}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className="flex h-8 w-8 items-center justify-center rounded-md text-secondary transition-colors hover:bg-hover hover:text-primary"
    >
      {mode === "dark" ? (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z" />
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="8" cy="8" r="3.25" />
          <path d="M8 1v1.5M8 13.5V15M15 8h-1.5M2.5 8H1M12.9 3.1l-1 1M4.1 11.9l-1 1M12.9 12.9l-1-1M4.1 4.1l-1-1" />
        </svg>
      )}
    </button>
  );
}

function NavLink({ href, label, on }: { href: string; label: string; on: boolean }) {
  return (
    <Link
      href={href}
      className={`shrink-0 rounded-md px-2 py-1.5 text-sm transition-colors hover:text-primary md:px-2.5 ${
        on ? "font-semibold text-primary" : "font-medium text-secondary"
      }`}
    >
      {label}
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
            className={`flex items-start gap-2.5 rounded-lg px-3 py-2.5 ${on ? "is-nav-active" : ""}`}
            style={on ? undefined : { color: "var(--text-secondary)" }}
          >
            {t.icon && (
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border">
                {t.icon}
              </span>
            )}
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold">{t.label}</span>
              {t.blurb && <span className={`mt-0.5 block text-xs ${on ? "opacity-75" : "text-secondary"}`}>{t.blurb}</span>}
            </span>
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
  bleed,
}: {
  children: React.ReactNode;
  tradingDate?: string;
  dates?: string[];
  onDateChange?: (d: string) => void;
  dense?: boolean;
  fill?: boolean;
  /** edge-to-edge: no page-wash padding around the content */
  bleed?: boolean;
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
    <div id="app-shell" className="min-h-screen bg-page text-primary">
      <header className="sticky top-0 z-50 overflow-visible border-b border-border bg-surface">
        <div className="flex h-14 w-full items-center gap-3 overflow-visible px-4 md:h-16 md:gap-4 md:px-6">
          <Link href="/" className="flex shrink-0 items-baseline gap-1.5">
            <span className="text-lg font-bold tracking-tight">Æ</span>
            <span className="text-[17px] font-semibold tracking-tight">Aether</span>
          </Link>

          <nav
            className="hidden min-w-0 flex-1 flex-wrap items-center gap-0.5 overflow-visible md:flex md:gap-1"
            onKeyDown={(e) => {
              if (e.key === "Escape") (document.activeElement as HTMLElement | null)?.blur();
            }}
          >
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
            <ThemeToggle mode={mode} setMode={setMode} />
            <Show when="signed-out">
              <SignInButton mode="redirect" forceRedirectUrl="/">
                <button type="button" className="rounded-md px-2.5 py-1.5 text-sm font-medium text-secondary transition-colors hover:text-primary">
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
                <ThemeToggle mode={mode} setMode={setMode} />
                <Show when="signed-out">
                  <SignInButton mode="redirect" forceRedirectUrl="/">
                    <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-secondary hover:text-primary">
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
        className={`w-full ${bleed ? "p-0" : dense ? "p-2 md:p-3" : "px-4 py-4 md:px-6 md:py-5"} ${
          fill ? "flex min-h-[calc(100vh-var(--header-h))] flex-col" : ""
        }`}
      >
        {children}
      </main>
    </div>
  );
}
