"use client";

import { useState } from "react";
import type {
  AlphaConfig,
  BollingerConfig,
  Corner,
  EpsTableConfig,
  IndicatorInstance,
  MacdConfig,
  PocketPivotVolumeConfig,
  RsiConfig,
  TableSize,
} from "@/components/charts/indicatorInstances";
import { INDICATOR_LABELS } from "@/components/charts/indicatorInstances";

const BENCHMARK_INDICES = [
  "NIFTY50",
  "NIFTY500",
  "NIFTYBANK",
  "NIFTYIT",
  "NIFTYMIDCAP150",
  "NIFTYSMALLCAP250",
  "NIFTYNEXT50",
  "NIFTYFINANCIALSERVICES",
  "NIFTYPHARMA",
  "NIFTYAUTO",
  "NIFTYMETAL",
  "NIFTYREALTY",
  "NIFTYFMCG",
];
const CORNERS: Corner[] = [
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "middle-center",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];
const SIZES: TableSize[] = ["tiny", "small", "normal"];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-3 py-1 text-[12px]">
      <span className="text-secondary">{label}</span>
      {children}
    </label>
  );
}

function Check({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />;
}

function Num({ value, onChange, min, max, step }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => onChange(Number(e.target.value) || 0)}
      className="w-20 rounded-md border border-border bg-page px-1.5 py-0.5 font-data text-[12px] text-primary"
    />
  );
}

function Color({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-6 w-8 cursor-pointer rounded border border-border bg-transparent" />;
}

function Sel<T extends string>({ value, options, onChange }: { value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)} className="rounded-md border border-border bg-page px-1.5 py-0.5 font-data text-[12px] text-primary">
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="mb-1 mt-3 text-[10px] font-semibold uppercase tracking-wide text-muted first:mt-0">{children}</p>;
}

function PocketPivotVolumeInputs({ c, set }: { c: PocketPivotVolumeConfig; set: (patch: Partial<PocketPivotVolumeConfig>) => void }) {
  return (
    <div>
      <SectionLabel>User inputs</SectionLabel>
      <Row label="Pocket Pivot Lookback"><Sel value={String(c.ppLookback) as "5" | "10" | "20"} options={["5", "10", "20"]} onChange={(v) => set({ ppLookback: Number(v) as 5 | 10 | 20 })} /></Row>
      <Row label="Volume Average Lookback"><Num value={c.volMaLength} min={5} max={200} onChange={(v) => set({ volMaLength: v })} /></Row>
      <Row label="Relative Volume Lookback"><Num value={c.rvolLookback} min={5} max={100} onChange={(v) => set({ rvolLookback: v })} /></Row>
      <Row label="Up/Down Volume Lookback"><Num value={c.udLookback} min={5} max={100} onChange={(v) => set({ udLookback: v })} /></Row>
      <Row label="Dry volume < 1/"><Num value={Math.round(1 / c.lowVolFraction)} min={2} max={20} onChange={(v) => set({ lowVolFraction: 1 / v })} /></Row>
      <Row label="Power Volume threshold"><Num value={c.powerVolumeThreshold} min={0} step={50000} onChange={(v) => set({ powerVolumeThreshold: v })} /></Row>
      <SectionLabel>Turnover / RVol</SectionLabel>
      <Row label="Turnover Period"><Num value={c.turnoverPeriod} min={5} max={200} onChange={(v) => set({ turnoverPeriod: v })} /></Row>
      <Row label="Turnover Method"><Sel value={c.turnoverMethod} options={["SMA", "VWAP"] as const} onChange={(v) => set({ turnoverMethod: v })} /></Row>
      <Row label="Avg ₹ Volume units"><Sel value={c.avgVolumeUnits} options={["Crores", "Millions"] as const} onChange={(v) => set({ avgVolumeUnits: v })} /></Row>
      <SectionLabel>Bull Snort</SectionLabel>
      <Row label="Volume Average Lookback"><Num value={c.bullSnortVolMaLength} min={5} max={200} onChange={(v) => set({ bullSnortVolMaLength: v })} /></Row>
      <Row label="Volume multiple"><Num value={c.snortVolumeMultiple} min={1} max={10} step={0.5} onChange={(v) => set({ snortVolumeMultiple: v })} /></Row>
      <Row label="Closing range top %"><Num value={c.closingRangePct} min={5} max={100} onChange={(v) => set({ closingRangePct: v })} /></Row>
      <p className="mt-1 text-[11px] text-muted">
        Oliver Kell's Bull Snort: an up-day candle on ≥{c.snortVolumeMultiple}× its {c.bullSnortVolMaLength}-session
        average volume, closing in the top {c.closingRangePct}% of its own range.
      </p>
    </div>
  );
}

