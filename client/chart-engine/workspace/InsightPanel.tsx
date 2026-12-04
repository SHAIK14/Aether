"use client";

/** Right-panel tab: what each insight layer says about the active symbol: a headline,
 * a few numbers and a table whose rows jump the chart to that day (or open a peer). */

import type { EngineState } from "../engine";
import { resolveTone } from "../insight/render";
import type { LayerInfo } from "../insight/types";
import type { EngineTheme } from "../types";
import s from "./workspace.module.css";

export function InsightPanel({
  state,
  infos,
  theme,
  onToggle,
  onGoTo,
  onOpenSymbol,
}: {
  state: EngineState | null;
  infos: LayerInfo[];
  theme: EngineTheme;
  onToggle(id: string, on: boolean): void;
  onGoTo(time: number): void;
  onOpenSymbol(symbol: string): void;
}) {
  const on = new Set(state?.layerIds ?? []);
  const groups = [...new Set(infos.map((i) => i.group))];
  const tone = (t?: string | null) => (t ? { color: resolveTone(t, theme) } : undefined);

  return (
    <div className={s.insight}>
      <div className={s.insightPick}>
        {groups.map((g) => (
          <div key={g}>
            <div className={s.sectionTitle}>{g}</div>
            <div className={s.chips}>
              {infos
                .filter((i) => i.group === g)
                .map((i) => (
                  <button key={i.id} type="button" title={i.description} className={`${s.chip} ${on.has(i.id) ? s.chipOn : ""}`} onClick={() => onToggle(i.id, !on.has(i.id))}>
                    {i.name}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>
      {state?.insightNote && <div className={s.empty}>{state.insightNote}</div>}
      {!on.size && <div className={s.empty}>Switch on a layer above. Each one draws on the chart and explains itself here.</div>}
      {state?.insight.map((layer) => (
        <section key={layer.id} className={s.insightCard}>
          <header className={s.insightHead}>
            <span>{layer.title}</span>
            <button type="button" className={s.legendIcon} title="Turn off" onClick={() => onToggle(layer.id, false)}>
              ✕
            </button>
          </header>
          {layer.note && <div className={s.muted}>{layer.note}</div>}
          {layer.summary && (
            <>
              <div className={s.insightHeadline}>{layer.summary.headline}</div>
              {layer.summary.items.map((it, i) => (
                <div key={i} className={s.kv}>
                  <span>{it.label}</span>
                  <b style={tone(it.tone)}>{it.value}</b>
                </div>
              ))}
              {layer.summary.table && layer.summary.table.rows.length > 0 && (
                <table className={s.insightTable}>
                  <thead>
                    <tr>
                      {layer.summary.table.columns.map((c, i) => (
                        <th key={i}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {layer.summary.table.rows.map((r, i) => (
                      <tr
                        key={i}
                        className={r.time != null || r.symbol ? s.insightRowLink : ""}
                        onClick={() => (r.symbol && r.symbol !== state.symbol ? onOpenSymbol(r.symbol) : r.time != null ? onGoTo(r.time) : undefined)}
                        title={r.symbol && r.symbol !== state.symbol ? `Open ${r.symbol}` : r.time != null ? "Show on chart" : undefined}
                      >
                        {r.cells.map((c, j) => (
                          <td key={j} style={j === r.cells.length - 1 || /^[+-]/.test(c) ? tone(/^\+/.test(c) ? "up" : /^-\d/.test(c) ? "down" : r.tone) : undefined}>
                            {c}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {layer.summary.footnote && <div className={s.footnote}>{layer.summary.footnote}</div>}
            </>
          )}
        </section>
      ))}
    </div>
  );
}
