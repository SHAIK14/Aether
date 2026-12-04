"use client";

import { useMemo, useState } from "react";
import { getIndicator, listIndicators, type ParamValue, type Params } from "../indicators/registry";
import { Dialog } from "./Menu";
import s from "./workspace.module.css";

const PLACEMENT: Record<string, string> = { overlay: "On price", volume: "On volume", pane: "Own pane" };

/** Picker sections for the built-ins (unknown ids land in "Other"). */
const CATEGORY: Record<string, string> = {};
const CATS: [string, string[]][] = [
  ["Moving averages", ["sma", "ema", "wma", "rma", "htfma", "hma", "dema", "tema", "zlema", "kama", "alma", "vwma", "mcginley", "lsma", "maribbon"]],
  ["Trend", ["supertrend", "halftrend", "alphatrend", "psar", "ichimoku", "chandelier", "adx", "aroon", "vortex", "chop", "squeeze", "linregch", "zigzag"]],
  ["Oscillators", ["rsi", "macd", "stoch", "stochrsi", "cci", "roc", "mom", "willr", "uo", "ao", "trix", "kst", "cmo", "dpo", "ppo", "tsi", "fisher", "elder", "coppock", "rvi"]],
  ["Volume", ["volma", "rvol", "vwap", "obv", "mfi", "cmf", "adl", "chaikinosc", "klinger", "force", "pvt", "eom", "volosc", "vfi", "nvi"]],
  ["Order flow", ["delta", "cvd", "buysell", "imbalance", "deltadiv"]],
  ["Volatility and bands", ["bollinger", "keltner", "donchian", "atr", "hv", "stdev"]],
  ["Levels", ["pivots", "prevhlc", "hilo52", "fractals"]],
  ["Patterns", ["candlepatterns", "pocketpivot"]],
];
for (const [cat, ids] of CATS) for (const id of ids) CATEGORY[id] = cat;
const categoryOf = (d: { id: string; group?: string }) => d.group || CATEGORY[d.id] || "Other";

export function IndicatorPicker({ onAdd, onClose }: { onAdd(id: string): void; onClose(): void }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("All");
  const all = useMemo(() => listIndicators(), []);
  const cats = useMemo(() => ["All", ...[...new Set(all.map(categoryOf))].sort((a, b) => order(a) - order(b))], [all]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((d) => (cat === "All" || categoryOf(d) === cat) && (!needle || d.name.toLowerCase().includes(needle) || d.id.includes(needle)));
  }, [q, cat, all]);
  const groups = cats.filter((c) => c !== "All" && list.some((d) => categoryOf(d) === c));
  return (
    <Dialog title={`Indicators · ${all.length}`} onClose={onClose}>
      <input autoFocus className={s.input} style={{ width: "100%", marginBottom: 6 }} placeholder="Search, e.g. vwap, delta, supertrend" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className={s.chips} style={{ marginBottom: 6 }}>
        {cats.map((c) => (
          <button key={c} type="button" className={`${s.chip} ${cat === c ? s.chipOn : ""}`} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      {groups.map((group) => (
        <div key={group}>
          <div className={s.menuTitle}>{group}</div>
          {list
            .filter((d) => categoryOf(d) === group)
            .map((d) => (
              <button key={d.id} type="button" className={s.menuItem} onClick={() => onAdd(d.id)}>
                <span>{d.name}</span>
                <span className={s.menuHint}>{PLACEMENT[d.placement]}</span>
              </button>
            ))}
        </div>
      ))}
      {list.length === 0 && <div className={s.empty}>No indicator matches “{q}”.</div>}
    </Dialog>
  );
}

function order(cat: string): number {
  if (cat === "My scripts") return -1;
  const i = CATS.findIndex(([c]) => c === cat);
  return i < 0 ? 99 : i;
}

export function IndicatorSettings({
  id,
  params,
  onChange,
  onClose,
}: {
  id: string;
  params: Params;
  onChange(params: Params): void;
  onClose(): void;
}) {
  const def = getIndicator(id);
  const [draft, setDraft] = useState<Params>(params);
  if (!def) return null;
  const set = (key: string, v: ParamValue) => {
    const next = { ...draft, [key]: v };
    setDraft(next);
    onChange(next);
  };
  return (
    <Dialog title={def.name} onClose={onClose}>
      {def.params.map((p) => (
        <label key={p.key} className={s.paramRow}>
          <span>{p.label}</span>
          {p.type === "number" && (
            <input
              className={s.input}
              type="number"
              min={p.min}
              max={p.max}
              step={p.step ?? 1}
              value={String(draft[p.key])}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) set(p.key, Math.max(p.min ?? -Infinity, Math.min(p.max ?? Infinity, v)));
              }}
            />
          )}
          {p.type === "color" && <input type="color" value={String(draft[p.key])} onChange={(e) => set(p.key, e.target.value)} style={{ width: 48, height: 28, border: 0, background: "transparent" }} />}
          {p.type === "boolean" && <input type="checkbox" checked={Boolean(draft[p.key])} onChange={(e) => set(p.key, e.target.checked)} />}
          {p.type === "select" && (
            <span style={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
              {p.options.map((o) => (
                <button key={o.value} type="button" className={`${s.btn} ${s.btnSmall} ${draft[p.key] === o.value ? s.btnOn : ""}`} onClick={() => set(p.key, o.value)}>
                  {o.label}
                </button>
              ))}
            </span>
          )}
        </label>
      ))}
    </Dialog>
  );
}
