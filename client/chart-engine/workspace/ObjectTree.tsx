"use client";

/** Object tree: every indicator and drawing on the active chart, with show/hide,
 * lock, settings and delete. Clicking a drawing selects it on the chart. */

import type { ChartEngine, EngineState } from "../engine";
import { getTool } from "../drawings/registry";
import { Icon } from "./Icon";
import s from "./workspace.module.css";

const fmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export function ObjectTree({ engine, state, onEditIndicator }: { engine: ChartEngine | null; state: EngineState | null; onEditIndicator(uid: string): void }) {
  if (!engine || !state) return <div className={s.empty}>No chart selected.</div>;
  const iconBtn = `${s.legendIcon}`;
  return (
    <div>
      <div className={s.menuTitle} style={{ padding: "8px 10px 4px" }}>
        {state.symbol} · indicators
      </div>
      {state.indicators.length === 0 && <div className={s.empty}>No indicators.</div>}
      {state.indicators.map((ind) => (
        <div key={ind.uid} className={s.treeRow}>
          <Icon name="chart" size={15} />
          <span className={ind.visible ? "" : s.muted}>{ind.label}</span>
          <span className={s.treeActions}>
            <button type="button" className={iconBtn} title={ind.visible ? "Hide" : "Show"} onClick={() => engine.updateIndicator(ind.uid, { visible: !ind.visible })}>
              <Icon name={ind.visible ? "eye" : "eyeOff"} size={14} />
            </button>
            <button type="button" className={iconBtn} title="Settings" onClick={() => onEditIndicator(ind.uid)}>
              <Icon name="gear" size={14} />
            </button>
            <button type="button" className={iconBtn} title="Remove" onClick={() => engine.removeIndicator(ind.uid)}>
              <Icon name="trash" size={14} />
            </button>
          </span>
        </div>
      ))}

      <div className={s.menuTitle} style={{ padding: "12px 10px 4px" }}>
        Drawings
      </div>
      {state.drawings.length === 0 && <div className={s.empty}>No drawings on {state.symbol}.</div>}
      {state.drawings.map((d) => {
        const tool = getTool(d.tool);
        const selected = state.selectedDrawing?.id === d.id;
        return (
          <div key={d.id} className={`${s.treeRow} ${selected ? s.rowSel : ""}`} onClick={() => engine.selectDrawing(d.id)}>
            <span style={{ color: d.style.color, display: "inline-flex" }}>
              <Icon path={tool?.icon} size={15} />
            </span>
            <span className={d.hidden ? s.muted : ""}>
              {tool?.name ?? d.tool}
              <span className={s.muted}> · {d.tool === "text" ? (d.style.text ?? "") : fmt.format(d.points[0].price)}</span>
            </span>
            <span className={s.treeActions} onClick={(e) => e.stopPropagation()}>
              <button type="button" className={iconBtn} title={d.hidden ? "Show" : "Hide"} onClick={() => engine.updateDrawing(d.id, { hidden: !d.hidden })}>
                <Icon name={d.hidden ? "eyeOff" : "eye"} size={14} />
              </button>
              <button type="button" className={iconBtn} title={d.locked ? "Unlock" : "Lock"} onClick={() => engine.updateDrawing(d.id, { locked: !d.locked })}>
                <Icon name={d.locked ? "lock" : "unlock"} size={14} />
              </button>
              <button type="button" className={iconBtn} title="Delete" onClick={() => engine.removeDrawing(d.id)}>
                <Icon name="trash" size={14} />
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
