"use client";

/** App frame: a left sidebar (grouped pages, search, settings) and a slim top bar for
 * page context (data date, sync status). The sidebar folds to icons and remembers it;
 * below 1024px it becomes a drawer behind the menu button. */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { DateDropdown } from "@/components/shell/DateDropdown";
import { SyncStamp } from "@/components/shell/SyncStamp";
import { useTheme } from "@/lib/theme";
import { useAdminSession } from "@/lib/useAdminSession";
import { useShariah } from "@/lib/shariah";

/** 16px outline glyph, 1.5 stroke to sit beside 13px medium labels (better-ui). */
function Gl({ d, children }: { d?: string; children?: React.ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      {d ? <path d={d} /> : children}
    </svg>
  );
}

type Item = { href: string; label: string; icon: React.ReactNode; match?: string[] };
type Group = { heading?: string; items: Item[] };

const NAV: Group[] = [
  {
    items: [
      { href: "/", label: "Today", icon: <Gl d="M2.5 7 8 2.5 13.5 7v6.5h-3.5V10h-4v3.5H2.5z" /> },
      { href: "/chart", label: "Chart", icon: <Gl d="M2.5 13.5h11M4.5 11V6.5M8 11V3.5M11.5 11V8" /> },
      { href: "/scan", label: "Screener", icon: <Gl d="M2 3h12l-4.5 5.5V13L6.5 11V8.5z" /> },
    ],
  },
  {
    heading: "Market",
    items: [
      { href: "/market", label: "Market", icon: <Gl d="M2 10.5 5 7l3 2.5L14 3.5M2 13.5h12" />, match: ["/market", "/breadth"] },
      { href: "/indices", label: "Indices", icon: <Gl d="M2 12l3.5-4 3 2.5L14 4" /> },
      { href: "/movers", label: "Movers", icon: <Gl d="M8 13.5V2.5M4 6.5 8 2.5l4 4" /> },
      { href: "/analytics", label: "Sectors", icon: <Gl d="M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z" /> },
      { href: "/sectors", label: "Sector indices", icon: <Gl d="M8 2 2 5l6 3 6-3zM2 8l6 3 6-3M2 11l6 3 6-3" /> },
      { href: "/industries", label: "Industry pulse", icon: <Gl d="M1.5 9h3l1.5-4 2.5 7 2-5 1.5 2h2.5" /> },
      { href: "/groups", label: "Industry ranks", icon: <Gl d="M2.5 13V8M6.5 13V4M10.5 13V9M14 13V6" /> },
      { href: "/rotation", label: "Rotation", icon: <Gl d="M13.5 6A6 6 0 1 0 14 9M14 3v3h-3" /> },
    ],
  },
  {
    heading: "Events",
    items: [
      { href: "/earnings", label: "Earnings", icon: <Gl d="M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3" /> },
      { href: "/ipos", label: "IPOs", icon: <Gl d="M8 1.5c2.5 1.5 4 4 4 7l-1.5 2h-5L4 8.5c0-3 1.5-5.5 4-7zM6.5 12.5 5 14.5M9.5 12.5l1.5 2M8 6.5v0" /> },
      { href: "/results", label: "Results season", icon: <Gl d="M2.5 13.5h11M4 13.5V9M7 13.5V6M10 13.5V8M13 13.5V3.5" /> },
      { href: "/news", label: "News", icon: <Gl d="M3 3h8v10.5H4a1 1 0 0 1-1-1zM11 6h2v6.5a1 1 0 0 1-2 0M5 6h4M5 8.5h4M5 11h2.5" /> },
      { href: "/deals", label: "Deals", icon: <Gl d="M3 6h8l-2-2M13 10H5l2 2" /> },
      { href: "/flows", label: "FII / DII", icon: <Gl d="M2 11l4-4 3 2 5-6M14 3v3h-3" /> },
    ],
  },
  {
    heading: "Research",
    items: [
      { href: "/explore", label: "Explore", icon: <Gl d="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM10.5 5.5 9 9l-3.5 1.5L7 7z" />, match: ["/explore", "/map", "/browse", "/stock"] },
      { href: "/studies", label: "Track record", icon: <Gl d="M2 13h12M4 13V8M8 13V3M12 13V6" /> },
      { href: "/glossary", label: "Glossary", icon: <Gl d="M3 2.5h7.5L13 5v8.5H3zM10.5 2.5V5H13M5.5 8h5M5.5 10.5h3.5" /> },
    ],
  },
];

