"use client";

/** Market: how the whole market is doing, in plain words first, then the evidence.
 * Left: the read (six verdicts), stage analysis and this week's stage flow.
 * Right: internals, small line charts that share one hovered day.
 * Every count opens its stocks; every list opens in the chart. */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { HoverSync, LineChart } from "@/components/charts/LineChart";
import { Card, KeyValues, Pill, Segmented, StackedBar, signed, signTone, type Tone } from "@/components/ui/kit";
import { ListActions } from "@/components/ui/ListActions";
import { StockLink } from "@/components/stock/StockLink";
import { SectionState } from "@/components/ui/SectionState";
import { api, type MarketRead, type MarketSeriesKey, type MarketStageList } from "@/lib/api";

type Range = "3m" | "6m" | "1y";
const RANGE_N: Record<Range, number> = { "3m": 63, "6m": 126, "1y": 260 };
const STAGE_COLOR: Record<string, string> = { "1": "var(--viz-stage-base)", "2": "var(--viz-stage-up)", "3": "var(--viz-stage-top)", "4": "var(--viz-stage-down)" };
const STAGE_HINT: Record<string, string> = {
  "1": "Flat after a fall: the 150-day average has stopped falling.",
  "2": "Price above a rising 150-day average.",
  "3": "Flattening after a rise: the uptrend is losing steam.",
  "4": "Price below a falling 150-day average.",
};
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

export default function MarketPage() {
  const [data, setData] = useState<MarketRead | null>(null);
  const [state, setState] = useState<"loading" | "error" | "ok">("loading");
  const [range, setRange] = useState<Range>("3m");
  const [list, setList] = useState<{ stage: number; from?: number; title: string } | null>(null);

  const load = useCallback(() => {
    setState("loading");
    api
      .marketRead()
      .then((d) => (setData(d), setState("ok")))
      .catch(() => setState("error"));
  }, []);
  useEffect(load, [load]);

  return (
    <AppShell>
      <div className="mx-auto flex max-w-[1400px] flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="t-title text-primary">Market</h1>
            <p className="t-caption mt-1">
              {data ? `Read as of ${fmtDay(data.asof)} · ${data.universe_n.toLocaleString("en-IN")} NSE stocks` : "How broad the move is under the index, in plain words."}{" "}
              <Link href="/glossary" className="hover:text-primary hover:underline">
                Terms ↗
              </Link>
            </p>
          </div>
          <Segmented<Range> label="Chart range" value={range} onChange={setRange} options={[{ id: "3m", label: "3M" }, { id: "6m", label: "6M" }, { id: "1y", label: "1Y" }]} />
        </header>

        {state !== "ok" || !data ? (
          <SectionState title="Market read" state={state === "ok" ? "loading" : state} onRetry={load} height="h-64" />
        ) : (
          <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
            <div className="flex flex-col gap-6">
              <ReadCard data={data} />
              <StageCard data={data} onOpen={setList} />
            </div>
            <Internals data={data} range={range} />
          </div>
        )}
      </div>
      {list && <StageListDialog {...list} onClose={() => setList(null)} />}
    </AppShell>
  );
}

/* ------------------------------------------------------------------ read */

const TONE: Record<string, Tone> = { up: "up", down: "down", neutral: "neutral" };

