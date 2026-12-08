"use client";

/** Tabs at the top of the list column: Watchlists first, then host-supplied sources
 * (hotlists, scans, indices, groups…). Picking a source loads its symbols into the list
 * below as a temporary list, so ↑/↓ flip-through works on any of them. */

import { useEffect, useState } from "react";
import s from "./workspace.module.css";

export interface ListSourceItem {
  id: string;
  name: string;
  hint?: string;
  count?: number;
  symbols(): Promise<string[]>;
}
export interface ListSourceGroup {
  id: string;
  label: string;
  items(): Promise<ListSourceItem[]>;
}

export function ListSources({ groups, tab, onTab, onPick, picked }: { groups: ListSourceGroup[]; tab: string; onTab(id: string): void; onPick(name: string, symbols: string[], itemId: string): void; picked: string | null }) {
  const [items, setItems] = useState<Record<string, ListSourceItem[] | "loading" | "error">>({});
  const [busy, setBusy] = useState<string | null>(null);
  const group = groups.find((g) => g.id === tab);

  useEffect(() => {
    if (!group || items[group.id]) return;
    setItems((m) => ({ ...m, [group.id]: "loading" }));
    group
      .items()
      .then((list) => setItems((m) => ({ ...m, [group.id]: list })))
      .catch(() => setItems((m) => ({ ...m, [group.id]: "error" })));
  }, [group, items]);

  const pick = async (it: ListSourceItem) => {
    setBusy(it.id);
    try {
      onPick(it.name, await it.symbols(), it.id);
    } finally {
      setBusy(null);
    }
  };

  const list = group ? items[group.id] : undefined;
  return (
    <div className={s.srcWrap}>
      <div role="tablist" aria-label="Lists" className={s.srcTabs}>
        {[{ id: "watchlists", label: "Watchlist" }, ...groups].map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={tab === g.id} className={`${s.srcTab} ${tab === g.id ? s.srcTabOn : ""}`} onClick={() => onTab(g.id)}>
            {g.label}
          </button>
        ))}
      </div>
      {group && (
        <div className={s.srcList}>
          {list === "loading" && <div className={s.empty}>Loading…</div>}
          {list === "error" && <div className={s.empty}>Could not load these lists.</div>}
          {Array.isArray(list) && list.length === 0 && <div className={s.empty}>Nothing here yet.</div>}
          {Array.isArray(list) &&
            list.map((it) => (
              <button key={it.id} type="button" className={`${s.srcItem} ${picked === it.id ? s.srcItemOn : ""}`} onClick={() => void pick(it)} title={it.hint}>
                <span className={s.srcName}>{it.name}</span>
                <span className={s.srcCount}>{busy === it.id ? "…" : (it.count ?? "")}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