function isOn(pathname: string, item: Item) {
  const paths = item.match ?? [item.href];
  return paths.some((p) => (p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(`${p}/`)));
}

function NavItem({ item, on, folded }: { item: Item; on: boolean; folded: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={on ? "page" : undefined}
      title={folded ? item.label : undefined}
      className={`flex h-8 items-center gap-3 rounded-lg px-2.5 text-[13px] font-[550] transition-colors duration-150 ${
        on ? "bg-hover text-primary" : "text-secondary hover:bg-hover hover:text-primary"
      } ${folded ? "justify-center px-0" : ""}`}
    >
      <span className={on ? "text-accent" : undefined}>{item.icon}</span>
      {!folded && <span className="truncate">{item.label}</span>}
    </Link>
  );
}

const iconBtn = "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 hover:bg-hover hover:text-primary";

function IconLink({ href, label, on, d }: { href: string; label: string; on: boolean; d: string }) {
  return (
    <Link href={href} aria-label={label} title={label} aria-current={on ? "page" : undefined} className={`${iconBtn} ${on ? "bg-hover text-primary" : "text-secondary"}`}>
      <Gl d={d} />
    </Link>
  );
}

function ThemeToggle() {
  const { mode, setMode } = useTheme();
  const next = mode === "dark" ? "light" : "dark";
  return (
    <button type="button" onClick={() => setMode(next)} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`} className={`${iconBtn} text-secondary`}>
      {mode === "dark" ? <Gl d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z" /> : <Gl d="M8 4.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5zM8 1v1.5M8 13.5V15M15 8h-1.5M2.5 8H1M12.9 3.1l-1 1M4.1 11.9l-1 1M12.9 12.9l-1-1M4.1 4.1l-1-1" />}
    </button>
  );
}

function openSearch() {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }));
}

function Sidebar({ folded, onFold, pathname }: { folded: boolean; onFold?: () => void; pathname: string }) {
  const { isAdmin } = useAdminSession();
  return (
    <nav aria-label="Primary" className="flex h-full flex-col gap-4 px-3 py-3">
      <div className={`flex h-9 items-center ${folded ? "justify-center" : "justify-between"}`}>
        <Link href="/" className="flex items-center gap-2.5 rounded-lg" aria-label="Aether home">
          <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-accent text-[15px] font-bold text-accent-ink">Æ</span>
          {!folded && <span className="text-[15px] font-[650] tracking-[-0.01em] text-primary">Aether</span>}
        </Link>
        {onFold && !folded && (
          <button type="button" onClick={onFold} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-hover hover:text-primary" aria-label="Fold the sidebar" title="Fold the sidebar">
            <Gl d="M2.5 2.5h11v11h-11zM6 2.5v11M10 6.5 8.5 8l1.5 1.5" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={openSearch}
        title="Search stocks, pages, scans and terms (⌘K)"
        className={`flex h-9 items-center gap-2.5 rounded-lg bg-hover px-2.5 text-[13px] text-muted transition-colors duration-150 hover:text-primary ${folded ? "justify-center px-0" : ""}`}
      >
        <Gl d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM14 14l-3.5-3.5" />
        {!folded && (
          <>
            <span className="flex-1 text-left">Search</span>
            <kbd className="num rounded border border-border px-1.5 text-[11px] font-medium">⌘K</kbd>
          </>
        )}
      </button>

      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 [mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent)] pb-4">
        {NAV.map((g, i) => (
          <div key={i} className="flex flex-col gap-0.5">
            {g.heading && !folded && <div className="t-eyebrow px-2.5 pb-1.5">{g.heading}</div>}
            {g.heading && folded && <div className="mx-auto mb-1 h-px w-5 bg-border" aria-hidden />}
            {g.items.map((it) => (
              <NavItem key={it.href} item={it} on={isOn(pathname, it)} folded={folded} />
            ))}
          </div>
        ))}
      </div>

      <div className={`flex items-center gap-1 pt-3 ${folded ? "flex-col" : ""}`} style={{ boxShadow: "inset 0 1px 0 var(--border)" }}>
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 px-1">
          <Show when="signed-out">
            <SignInButton mode="redirect" forceRedirectUrl="/">
              <button type="button" className="h-8 rounded-lg bg-accent px-3 text-[13px] font-semibold text-accent-ink transition-colors duration-150 hover:bg-accent-hover">
                Sign in
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <UserButton />
          </Show>
        </div>
        {isAdmin && <IconLink href="/admin/schedulers" label="Admin" on={pathname.startsWith("/admin")} d="M8 1.5 13.5 4v4c0 3-2.5 5.5-5.5 6.5C5 13.5 2.5 11 2.5 8V4z" />}
        <IconLink href="/settings" label="Settings" on={pathname.startsWith("/settings")} d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7M10.5 3a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM5.5 10a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" />
        <ThemeToggle />
        {onFold && folded && (
          <button type="button" onClick={onFold} className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-hover hover:text-primary" aria-label="Open the sidebar" title="Open the sidebar">
            <Gl d="M2.5 2.5h11v11h-11zM6 2.5v11M8.5 6.5 10 8l-1.5 1.5" />
          </button>
        )}
      </div>
    </nav>
  );
}

/** Reminder in the top bar that lists are being filtered; links to the switch. */
function ShariahPill() {
  const { settings } = useShariah();
  if (!settings.enabled) return null;
  return (
    <Link href="/settings" className="inline-flex h-7 items-center rounded-md bg-up-soft px-2 text-[12px] font-semibold text-up" title="Shariah filter is on: open settings">
      Shariah filter on
    </Link>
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
  /** edge-to-edge: no padding around the content */
  bleed?: boolean;
}) {
  const pathname = usePathname();
  const [folded, setFolded] = useState(false);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => setFolded(localStorage.getItem("aether-nav") === "folded"), []);
  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const fold = () =>
    setFolded((f) => {
      localStorage.setItem("aether-nav", f ? "open" : "folded");
      return !f;
    });

  return (
    <div id="app-shell" className="flex min-h-screen bg-page text-primary">
      <aside className={`sticky top-0 hidden h-screen shrink-0 bg-surface lg:block ${folded ? "w-16" : "w-60"}`} style={{ boxShadow: "inset -1px 0 0 var(--border)" }}>
        <Sidebar folded={folded} onFold={fold} pathname={pathname} />
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <button type="button" className="absolute inset-0 bg-[var(--overlay)]" aria-label="Close menu" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-surface shadow-[var(--shadow-popover)]">
            <Sidebar folded={false} pathname={pathname} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-50 flex h-14 items-center gap-3 bg-page/90 px-4 backdrop-blur md:px-6" style={{ boxShadow: "inset 0 -1px 0 var(--border)" }}>
          <button type="button" onClick={() => setDrawer(true)} className="flex h-9 w-9 items-center justify-center rounded-lg text-secondary hover:bg-hover hover:text-primary lg:hidden" aria-label="Open menu">
            <Gl d="M2 4.5h12M2 8h12M2 11.5h12" />
          </button>
          <Link href="/" className="text-[15px] font-[650] text-primary lg:hidden">
            Aether
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <ShariahPill />
            <SyncStamp />
            {dates && dates.length > 0 && onDateChange && <DateDropdown value={tradingDate ?? dates[0]} dates={dates} onChange={onDateChange} />}
            <button type="button" onClick={openSearch} className="flex h-9 w-9 items-center justify-center rounded-lg text-secondary hover:bg-hover hover:text-primary lg:hidden" aria-label="Search">
              <Gl d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM14 14l-3.5-3.5" />
            </button>
          </div>
        </header>

        <main className={`w-full min-w-0 ${bleed ? "p-0" : dense ? "p-3 md:p-4" : "px-4 py-5 md:px-6 md:py-6"} ${fill ? "flex min-h-[calc(100vh-var(--header-h))] flex-col" : ""}`}>{children}</main>
      </div>
    </div>
  );
}