function ReadCard({ data }: { data: MarketRead }) {
  return (
    <Card className="p-5">
      <h2 className="t-heading text-primary">The read</h2>
      <p className="t-caption mt-0.5">Six questions, answered from today&apos;s numbers by fixed rules.</p>
      <ul className="mt-4 flex flex-col gap-5">
        {data.read.map((r) => (
          <li key={r.key}>
            <div className="flex items-center justify-between gap-3">
              <span className="t-label text-primary">{r.title}</span>
              <Pill tone={TONE[r.tone] ?? "neutral"}>{r.word}</Pill>
            </div>
            <p className="t-body mt-1 text-secondary">{r.text}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---------------------------------------------------------------- stages */

function StageCard({ data, onOpen }: { data: MarketRead; onOpen: (l: { stage: number; from?: number; title: string }) => void }) {
  const st = data.stages;
  const keys = ["1", "2", "3", "4"];
  const pct = (k: string) => (st.now[k] / (st.total || 1)) * 100;
  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="t-heading text-primary">Stage analysis</h2>
        <span className="t-caption num">of {st.total.toLocaleString("en-IN")} stocks</span>
      </div>
      <p className="t-caption mt-0.5" title={st.rule}>
        Where every stock is in its cycle, on its 150-day average. Click a part to see its stocks.
      </p>
      <div className="mt-4">
        <StackedBar
          height={32}
          segments={keys.map((k) => ({
            key: k,
            label: `Stage ${k} · ${st.names[k]}`,
            value: st.now[k],
            color: STAGE_COLOR[k],
            onClick: () => onOpen({ stage: +k, title: `Stage ${k} · ${st.names[k]}` }),
            detail: (
              <>
                <p className="t-caption mb-2 max-w-56">{STAGE_HINT[k]}</p>
                <KeyValues
                  rows={[
                    { k: "Share", v: `${pct(k).toFixed(1)}%` },
                    { k: "Today", v: signed(st.change["1d"][k], 0), tone: k === "2" || k === "1" ? signTone(st.change["1d"][k]) : signTone(-st.change["1d"][k]) },
                    { k: "1 week", v: signed(st.change["1w"][k], 0), tone: k === "2" || k === "1" ? signTone(st.change["1w"][k]) : signTone(-st.change["1w"][k]) },
                    { k: "1 month", v: signed(st.change["1m"][k], 0), tone: k === "2" || k === "1" ? signTone(st.change["1m"][k]) : signTone(-st.change["1m"][k]) },
                  ]}
                />
              </>
            ),
          }))}
        />
      </div>
      <dl className="mt-4 grid grid-cols-4 gap-1">
        {keys.map((k) => (
          <button key={k} type="button" onClick={() => onOpen({ stage: +k, title: `Stage ${k} · ${st.names[k]}` })} className="rounded-lg p-1.5 text-left transition-colors duration-150 hover:bg-hover">
            <dt className="flex items-center gap-1.5 text-[12px] text-secondary">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STAGE_COLOR[k] }} aria-hidden />
              {st.names[k]}
            </dt>
            <dd className="num mt-0.5 text-[18px] font-[650] text-primary">{pct(k).toFixed(1)}%</dd>
            <dd className="num text-[12px] text-muted">{signed(st.change["1d"][k], 0)} today</dd>
          </button>
        ))}
      </dl>

      <div className="mt-6">
        <h3 className="t-label text-primary">Stage flow this week</h3>
        <p className="t-caption">Stocks that changed stage in the last 5 sessions. New leaders show up first in Base → Uptrend.</p>
        <ul className="mt-2 flex flex-col">
          {st.flow.map((f) => {
            const good = f.to === 2 || (f.from === 4 && f.to === 1);
            return (
              <li key={`${f.from}-${f.to}`}>
                <button
                  type="button"
                  disabled={!f.count}
                  onClick={() => onOpen({ stage: f.to, from: f.from, title: `${st.names[f.from]} → ${st.names[f.to]} this week` })}
                  className="flex w-full items-center gap-3 rounded-lg px-1.5 py-1.5 text-left transition-colors duration-150 hover:bg-hover disabled:opacity-50 disabled:hover:bg-transparent"
                >
                  <span className="flex flex-1 items-center gap-2 text-[13px] text-secondary">
                    <span className="h-2 w-2 rounded-full" style={{ background: STAGE_COLOR[String(f.from)] }} aria-hidden />
                    {st.names[f.from]}
                    <span aria-hidden className="text-muted">→</span>
                    <span className="h-2 w-2 rounded-full" style={{ background: STAGE_COLOR[String(f.to)] }} aria-hidden />
                    {st.names[f.to]}
                  </span>
                  <span className={`num text-[13px] font-semibold ${f.count ? (good ? "text-up" : "text-down") : "text-muted"}`}>{f.count}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------- internals */

type Opt = { id: string; label: string; key: MarketSeriesKey; baseline?: number; unit?: "%" | "x" | "" };

function stateOf(kind: string, v: number | null): { text: string; tone: Tone } | undefined {
  if (v == null) return undefined;
  switch (kind) {
    case "part":
      return v >= 60 ? { text: "Broad", tone: "up" } : v <= 40 ? { text: "Narrow", tone: "down" } : { text: "Mixed", tone: "neutral" };
    case "nhnl":
      return v > 0 ? { text: "More highs", tone: "up" } : v < 0 ? { text: "More lows", tone: "down" } : { text: "Even", tone: "neutral" };
    case "ad":
      return v >= 1.1 ? { text: "More risers", tone: "up" } : v <= 0.9 ? { text: "More fallers", tone: "down" } : { text: "Even", tone: "neutral" };
    case "ratio":
      return v >= 1.5 ? { text: "More up 4%+", tone: "up" } : v <= 0.67 ? { text: "More down 4%+", tone: "down" } : { text: "Even", tone: "neutral" };
    case "net":
      return v > 0 ? { text: "More held", tone: "up" } : v < 0 ? { text: "More failed", tone: "down" } : { text: "Even", tone: "neutral" };
  }
  return undefined;
}

/** Big number on a card: % and ratios as they are; counts signed with separators. */
function headline(v: number | null, unit: Opt["unit"]): string {
  if (v == null) return "—";
  if (unit === "%") return `${v.toFixed(1)}%`;
  if (unit === "x") return v.toFixed(2);
  const n = Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  return v > 0 ? `+${n}` : v < 0 ? `−${n}` : n;
}

function fmtVal(v: number, unit: Opt["unit"]) {
  if (unit === "%") return `${v.toFixed(1)}%`;
  if (unit === "x") return v.toFixed(2);
  return Math.abs(v) >= 10000 ? `${(v / 1000).toFixed(0)}K` : v.toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

function Internal({
  data,
  range,
  title,
  hint,
  kind,
  options,
  sub,
}: {
  data: MarketRead;
  range: Range;
  title: string;
  hint: string;
  kind: string;
  options: Opt[];
  sub?: (i: number) => string | null;
}) {
  const [pick, setPick] = useState(options[0].id);
  const opt = options.find((o) => o.id === pick) ?? options[0];
  const n = RANGE_N[range];
  const all = data.series[opt.key];
  const vals = all.slice(-n);
  const dates = data.dates.slice(-n);
  const last = all[all.length - 1];
  const weekAgo = all[all.length - 6];
  const delta = last != null && weekAgo != null ? last - weekAgo : null;
  const idxClose = data.size.nifty500.slice(-n);
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="t-heading text-primary">{title}</h3>
          <p className="t-caption mt-0.5">{hint}</p>
        </div>
        {options.length > 1 && <Segmented label={`${title} view`} value={pick} onChange={setPick} options={options.map((o) => ({ id: o.id, label: o.label }))} />}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="num t-display text-primary">{headline(last, opt.unit)}</span>
        {stateOf(kind, last) && <Pill tone={stateOf(kind, last)!.tone}>{stateOf(kind, last)!.text}</Pill>}
        {delta != null && (
          <span className={`num text-[13px] font-semibold ${signTone(delta) === "up" ? "text-up" : signTone(delta) === "down" ? "text-down" : "text-muted"}`}>
            {opt.unit === "%" ? `${signed(delta, 1)} pts` : signed(delta, opt.unit === "x" ? 2 : 0)} in a week
          </span>
        )}
        {sub && <span className="t-caption ml-auto num">{sub(all.length - 1)}</span>}
      </div>
      <LineChart
        label={`${title}, last ${dates.length} sessions`}
        dates={dates}
        series={[{ key: opt.key, label: opt.label, values: vals, color: "var(--viz-line)" }]}
        baseline={opt.baseline}
        area
        format={(v) => fmtVal(v, opt.unit)}
        extra={(i) => (idxClose[i] != null ? [{ label: "Nifty 500", value: idxClose[i]!.toLocaleString("en-IN", { maximumFractionDigits: 0 }) }] : [])}
      />
    </Card>
  );
}

function SizeChart({ data, range }: { data: MarketRead; range: Range }) {
  const n = RANGE_N[range];
  const rebase = (v: (number | null)[]) => {
    const s = v.slice(-n);
    const first = s.find((x) => x != null);
    return s.map((x) => (x == null || first == null ? null : (x / first - 1) * 100));
  };
  const series = [
    { key: "large", label: "Nifty 50", values: rebase(data.size.large), color: "var(--viz-large)" },
    { key: "mid", label: "Midcap 150", values: rebase(data.size.mid), color: "var(--viz-mid)" },
    { key: "small", label: "Smallcap 250", values: rebase(data.size.small), color: "var(--viz-small)" },
  ];
  const dates = data.dates.slice(-n);
  const ends = series.map((s) => ({ ...s, last: [...s.values].reverse().find((v) => v != null) ?? null }));
  const lead = [...ends].sort((a, b) => (b.last ?? -1e9) - (a.last ?? -1e9))[0];
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-5">
      <div>
        <h3 className="t-heading text-primary">Large vs mid vs small</h3>
        <p className="t-caption mt-0.5">Return since {fmtDay(dates[0])}, all three on one scale.</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Pill tone="neutral">{lead.label} lead</Pill>
        {ends.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5 text-[13px] text-secondary">
            <span className="inline-block h-0.5 w-3.5 rounded-full" style={{ background: s.color }} aria-hidden />
            {s.label}
            <span className={`num font-semibold ${s.last == null ? "" : s.last >= 0 ? "text-up" : "text-down"}`}>{signed(s.last, 1, "%")}</span>
          </span>
        ))}
      </div>
      <LineChart label={`Nifty 50, Midcap 150 and Smallcap 250 return since ${dates[0]}`} dates={dates} series={series} baseline={0} format={(v) => `${v.toFixed(0)}%`} />
    </Card>
  );
}

function Internals({ data, range }: { data: MarketRead; range: Range }) {
  const s = data.series;
  const at = (k: MarketSeriesKey, i: number) => s[k][i] ?? 0;
  return (
    <HoverSync>
      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <Internal
          data={data}
          range={range}
          title="Market participation"
          hint="Share of stocks above their own average. Above 80% is stretched, below 20% washed out."
          kind="part"
          options={[
            { id: "20", label: "20D", key: "part20", baseline: 50, unit: "%" },
            { id: "50", label: "50D", key: "part50", baseline: 50, unit: "%" },
            { id: "200", label: "200D", key: "part200", baseline: 50, unit: "%" },
          ]}
        />
        <Internal
          data={data}
          range={range}
          title="New highs − lows"
          hint="Stocks at a high minus stocks at a low, for the window picked."
          kind="nhnl"
          options={[
            { id: "1m", label: "1M", key: "nhnl_1m", baseline: 0, unit: "" },
            { id: "52w", label: "52W", key: "nhnl_52w", baseline: 0, unit: "" },
          ]}
          sub={(i) => `${at("nh_1m", i).toLocaleString("en-IN")} highs / ${at("nl_1m", i).toLocaleString("en-IN")} lows (1M)`}
        />
        <Internal
          data={data}
          range={range}
          title="Advance / decline"
          hint="Stocks that rose for each one that fell, averaged over the window."
          kind="ad"
          options={[
            { id: "20", label: "20D", key: "ad20", baseline: 1, unit: "x" },
            { id: "40", label: "40D", key: "ad40", baseline: 1, unit: "x" },
            { id: "line", label: "A–D line", key: "ad_line", unit: "" },
          ]}
          sub={(i) => `today ${at("adv", i).toLocaleString("en-IN")} up / ${at("dec", i).toLocaleString("en-IN")} down`}
        />
        <Internal
          data={data}
          range={range}
          title="4% movers"
          hint="Stocks up 4%+ in a day for each one down 4%+, summed over 5 or 10 sessions."
          kind="ratio"
          options={[
            { id: "5", label: "5D ratio", key: "r5", baseline: 1, unit: "x" },
            { id: "10", label: "10D ratio", key: "r10", baseline: 1, unit: "x" },
          ]}
          sub={(i) => `today ${at("up4", i)} up / ${at("dn4", i)} down`}
        />
        <SizeChart data={data} range={range} />
        <Internal
          data={data}
          range={range}
          title="Breakouts held − failed"
          hint="New 20-day highs from 5 sessions earlier: still above the level they cleared, minus those back below."
          kind="net"
          options={[{ id: "net", label: "Net", key: "bo_net", baseline: 0, unit: "" }]}
          sub={(i) => `${at("bo_held", i)} held / ${at("bo_failed", i)} failed today`}
        />
      </div>
    </HoverSync>
  );
}

/* ------------------------------------------------------------ stage list */

function StageListDialog({ stage, from, title, onClose }: { stage: number; from?: number; title: string; onClose: () => void }) {
  const [d, setD] = useState<MarketStageList | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    api.marketStage(stage, from).then(setD).catch(() => setErr(true));
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [stage, from, onClose]);
  const items = useMemo(() => (d?.rows ?? []).map((r) => ({ symbol: r.symbol, line: [r.industry, r.rs_rating != null ? `RS ${r.rs_rating}` : null].filter(Boolean).join(" · ") })), [d]);
  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-[var(--overlay)]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-labelledby="stage-list-title" className="flex h-full w-[min(520px,100vw)] flex-col bg-surface shadow-[var(--shadow-popover)]">
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
          <div>
            <h2 id="stage-list-title" className="t-heading text-primary">
              {title}
            </h2>
            <p className="t-caption mt-0.5">{d ? `${d.count.toLocaleString("en-IN")} stocks · strongest RS first` : "Loading…"}</p>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && <ListActions name={title} items={items} />}
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-primary">
              ✕
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4" style={{ boxShadow: "inset 0 1px 0 var(--border)" }}>
          {err && <p className="t-body px-2 py-4 text-secondary">Could not load this list.</p>}
          {d && d.rows.length === 0 && <p className="t-body px-2 py-4 text-secondary">No stocks here.</p>}
          <ul>
            {d?.rows.map((r) => (
              <li key={r.symbol} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-hover">
                <div className="min-w-0 flex-1">
                  <StockLink symbol={r.symbol} className="text-[13px] font-semibold text-primary hover:underline" />
                  <div className="truncate text-[12px] text-muted">{[r.name, r.industry].filter(Boolean).join(" · ")}</div>
                </div>
                <span className={`num w-16 text-right text-[13px] font-semibold ${r.change_pct == null ? "text-muted" : r.change_pct >= 0 ? "text-up" : "text-down"}`}>{signed(r.change_pct, 2, "%")}</span>
                <span className="num w-12 text-right text-[12px] text-muted">{r.rs_rating != null ? `RS ${r.rs_rating}` : "—"}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
