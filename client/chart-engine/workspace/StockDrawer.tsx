"use client";

/** The right drawer: everything about the stock on the active chart, in tabs.
 * The host supplies most tabs (story, triggers, news…); the engine adds Numbers and Notes.
 * The chosen tab is remembered. ←/→ move between tabs. */

import { useEffect, useState, type ReactNode } from "react";
import s from "./workspace.module.css";

export interface DrawerTab {
  id: string;
  label: string;
  render(): ReactNode;
}

const KEY = "ce-stock-tab";

export function StockDrawer({ tabs }: { tabs: DrawerTab[] }) {
  const [tab, setTab] = useState<string>(tabs[0]?.id ?? "");
  useEffect(() => {
    const saved = localStorage.getItem(KEY);
    if (saved && tabs.some((t) => t.id === saved)) setTab(saved);
    // tabs only change when the host changes them; first saved choice wins
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pick = (id: string) => {
    setTab(id);
    localStorage.setItem(KEY, id);
  };
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];
  return (
    <div className={s.drawer2}>
      <div role="tablist" aria-label="About this stock" className={s.drawerTabs}>
        {tabs.map((t, i) => {
          const on = t.id === current?.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              className={`${s.drawerTab} ${on ? s.drawerTabOn : ""}`}
              onClick={() => pick(t.id)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                const next = tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
                pick(next.id);
                (e.currentTarget.parentElement?.children[tabs.indexOf(next)] as HTMLElement | undefined)?.focus();
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" className={s.drawerBody}>
        {current?.render()}
      </div>
    </div>
  );
}
