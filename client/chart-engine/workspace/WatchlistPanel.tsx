"use client";

/** The list column, TradingView-style: click to open, Cmd/Ctrl-click and Shift-click to
 * select, right-click for actions, coloured flags, collapsible sections (entries
 * "###Name"), drag to reorder, choosable columns, ↑/↓ to step through symbols. */

import { useEffect, useMemo, useRef, useState } from "react";
import type { SymbolNote } from "../connectors";
import type { Quote } from "../types";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { FLAG_COLORS, isSection, parseTickers, sectionName, SECTION_PREFIX, type WatchColumn, type Watchlist } from "./model";
import s from "./workspace.module.css";

type SortKey = "none" | "symbol" | "last" | "chg" | "chgPct" | "volume";

const nf = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const vf = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const COLUMN_LABEL: Record<WatchColumn, string> = { last: "Last", chg: "Chg", chgPct: "Chg%", volume: "Vol" };
const COLUMN_WIDTH: Record<WatchColumn, string> = { last: "74px", chg: "60px", chgPct: "62px", volume: "56px" };

export interface WatchlistPanelProps {
  lists: Watchlist[];
  /** A list handed over from elsewhere (a scan); read-only until saved. */
  tempList: Watchlist | null;
  currentId: string | null;
  quotes: Map<string, Quote>;
  activeSymbol: string | null;
  flags: Record<string, string>;
  columns: WatchColumn[];
  onColumns(cols: WatchColumn[]): void;
  onFlag(symbols: string[], color: string | null): void;
  onSelectList(id: string): void;
  onCreateList(name: string, entries: string[]): void;
  onRenameList(id: string, name: string): void;
  onDeleteList(id: string): void;
  onAddSymbols(listId: string, symbols: string[]): Promise<{ added: string[]; unknown: string[] }>;
  onRemoveSymbols(listId: string, symbols: string[]): void;
  /** Replace a list's entries (reorder, sections). */
  onSetEntries(listId: string, entries: string[]): void;
  onOpenSymbol(symbol: string): void;
  /** Notes per symbol from the host's NotesFeed (optional). */
  notes?: Record<string, SymbolNote>;
  /** Open the "Add symbols" dialog (search or paste many). Replaces the inline paste box. */
  onRequestAdd?(): void;
}

const NOTE_TONE: Record<string, string> = { up: "var(--ce-up)", down: "var(--ce-down)", warn: "#d97706", muted: "var(--ce-muted)" };