function PocketPivotVolumeStyle({ c, set }: { c: PocketPivotVolumeConfig; set: (patch: Partial<PocketPivotVolumeConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Bar colors</SectionLabel>
      <Row label="Pocket Pivot"><Color value={c.colorPocketPivot} onChange={(v) => set({ colorPocketPivot: v })} /></Row>
      <Row label="High up volume"><Color value={c.colorHighUp} onChange={(v) => set({ colorHighUp: v })} /></Row>
      <Row label="High down volume"><Color value={c.colorHighDown} onChange={(v) => set({ colorHighDown: v })} /></Row>
      <Row label="Dry volume"><Color value={c.colorDry} onChange={(v) => set({ colorDry: v })} /></Row>
      <Row label="Power volume up"><Color value={c.colorPowerUp} onChange={(v) => set({ colorPowerUp: v })} /></Row>
      <Row label="Power volume down"><Color value={c.colorPowerDown} onChange={(v) => set({ colorPowerDown: v })} /></Row>
      <SectionLabel>Highest volume</SectionLabel>
      <Row label="HVE (Ever)"><Color value={c.colorHve} onChange={(v) => set({ colorHve: v })} /></Row>
      <Row label="HVY (Year)"><Color value={c.colorHvy} onChange={(v) => set({ colorHvy: v })} /></Row>
      <Row label="HVQ (Quarter)"><Color value={c.colorHvq} onChange={(v) => set({ colorHvq: v })} /></Row>
      <SectionLabel>Bull Snort</SectionLabel>
      <Row label="Marker color"><Color value={c.colorBullSnort} onChange={(v) => set({ colorBullSnort: v })} /></Row>
    </div>
  );
}

function PocketPivotVolumeVisibility({ c, set }: { c: PocketPivotVolumeConfig; set: (patch: Partial<PocketPivotVolumeConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Show</SectionLabel>
      <Row label="Power volumes"><Check checked={c.showPowerVolume} onChange={(v) => set({ showPowerVolume: v })} /></Row>
      <Row label="Power volumes on down days"><Check checked={c.showPowerVolumeDownDays} onChange={(v) => set({ showPowerVolumeDownDays: v })} /></Row>
      <Row label="Bull Snort markers"><Check checked={c.showBullSnort} onChange={(v) => set({ showBullSnort: v })} /></Row>
      <SectionLabel>Paint price bars</SectionLabel>
      <Row label="Paint price bars?"><Check checked={c.paintPriceBars} onChange={(v) => set({ paintPriceBars: v })} /></Row>
      {c.paintPriceBars && (
        <>
          <Row label="Pocket Pivot"><Check checked={c.paintPocketPivot} onChange={(v) => set({ paintPocketPivot: v })} /></Row>
          <Row label="HVE"><Check checked={c.paintHve} onChange={(v) => set({ paintHve: v })} /></Row>
          <Row label="HVY"><Check checked={c.paintHvy} onChange={(v) => set({ paintHvy: v })} /></Row>
          <Row label="HVQ"><Check checked={c.paintHvq} onChange={(v) => set({ paintHvq: v })} /></Row>
          <Row label="Power"><Check checked={c.paintPower} onChange={(v) => set({ paintPower: v })} /></Row>
          <Row label="Dry"><Check checked={c.paintDry} onChange={(v) => set({ paintDry: v })} /></Row>
        </>
      )}
      <SectionLabel>Table</SectionLabel>
      <Row label="Show table"><Check checked={c.showTable} onChange={(v) => set({ showTable: v })} /></Row>
      {c.showTable && (
        <>
          <Row label="Position"><Sel value={c.tablePosition} options={CORNERS} onChange={(v) => set({ tablePosition: v })} /></Row>
          <Row label="Size"><Sel value={c.tableSize} options={SIZES} onChange={(v) => set({ tableSize: v })} /></Row>
          <Row label="Avg ₹ Volume"><Check checked={c.showAvgVolume} onChange={(v) => set({ showAvgVolume: v })} /></Row>
          <Row label="Up/Down Volume Ratio"><Check checked={c.showUdRatio} onChange={(v) => set({ showUdRatio: v })} /></Row>
          <Row label="RVol"><Check checked={c.showRvol} onChange={(v) => set({ showRvol: v })} /></Row>
        </>
      )}
    </div>
  );
}

function AlphaInputs({ c, set }: { c: AlphaConfig; set: (patch: Partial<AlphaConfig>) => void }) {
  return (
    <div>
      <SectionLabel>User inputs</SectionLabel>
      <Row label="Benchmark index"><Sel value={c.benchmark} options={BENCHMARK_INDICES} onChange={(v) => set({ benchmark: v })} /></Row>
      <Row label="Performance period (days)"><Num value={c.period} min={5} max={252} onChange={(v) => set({ period: v })} /></Row>
      <Row label="Short-term peak window"><Num value={c.shortPeakWindow} min={5} max={252} onChange={(v) => set({ shortPeakWindow: v })} /></Row>
      <Row label="Long-term peak window"><Num value={c.longPeakWindow} min={21} max={252} onChange={(v) => set({ longPeakWindow: v })} /></Row>
      <Row label="Threshold line window"><Num value={c.thresholdWindow} min={21} max={252} onChange={(v) => set({ thresholdWindow: v })} /></Row>
      <p className="mt-2 text-[11px] text-muted">
        Simplified relative-return line vs the chosen benchmark (rolling {c.period}-session return difference) — not
        risk-adjusted CAPM alpha. Real beta (shown as a β badge on the chart) is computed; the risk-free rate CAPM
        also needs isn't ingested in this app yet.
      </p>
    </div>
  );
}

function AlphaStyle({ c, set }: { c: AlphaConfig; set: (patch: Partial<AlphaConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Colors</SectionLabel>
      <Row label="Positive"><Color value={c.positiveColor} onChange={(v) => set({ positiveColor: v })} /></Row>
      <Row label="Negative"><Color value={c.negativeColor} onChange={(v) => set({ negativeColor: v })} /></Row>
      <Row label="Short-term peak"><Color value={c.shortPeakColor} onChange={(v) => set({ shortPeakColor: v })} /></Row>
      <Row label="Long-term peak"><Color value={c.longPeakColor} onChange={(v) => set({ longPeakColor: v })} /></Row>
    </div>
  );
}

function AlphaVisibility({ c, set }: { c: AlphaConfig; set: (patch: Partial<AlphaConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Show</SectionLabel>
      <Row label="Short-term peak dots"><Check checked={c.showShortPeaks} onChange={(v) => set({ showShortPeaks: v })} /></Row>
      <Row label="Long-term peak markers"><Check checked={c.showLongPeaks} onChange={(v) => set({ showLongPeaks: v })} /></Row>
      <Row label="Reference threshold line"><Check checked={c.showThresholdLine} onChange={(v) => set({ showThresholdLine: v })} /></Row>
    </div>
  );
}

function EpsTableInputs({ c, set }: { c: EpsTableConfig; set: (patch: Partial<EpsTableConfig>) => void }) {
  return (
    <div>
      <SectionLabel>User inputs</SectionLabel>
      <Row label="Quarters to display"><Num value={c.quarters} min={1} max={12} onChange={(v) => set({ quarters: v })} /></Row>
      <Row label="Compare"><Sel value={c.compare} options={["QoQ", "YoY", "Both"] as const} onChange={(v) => set({ compare: v })} /></Row>
      <p className="mt-2 text-[11px] text-muted">
        Free float % (100 − promoter holding, from NSE's Shareholding Pattern filings) shows in the header next to mcap/RS.
      </p>
    </div>
  );
}

function EpsTableVisibility({ c, set }: { c: EpsTableConfig; set: (patch: Partial<EpsTableConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Table</SectionLabel>
      <Row label="Position"><Sel value={c.position} options={CORNERS} onChange={(v) => set({ position: v })} /></Row>
      <Row label="Size"><Sel value={c.size} options={SIZES} onChange={(v) => set({ size: v })} /></Row>
    </div>
  );
}

function RsiInputs({ c, set }: { c: RsiConfig; set: (patch: Partial<RsiConfig>) => void }) {
  return (
    <div>
      <SectionLabel>User inputs</SectionLabel>
      <Row label="Length"><Num value={c.length} min={2} max={100} onChange={(v) => set({ length: v })} /></Row>
      <Row label="Overbought level"><Num value={c.overboughtLevel} min={50} max={100} onChange={(v) => set({ overboughtLevel: v })} /></Row>
      <Row label="Oversold level"><Num value={c.oversoldLevel} min={0} max={50} onChange={(v) => set({ oversoldLevel: v })} /></Row>
      <p className="mt-2 text-[11px] text-muted">Wilder's smoothing (the original RSI method), not a plain moving average of gains/losses.</p>
    </div>
  );
}

function RsiStyle({ c, set }: { c: RsiConfig; set: (patch: Partial<RsiConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Colors</SectionLabel>
      <Row label="RSI line"><Color value={c.lineColor} onChange={(v) => set({ lineColor: v })} /></Row>
      <Row label="Overbought line"><Color value={c.overboughtColor} onChange={(v) => set({ overboughtColor: v })} /></Row>
      <Row label="Oversold line"><Color value={c.oversoldColor} onChange={(v) => set({ oversoldColor: v })} /></Row>
    </div>
  );
}

function RsiVisibility({ c, set }: { c: RsiConfig; set: (patch: Partial<RsiConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Show</SectionLabel>
      <Row label="Overbought/oversold levels"><Check checked={c.showLevels} onChange={(v) => set({ showLevels: v })} /></Row>
    </div>
  );
}

function MacdInputs({ c, set }: { c: MacdConfig; set: (patch: Partial<MacdConfig>) => void }) {
  return (
    <div>
      <SectionLabel>User inputs</SectionLabel>
      <Row label="Fast length"><Num value={c.fastLength} min={2} max={100} onChange={(v) => set({ fastLength: v })} /></Row>
      <Row label="Slow length"><Num value={c.slowLength} min={2} max={200} onChange={(v) => set({ slowLength: v })} /></Row>
      <Row label="Signal length"><Num value={c.signalLength} min={2} max={100} onChange={(v) => set({ signalLength: v })} /></Row>
      <p className="mt-2 text-[11px] text-muted">Standard 3-EMA construction: MACD = EMA(fast) − EMA(slow); signal = EMA(MACD, signal length).</p>
    </div>
  );
}

function MacdStyle({ c, set }: { c: MacdConfig; set: (patch: Partial<MacdConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Colors</SectionLabel>
      <Row label="MACD line"><Color value={c.macdColor} onChange={(v) => set({ macdColor: v })} /></Row>
      <Row label="Signal line"><Color value={c.signalColor} onChange={(v) => set({ signalColor: v })} /></Row>
      <Row label="Histogram up"><Color value={c.histUpColor} onChange={(v) => set({ histUpColor: v })} /></Row>
      <Row label="Histogram down"><Color value={c.histDownColor} onChange={(v) => set({ histDownColor: v })} /></Row>
    </div>
  );
}

function MacdVisibility({ c, set }: { c: MacdConfig; set: (patch: Partial<MacdConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Show</SectionLabel>
      <Row label="Signal line"><Check checked={c.showSignal} onChange={(v) => set({ showSignal: v })} /></Row>
      <Row label="Histogram"><Check checked={c.showHistogram} onChange={(v) => set({ showHistogram: v })} /></Row>
    </div>
  );
}

function BollingerInputs({ c, set }: { c: BollingerConfig; set: (patch: Partial<BollingerConfig>) => void }) {
  return (
    <div>
      <SectionLabel>User inputs</SectionLabel>
      <Row label="Length"><Num value={c.length} min={2} max={200} onChange={(v) => set({ length: v })} /></Row>
      <Row label="StdDev multiplier"><Num value={c.stdDevMultiplier} min={0.5} max={5} step={0.5} onChange={(v) => set({ stdDevMultiplier: v })} /></Row>
      <p className="mt-2 text-[11px] text-muted">Mid = SMA(length). Bands = Mid ± (multiplier × population stddev over the same window).</p>
    </div>
  );
}

function BollingerStyle({ c, set }: { c: BollingerConfig; set: (patch: Partial<BollingerConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Colors</SectionLabel>
      <Row label="Upper band"><Color value={c.upperColor} onChange={(v) => set({ upperColor: v })} /></Row>
      <Row label="Mid (SMA)"><Color value={c.midColor} onChange={(v) => set({ midColor: v })} /></Row>
      <Row label="Lower band"><Color value={c.lowerColor} onChange={(v) => set({ lowerColor: v })} /></Row>
    </div>
  );
}

function BollingerVisibility({ c, set }: { c: BollingerConfig; set: (patch: Partial<BollingerConfig>) => void }) {
  return (
    <div>
      <SectionLabel>Show</SectionLabel>
      <Row label="Mid line"><Check checked={c.showMid} onChange={(v) => set({ showMid: v })} /></Row>
    </div>
  );
}

export function IndicatorSettingsModal({
  instance,
  onChange,
  onClose,
  embedded = false,
}: {
  instance: IndicatorInstance;
  onChange: (next: IndicatorInstance) => void;
  onClose: () => void;
  embedded?: boolean;
}) {
  const [tab, setTab] = useState<"Inputs" | "Style" | "Visibility">("Inputs");

  function setConfig(patch: Record<string, unknown>) {
    onChange({ ...instance, config: { ...instance.config, ...patch } } as IndicatorInstance);
  }

  const hasStyle = instance.type !== "epsTable";

  const inner = (
    <>
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <h3 className="text-[13px] font-semibold">{INDICATOR_LABELS[instance.type]}</h3>
          <button type="button" onClick={onClose} className="text-muted hover:text-primary">
            ✕
          </button>
        </div>
        <div className="flex border-b border-border px-3">
          {(["Inputs", ...(hasStyle ? (["Style"] as const) : []), "Visibility"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className="px-2.5 py-1.5 text-[12px] font-semibold"
              style={{
                color: tab === t ? "var(--text-primary)" : "var(--text-secondary)",
                borderBottom: tab === t ? "2px solid var(--text-primary)" : "2px solid transparent",
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-3 py-2">
          {instance.type === "pocketPivotVolume" && tab === "Inputs" && <PocketPivotVolumeInputs c={instance.config} set={setConfig} />}
          {instance.type === "pocketPivotVolume" && tab === "Style" && <PocketPivotVolumeStyle c={instance.config} set={setConfig} />}
          {instance.type === "pocketPivotVolume" && tab === "Visibility" && <PocketPivotVolumeVisibility c={instance.config} set={setConfig} />}
          {instance.type === "alphaOutperform" && tab === "Inputs" && <AlphaInputs c={instance.config} set={setConfig} />}
          {instance.type === "alphaOutperform" && tab === "Style" && <AlphaStyle c={instance.config} set={setConfig} />}
          {instance.type === "alphaOutperform" && tab === "Visibility" && <AlphaVisibility c={instance.config} set={setConfig} />}
          {instance.type === "epsTable" && tab === "Inputs" && <EpsTableInputs c={instance.config} set={setConfig} />}
          {instance.type === "epsTable" && tab === "Visibility" && <EpsTableVisibility c={instance.config} set={setConfig} />}
          {instance.type === "rsi" && tab === "Inputs" && <RsiInputs c={instance.config} set={setConfig} />}
          {instance.type === "rsi" && tab === "Style" && <RsiStyle c={instance.config} set={setConfig} />}
          {instance.type === "rsi" && tab === "Visibility" && <RsiVisibility c={instance.config} set={setConfig} />}
          {instance.type === "macd" && tab === "Inputs" && <MacdInputs c={instance.config} set={setConfig} />}
          {instance.type === "macd" && tab === "Style" && <MacdStyle c={instance.config} set={setConfig} />}
          {instance.type === "macd" && tab === "Visibility" && <MacdVisibility c={instance.config} set={setConfig} />}
          {instance.type === "bollinger" && tab === "Inputs" && <BollingerInputs c={instance.config} set={setConfig} />}
          {instance.type === "bollinger" && tab === "Style" && <BollingerStyle c={instance.config} set={setConfig} />}
          {instance.type === "bollinger" && tab === "Visibility" && <BollingerVisibility c={instance.config} set={setConfig} />}
        </div>
        {!embedded && (
          <div className="flex justify-end gap-2 border-t border-border px-3 py-2">
            <button type="button" onClick={onClose} className="rounded-md border border-border px-3 py-1 text-[12px] font-semibold hover:border-primary">
              Ok
            </button>
          </div>
        )}
    </>
  );

  if (embedded) {
    return <div className="flex max-h-[58vh] flex-col overflow-hidden">{inner}</div>;
  }

  return (
    <div className="fixed inset-0 z-999 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="max-h-[85vh] w-[420px] overflow-hidden rounded-xl border border-border bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {inner}
      </div>
    </div>
  );
}
