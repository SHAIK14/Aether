"use client";

/** Left rail: cursor, one button per tool group (showing the group's last-used tool,
 * with a fly-out for the rest), favourites, magnet, hide all, delete all. */

import { useEffect, useRef, useState } from "react";
import { listTools } from "../drawings/registry";
import type { ToolDef } from "../drawings/types";
import { Icon } from "./Icon";
import s from "./workspace.module.css";

const GROUP_ORDER: { id: ToolDef["group"]; name: string }[] = [
  { id: "lines", name: "Lines" },
  { id: "fibonacci", name: "Fibonacci and pitchforks" },
  { id: "gann", name: "Gann" },
  { id: "patterns", name: "Patterns and waves" },
  { id: "shapes", name: "Shapes" },
  { id: "brush", name: "Brushes" },
  { id: "annotation", name: "Text, notes and marks" },
  { id: "measure", name: "Positions, measure and forecast" },
];

export interface DrawingRailProps {
  activeTool: string | null;
  onTool(id: string | null): void;
  favorites: string[];
  onToggleFavorite(id: string): void;
  groupTool: Record<string, string>;
  onGroupTool(group: string, tool: string): void;
  magnet: boolean;
  onMagnet(on: boolean): void;
  allHidden: boolean;
  onHideAll(hidden: boolean): void;
  onClearAll(): void;
}

const tip = (t: ToolDef) => (t.shortcut ? `${t.name}  (${t.shortcut})` : t.name);

export function DrawingRail(p: DrawingRailProps) {
  const tools = listTools();
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(null);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);

  const groups = GROUP_ORDER.map((g) => ({ ...g, tools: tools.filter((t) => t.group === g.id) })).filter((g) => g.tools.length);
  const favs = p.favorites.map((id) => tools.find((t) => t.id === id)).filter((t): t is ToolDef => Boolean(t));

  return (
    <div className={s.rail} ref={ref}>
      <button type="button" title="Cursor (Esc)" className={`${s.btn} ${s.iconBtn} ${!p.activeTool ? s.btnOn : ""}`} onClick={() => p.onTool(null)}>
        <Icon name="cursor" size={20} />
      </button>
      <div className={s.railSep} />
      {groups.map((g) => {
        const current = g.tools.find((t) => t.id === p.groupTool[g.id]) ?? g.tools[0];
        const on = g.tools.some((t) => t.id === p.activeTool);
        return (
          <div key={g.id} className={s.railGroup}>
            <button
              type="button"
              title={tip(current)}
              className={`${s.btn} ${s.iconBtn} ${on ? s.btnOn : ""}`}
              onClick={() => p.onTool(p.activeTool === current.id ? null : current.id)}
              onContextMenu={(e) => (e.preventDefault(), setOpen(g.id))}
            >
              <Icon path={current.icon} dots={current.iconDots} size={20} />
            </button>
            <button type="button" className={s.railMore} aria-label={`More ${g.name}`} onClick={() => setOpen(open === g.id ? null : g.id)}>
              <svg width="6" height="6" viewBox="0 0 6 6" aria-hidden>
                <path d="M6 0 V6 H0 Z" fill="currentColor" />
              </svg>
            </button>
            {open === g.id && (
              <div className={s.flyout}>
                <div className={s.menuTitle}>{g.name}</div>
                {g.tools.map((t) => (
                  <div key={t.id} className={`${s.menuItem} ${p.activeTool === t.id ? s.menuItemActive : ""}`} style={{ cursor: "pointer" }}>
                    <span
                      style={{ display: "inline-flex", alignItems: "center", gap: 8, flex: 1 }}
                      onClick={() => {
                        p.onGroupTool(g.id, t.id);
                        p.onTool(t.id);
                        setOpen(null);
                      }}
                    >
                      <Icon path={t.icon} dots={t.iconDots} size={18} /> {t.name}
                    </span>
                    {t.shortcut && <span className={s.kbd}>{t.shortcut}</span>}
                    <button
                      type="button"
                      className={`${s.star} ${p.favorites.includes(t.id) ? s.starOn : ""}`}
                      title={p.favorites.includes(t.id) ? "Remove from favourites" : "Add to favourites"}
                      onClick={() => p.onToggleFavorite(t.id)}
                    >
                      ★
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {favs.length > 0 && <div className={s.railSep} />}
      {favs.map((t) => (
        <button key={t.id} type="button" title={tip(t)} className={`${s.btn} ${s.iconBtn} ${p.activeTool === t.id ? s.btnOn : ""}`} onClick={() => p.onTool(p.activeTool === t.id ? null : t.id)}>
          <Icon path={t.icon} dots={t.iconDots} size={20} />
        </button>
      ))}
      <div className={s.railSep} />
      <button type="button" title="Magnet: snap to open/high/low/close" className={`${s.btn} ${s.iconBtn} ${p.magnet ? s.btnOn : ""}`} onClick={() => p.onMagnet(!p.magnet)}>
        <Icon name="magnet" size={20} />
      </button>
      <button type="button" title={p.allHidden ? "Show all drawings" : "Hide all drawings"} className={`${s.btn} ${s.iconBtn} ${p.allHidden ? s.btnOn : ""}`} onClick={() => p.onHideAll(!p.allHidden)}>
        <Icon name={p.allHidden ? "eyeOff" : "eye"} size={20} />
      </button>
      <button
        type="button"
        title={confirm ? "Click again to delete every drawing on this symbol" : "Delete all drawings"}
        className={`${s.btn} ${s.iconBtn} ${confirm ? s.btnOn : ""}`}
        onClick={() => {
          if (confirm) {
            p.onClearAll();
            setConfirm(false);
          } else {
            setConfirm(true);
            setTimeout(() => setConfirm(false), 3000);
          }
        }}
      >
        <Icon name="trash" size={20} />
      </button>
    </div>
  );
}
