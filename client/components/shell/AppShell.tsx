"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { DateDropdown } from "@/components/shell/DateDropdown";
import { SyncStamp } from "@/components/shell/SyncStamp";
import { useTheme } from "@/lib/theme";
import { useAdminSession } from "@/lib/useAdminSession";

import { useShariah } from "@/lib/shariah";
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
  { href: "/studies", label: "Track record", blurb: "What happened after each signal fired", icon: <Gl><path d="M2 13h12M4 13V8M8 13V3M12 13V6" /></Gl> },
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
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={rootRef}
      className="nav-dropdown shrink-0"
      data-open={open}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
          (rootRef.current?.querySelector(".nav-trigger") as HTMLButtonElement | null)?.focus();
        }
      }}
    >
      <button
        type="button"
        className={`nav-trigger flex min-h-9 items-center gap-1 rounded-[9px] px-2 text-[13px] transition-colors hover:bg-hover hover:text-primary md:px-2.5 ${
          active ? "is-nav-active font-semibold" : "font-semibold text-secondary"
        }`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{label}</span>
        <svg className="nav-caret" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </button>
      <div role="menu" className={`nav-panel absolute left-0 top-full z-[100] w-72 pt-2 ${open ? "is-open" : ""}`}>
        <div className="overflow-hidden rounded-[14px] border border-border bg-raised p-1.5 shadow-[var(--shadow-popover)]">
          {items.map((t) => {
            const on = pathOn(pathname, t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={`flex gap-2.5 rounded-[9px] px-2.5 py-2.5 hover:bg-hover ${
                  on ? "is-nav-active" : ""
                }`}
              >
                <span className={`mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${on ? "bg-accent text-accent-ink" : "bg-raised text-secondary"}`}>
                  {t.icon}
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold">{t.label}</span>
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

/** Header reminder that lists are being filtered; links to the switch. */
function ShariahPill() {
  const { settings } = useShariah();
  if (!settings.enabled) return null;
  return (
    <Link href="/settings" className="ui-badge" data-tone="up" title="Shariah filter is on — open settings">
      Shariah
    </Link>
  );
}

function ThemeToggle({ mode, setMode }: { mode: string; setMode: (m: "light" | "dark") => void }) {
  const next = mode === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setMode(next)}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className="ui-icon-button !min-h-8 !h-8 !w-8 !rounded-lg"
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
      className={`flex min-h-9 shrink-0 items-center rounded-[9px] px-2 text-[13px] font-semibold transition-colors hover:bg-hover hover:text-primary md:px-2.5 ${
        on ? "is-nav-active" : "text-secondary"
      }`}
    >
      {label}
    </Link>
  );
}

function MobileNavSection({ heading, items, pathname }: { heading?: string; items: NavItem[]; pathname: string }) {
  return (
    <div className="py-1.5">
      {heading && <p className="px-1 pb-1 text-xs font-semibold tracking-wide text-muted">{heading}</p>}
      {items.map((t) => {
        const on = pathOn(pathname, t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`flex items-start gap-2.5 rounded-[10px] px-3 py-2.5 ${on ? "is-nav-active" : ""}`}
            style={on ? undefined : { color: "var(--text-secondary)" }}
          >
            {t.icon && (
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border">
                {t.icon}
              </span>
            )}
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{t.label}</span>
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
  const { isAdmin } = useAdminSession();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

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
      <header className="sticky top-0 z-50 overflow-visible border-b border-border bg-page/95 backdrop-blur">
        <div className="flex h-14 w-full items-center gap-3 overflow-visible px-3 md:h-16 md:gap-3 md:px-5">
          <Link href="/" className="group flex shrink-0 items-center gap-2 rounded-lg">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-accent text-base font-bold tracking-tight text-accent-ink transition-colors group-hover:bg-accent-hover">Æ</span>
            <span className="hidden text-[16px] font-bold tracking-[-0.02em] text-primary lg:inline">Aether</span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden min-w-0 flex-1 items-center gap-0.5 overflow-visible lg:flex"
            onKeyDown={(e) => {
              if (e.key === "Escape") (document.activeElement as HTMLElement | null)?.blur();
            }}
          >
            <NavLink href="/" label="Dashboard" on={pathOn(pathname, "/")} />

            <NavMenu label="Market Monitor" active={monitorActive} items={MONITOR} />

            <NavLink href="/indices" label="Indices" on={pathOn(pathname, "/indices")} />
            <NavLink href="/movers" label="Movers" on={pathOn(pathname, "/movers")} />
            <NavLink href="/chart" label="Chart" on={pathOn(pathname, "/chart")} />

            <NavMenu label="Flows" active={flowsActive} items={FLOWS} />

            <NavLink href="/earnings" label="Earnings" on={pathOn(pathname, "/earnings")} />

            <NavLink href="/news" label="News" on={pathOn(pathname, "/news")} />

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
            className="ui-icon-button ml-auto lg:hidden"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
              {mobileOpen ? <path d="M3 3l10 10M13 3 3 13" /> : <path d="M2 4.5h12M2 8h12M2 11.5h12" />}
            </svg>
          </button>

          <div className="hidden shrink-0 items-center gap-2 border-l border-border pl-3 lg:flex">
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(
                  new KeyboardEvent("keydown", { key: "k", metaKey: true }),
                )
              }
              className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-2.5 text-xs text-muted hover:bg-hover hover:text-primary"
              title="Search stocks, pages, scans and terms"
            >
              Search <kbd className="font-data text-[11px]">⌘K</kbd>
            </button>
            <SyncStamp />
            {dates && dates.length > 0 && onDateChange && (
              <DateDropdown value={tradingDate ?? dates[0]} dates={dates} onChange={onDateChange} />
            )}
            <ShariahPill />
            <ThemeToggle mode={mode} setMode={setMode} />
            <Link
              href="/settings"
              aria-label="Settings"
              title="Settings"
              className="ui-icon-button !min-h-8 !h-8 !w-8 !rounded-lg"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7" />
                <circle cx="10.5" cy="4.5" r="1.5" />
                <circle cx="5.5" cy="11.5" r="1.5" />
              </svg>
            </Link>
            <Show when="signed-out">
              <SignInButton mode="redirect" forceRedirectUrl="/">
                <button type="button" className="ui-button" data-variant="ghost">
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
          <div className="border-t border-border bg-surface shadow-[var(--shadow-popover)] lg:hidden">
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
                  { href: "/chart", label: "Chart", blurb: "" },
                ]}
                pathname={pathname}
              />
              <MobileNavSection heading="Flows" items={FLOWS} pathname={pathname} />
              <MobileNavSection items={[{ href: "/earnings", label: "Earnings", blurb: "" }, { href: "/news", label: "News", blurb: "" }]} pathname={pathname} />
              <MobileNavSection heading="Screener" items={SCREENER} pathname={pathname} />
              <MobileNavSection
                items={[
                  { href: "/explore", label: "Explore", blurb: "" },
                  { href: "/settings", label: "Settings", blurb: "" },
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
                    <button type="button" className="ui-button" data-variant="secondary">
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
