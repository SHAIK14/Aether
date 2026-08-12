"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/explore", label: "Drill", match: (p: string) => p === "/explore" },
  { href: "/explore/atlas", label: "Atlas", match: (p: string) => p.startsWith("/explore/atlas") },
  { href: "/explore/ledger", label: "Ledger", match: (p: string) => p.startsWith("/explore/ledger") },
  { href: "/explore/stock", label: "Stock", match: (p: string) => p.startsWith("/explore/stock") },
] as const;

/** Shared chrome for Drill / Atlas / Ledger / Stock — one Explore surface. */
export function ExploreTabs() {
  const pathname = usePathname();
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-border pb-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-primary md:text-2xl">Explore</h1>
        <p className="text-[12px] text-muted">Universe · taxonomy · one-name jump</p>
      </div>
      <div className="ml-auto flex overflow-hidden rounded-lg border border-border bg-surface">
        {TABS.map((t) => {
          const on = t.match(pathname);
          return (
            <Link
              key={t.href}
              href={t.href}
              className={`px-3 py-1.5 text-[12px] font-semibold md:px-3.5 md:text-[13px] ${
                on ? "is-nav-active" : ""
              }`}
              style={on ? undefined : { color: "var(--text-secondary)" }}
            >
              {t.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