export function WatchlistPanel(p: WatchlistPanelProps) {
  const current = p.currentId === p.tempList?.id ? p.tempList : (p.lists.find((l) => l.id === p.currentId) ?? p.lists[0] ?? p.tempList);
  const isTemp = current != null && current.id === p.tempList?.id;
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "none", dir: 1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ mode: "new" | "rename" | "saveTemp" | "newFromSel" | "section" | "renameSection"; value: string; before?: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; symbol: string } | null>(null);
  const [drag, setDrag] = useState<{ entry: string; over: string | null } | null>(null);
  const rowsRef = useRef<HTMLDivElement>(null);

  const entries = useMemo(() => current?.symbols ?? [], [current]);
  const sorted = sort.key !== "none";

  /** Rows on screen: sections (unless sorting) and the symbols not collapsed away. */
  const rows = useMemo(() => {
    if (sorted) {
      const syms = entries.filter((e) => !isSection(e));
      const val = (sym: string): number | string => {
        if (sort.key === "symbol") return sym;
        const q = p.quotes.get(sym);
        if (!q) return -Infinity;
        return sort.key === "last" ? q.last : sort.key === "chg" ? q.change : sort.key === "chgPct" ? q.changePct : (q.volume ?? 0);
      };
      return syms.sort((a, b) => {
        const va = val(a);
        const vb = val(b);
        return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
      });
    }
    const out: string[] = [];
    let hidden = false;
    for (const e of entries) {
      if (isSection(e)) {
        hidden = collapsed.has(e);
        out.push(e);
      } else if (!hidden) out.push(e);
    }
    return out;
  }, [entries, sorted, sort, p.quotes, collapsed]);

  const symbolsOnScreen = useMemo(() => rows.filter((r) => !isSection(r)), [rows]);

  useEffect(() => {
    setSelected(new Set());
    setAnchor(null);
  }, [current?.id]);

  // ↑/↓ anywhere (except while typing) steps through the list.
  const stateRef = useRef({ symbols: symbolsOnScreen, active: p.activeSymbol, open: p.onOpenSymbol });
  stateRef.current = { symbols: symbolsOnScreen, active: p.activeSymbol, open: p.onOpenSymbol };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const { symbols: list, active, open } = stateRef.current;
      if (!list.length) return;
      e.preventDefault();
      const i = active ? list.indexOf(active) : -1;
      const next = list[Math.max(0, Math.min(list.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next && next !== active) {
        open(next);
        setSelected(new Set([next]));
      }
    };
    // Capture phase: runs before the workspace's own ↑/↓, which then stands down
    // (it sees defaultPrevented), so one key press = one step, in on-screen order.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (!p.activeSymbol || !rowsRef.current) return;
    rowsRef.current.querySelector(`[data-sym="${CSS.escape(p.activeSymbol)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [p.activeSymbol]);

  function clickRow(sym: string, e: React.MouseEvent) {
    if (e.shiftKey && anchor) {
      const a = symbolsOnScreen.indexOf(anchor);
      const b = symbolsOnScreen.indexOf(sym);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelected(new Set(symbolsOnScreen.slice(lo, hi + 1)));
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(sym)) next.delete(sym);
        else next.add(sym);
        return next;
      });
      setAnchor(sym);
      return;
    }
    setSelected(new Set([sym]));
    setAnchor(sym);
    p.onOpenSymbol(sym);
  }

  /** Symbols an action applies to: the selection when the clicked row is in it, else the row. */
  const targets = (sym: string) => (selected.has(sym) ? [...selected] : [sym]);

  async function addFromBox() {
    const tickers = parseTickers(adding);
    if (!tickers.length || !current) return;
    if (isTemp) return setNote("Save this list first to add symbols to it.");
    const { added, unknown } = await p.onAddSymbols(current.id, tickers);
    setAdding("");
    setNote(
      [added.length ? `Added ${added.length}` : "", unknown.length ? `Not found: ${unknown.slice(0, 8).join(", ")}${unknown.length > 8 ? "…" : ""}` : ""].filter(Boolean).join(" · ") ||
        "Already in the list"
    );
  }

  function submitName() {
    if (!naming) return;
    const name = naming.value.trim();
    if (!name) return;
    if (naming.mode === "new") p.onCreateList(name, []);
    else if (naming.mode === "rename" && current) p.onRenameList(current.id, name);
    else if (naming.mode === "saveTemp" && current) p.onCreateList(name, current.symbols);
    else if (naming.mode === "newFromSel") {
      p.onCreateList(name, symbolsOnScreen.filter((x) => selected.has(x)));
      setSelected(new Set());
    } else if (naming.mode === "renameSection" && current && naming.before) {
      // Section names are the row keys: keep them unique in the list.
      const header = uniqueSection(name, entries.filter((e) => e !== naming.before));
      p.onSetEntries(current.id, entries.map((e) => (e === naming.before ? header : e)));
    } else if (naming.mode === "section" && current) {
      const header = uniqueSection(name, entries);
      const at = naming.before ? entries.indexOf(naming.before) : 0;
      const next = [...entries];
      next.splice(Math.max(0, at), 0, header);
      p.onSetEntries(current.id, next);
    }
    setNaming(null);
  }

  function uniqueSection(name: string, list: string[]): string {
    let header = `${SECTION_PREFIX}${name}`;
    for (let n = 2; list.includes(header); n++) header = `${SECTION_PREFIX}${name} ${n}`;
    return header;
  }

  function rowMenu(sym: string): MenuItem[] {
    const syms = targets(sym);
    const many = syms.length > 1;
    return [
      { label: `Open ${sym}`, onClick: () => p.onOpenSymbol(sym) },
      { kind: "separator" },
      {
        label: many ? `Add ${syms.length} to list` : "Add to list",
        submenu: [
          ...p.lists
            .filter((l) => l.id !== current?.id)
            .map<MenuItem>((l) => ({ label: l.name, hint: String(l.symbols.filter((x) => !isSection(x)).length), onClick: () => void p.onAddSymbols(l.id, syms).then(({ added }) => setNote(`Added ${added.length} to ${l.name}`)) })),
          { kind: "separator" },
          { label: "New watchlist…", onClick: () => (setSelected(new Set(syms)), setNaming({ mode: "newFromSel", value: "" })) },
        ],
      },
      {
        label: "Flag",
        submenu: [
          ...FLAG_COLORS.map<MenuItem>((c) => ({ label: " ", swatch: c, onClick: () => p.onFlag(syms, c) })),
          { kind: "separator" },
          { label: "Remove flag", onClick: () => p.onFlag(syms, null) },
        ],
      },
      ...(!isTemp && !sorted ? [{ label: "Add section above…", onClick: () => setNaming({ mode: "section", value: "", before: sym }) } as MenuItem] : []),
      ...(!isTemp && current
        ? [
            { kind: "separator" } as MenuItem,
            { label: many ? `Remove ${syms.length} from list` : "Remove from list", danger: true, onClick: () => (p.onRemoveSymbols(current.id, syms), setSelected(new Set())) } as MenuItem,
          ]
        : []),
    ];
  }

  function drop(target: string) {
    if (!drag || !current || isTemp || sorted || drag.entry === target) return setDrag(null);
    const moving = selected.has(drag.entry) && !isSection(drag.entry) ? entries.filter((e) => selected.has(e)) : [drag.entry];
    const rest = entries.filter((e) => !moving.includes(e));
    const at = rest.indexOf(target);
    rest.splice(at < 0 ? rest.length : at, 0, ...moving);
    p.onSetEntries(current.id, rest);
    setDrag(null);
  }

  const cols = p.columns.length ? p.columns : (["last", "chgPct"] as WatchColumn[]);
  const grid = { gridTemplateColumns: `1fr ${cols.map((c) => COLUMN_WIDTH[c]).join(" ")}` };
  const sortBtn = (key: SortKey, label: string, align: "left" | "right" = "right") => (
    <button
      type="button"
      style={{ textAlign: align }}
      onClick={() => setSort((o) => (o.key === key ? (o.dir === 1 ? { key, dir: -1 } : { key: "none", dir: 1 }) : { key, dir: key === "symbol" ? 1 : -1 }))}
    >
      {label}
      {sort.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
    </button>
  );

  return (
    <div className={s.sideSplit}>
      <div className={s.listHead}>
        <div className={s.listName}>
          <Menu
            label={
              <>
                <b style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{current?.name ?? "No list"}</b>
                <span className={s.muted}>{current ? current.symbols.filter((x) => !isSection(x)).length : ""}</span>
                <Icon name="chevron" size={14} />
              </>
            }
            title="Switch list"
          >
            {(close) => (
              <>
                {p.tempList && <div className={s.menuTitle}>From scan</div>}
                {p.tempList && (
                  <button type="button" className={`${s.menuItem} ${p.tempList.id === current?.id ? s.menuItemActive : ""}`} onClick={() => (p.onSelectList(p.tempList!.id), close())}>
                    {p.tempList.name} <span className={s.menuHint}>{p.tempList.symbols.length}</span>
                  </button>
                )}
                <div className={s.menuTitle}>Watchlists</div>
                {p.lists.map((l) => (
                  <button key={l.id} type="button" className={`${s.menuItem} ${l.id === current?.id ? s.menuItemActive : ""}`} onClick={() => (p.onSelectList(l.id), close())}>
                    {l.name} <span className={s.menuHint}>{l.symbols.filter((x) => !isSection(x)).length}</span>
                  </button>
                ))}
                <button type="button" className={s.menuItem} onClick={() => (setNaming({ mode: "new", value: "" }), close())}>
                  + New watchlist
                </button>
              </>
            )}
          </Menu>
        </div>
        {isTemp ? (
          <button type="button" className={`${s.btn} ${s.btnSmall} ${s.btnPrimary}`} onClick={() => setNaming({ mode: "saveTemp", value: current?.name ?? "" })}>
            <Icon name="save" size={14} /> Save
          </button>
        ) : current ? (
          <>
          {p.onRequestAdd && (
            <button type="button" className={`${s.btn} ${s.iconBtn}`} onClick={p.onRequestAdd} title="Add symbols: search one, or paste many" aria-label="Add symbols">
              <Icon name="plus" size={16} />
            </button>
          )}
          <Menu label={<Icon name="gear" size={15} />} title="List actions and columns" align="right" className={`${s.btn} ${s.iconBtn}`}>
            {(close) => (
              <>
                <button type="button" className={s.menuItem} onClick={() => (setNaming({ mode: "section", value: "" }), close())}>
                  Add section
                </button>
                <button type="button" className={s.menuItem} onClick={() => (setNaming({ mode: "rename", value: current.name }), close())}>
                  Rename list
                </button>
                <button type="button" className={`${s.menuItem} ${s.down}`} onClick={() => (p.onDeleteList(current.id), close())}>
                  Delete list
                </button>
                <div className={s.menuTitle}>Columns</div>
                {(Object.keys(COLUMN_LABEL) as WatchColumn[]).map((c) => (
                  <label key={c} className={s.menuItem}>
                    {COLUMN_LABEL[c]}
                    <input type="checkbox" checked={cols.includes(c)} onChange={(e) => p.onColumns(e.target.checked ? [...cols, c] : cols.filter((x) => x !== c))} />
                  </label>
                ))}
              </>
            )}
          </Menu>
          </>
        ) : null}
      </div>

      {naming && (
        <form className={s.addRow} onSubmit={(e) => (e.preventDefault(), submitName())}>
          <input
            autoFocus
            className={s.input}
            style={{ flex: 1 }}
            placeholder={naming.mode === "section" ? "Section name" : "List name"}
            value={naming.value}
            onChange={(e) => setNaming({ ...naming, value: e.target.value })}
            onKeyDown={(e) => e.key === "Escape" && setNaming(null)}
          />
          <button type="submit" className={`${s.btn} ${s.btnPrimary} ${s.btnSmall}`}>
            OK
          </button>
        </form>
      )}

      {!isTemp && current && !p.onRequestAdd && (
        <div className={s.addRow}>
          <textarea
            className={s.input}
            placeholder="Add symbols: paste many, e.g. TCS, INFY, HDFCBANK"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void addFromBox();
              }
            }}
            aria-label="Add symbols"
          />
          <button type="button" className={`${s.btn} ${s.iconBtn}`} title="Add" onClick={() => void addFromBox()}>
            <Icon name="plus" />
          </button>
        </div>
      )}
      {note && (
        <div className={s.muted} style={{ padding: "0 8px 6px", fontSize: 12, cursor: "pointer" }} onClick={() => setNote(null)}>
          {note}
        </div>
      )}

      <div className={s.tableHead} style={grid}>
        {sortBtn("symbol", "Symbol", "left")}
        {cols.map((c) => (
          <span key={c}>{sortBtn(c, COLUMN_LABEL[c])}</span>
        ))}
      </div>
      <div className={s.rows} ref={rowsRef}>
        {!current && <div className={s.empty}>Create a watchlist to start.</div>}
        {current && rows.length === 0 && <div className={s.empty}>This list is empty. Use + to search or paste tickers.</div>}
        {rows.map((entry, rowIndex) => {
          if (isSection(entry)) {
            const isCollapsed = collapsed.has(entry);
            return (
              <div
                key={`${entry}#${rowIndex}`}
                className={`${s.sectionRow} ${drag?.over === entry ? s.dropLine : ""}`}
                draggable={!isTemp}
                onDragStart={() => setDrag({ entry, over: null })}
                onDragOver={(e) => (e.preventDefault(), setDrag((d) => (d ? { ...d, over: entry } : d)))}
                onDrop={() => drop(entry)}
                onClick={() =>
                  setCollapsed((prev) => {
                    const next = new Set(prev);
                    if (next.has(entry)) next.delete(entry);
                    else next.add(entry);
                    return next;
                  })
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!current || isTemp) return;
                  setMenu({ x: e.clientX, y: e.clientY, symbol: entry });
                }}
              >
                <span>{isCollapsed ? "▸" : "▾"}</span>
                {sectionName(entry)}
              </div>
            );
          }
          const q = p.quotes.get(entry);
          const tone = !q ? "" : q.change >= 0 ? s.up : s.down;
          const flag = p.flags[entry];
          return (
            <div
              key={entry}
              data-sym={entry}
              className={`${s.row} ${entry === p.activeSymbol ? s.rowActive : ""} ${selected.has(entry) && entry !== p.activeSymbol ? s.rowSel : ""} ${drag?.over === entry ? s.dropLine : ""}`}
              style={{ ...grid, position: "relative" }}
              draggable={!isTemp && !sorted}
              onDragStart={() => setDrag({ entry, over: null })}
              onDragOver={(e) => (e.preventDefault(), setDrag((d) => (d ? { ...d, over: entry } : d)))}
              onDrop={() => drop(entry)}
              onDragEnd={() => setDrag(null)}
              onClick={(e) => clickRow(entry, e)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!selected.has(entry)) setSelected(new Set([entry]));
                setMenu({ x: e.clientX, y: e.clientY, symbol: entry });
              }}
            >
              {flag && <span className={s.rowFlag} style={{ background: flag }} />}
              <span className={s.sym} style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{entry}</span>
                {p.notes?.[entry] && (
                  <span
                    title={p.notes[entry].title ?? p.notes[entry].text}
                    onClick={(e) => {
                      const href = p.notes?.[entry]?.href;
                      if (!href) return;
                      e.stopPropagation();
                      window.open(href, "_blank");
                    }}
                    style={{
                      flexShrink: 0,
                      maxWidth: 70,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      fontSize: 9.5,
                      fontWeight: 650,
                      lineHeight: "14px",
                      padding: "0 4px",
                      borderRadius: 7,
                      color: NOTE_TONE[p.notes[entry].tone ?? "muted"],
                      border: `1px solid ${NOTE_TONE[p.notes[entry].tone ?? "muted"]}`,
                      cursor: p.notes[entry].href ? "pointer" : "default",
                    }}
                  >
                    {p.notes[entry].text}
                  </span>
                )}
              </span>
              {cols.map((c) => (
                <span key={c} className={`${s.num} ${c === "last" || c === "volume" ? "" : tone}`}>
                  {!q
                    ? c === "last"
                      ? "—"
                      : ""
                    : c === "last"
                      ? nf.format(q.last)
                      : c === "chg"
                        ? `${q.change >= 0 ? "+" : ""}${nf.format(q.change)}`
                        : c === "chgPct"
                          ? `${q.changePct >= 0 ? "+" : ""}${q.changePct.toFixed(2)}%`
                          : q.volume != null
                            ? vf.format(q.volume)
                            : ""}
                </span>
              ))}
            </div>
          );
        })}
      </div>

      {selected.size > 1 && (
        <div className={s.selBar}>
          <span style={{ flex: 1 }}>{selected.size} selected · right-click for actions</span>
          <button type="button" className={`${s.btn} ${s.btnSmall}`} onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={
            isSection(menu.symbol)
              ? [
                  { label: "Rename section…", onClick: () => setNaming({ mode: "renameSection", value: sectionName(menu.symbol), before: menu.symbol }) },
                  { label: "Remove section (keep symbols)", danger: true, onClick: () => current && p.onSetEntries(current.id, entries.filter((e) => e !== menu.symbol)) },
                ]
              : rowMenu(menu.symbol)
          }
        />
      )}
    </div>
  );
}
