"use client";

/** Results season: every company's quarter graded against the same quarter a year ago,
 * then the question that connects results to price: did the market reward it?
 * Grades → reaction → standouts → surprises (good results, price fell) → industries.
 * Every count opens its companies; every list opens in the chart. */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { StockLink } from "@/components/stock/StockLink";
import { Card, KeyValues, SectionHead, Segmented, StackedBar, signed, signTone, type Tone } from "@/components/ui/kit";
import { ListActions } from "@/components/ui/ListActions";
import { SectionState, type LoadState } from "@/components/ui/SectionState";
import { StockListDrawer, type DrawerCol } from "@/components/ui/StockListDrawer";
import { api, type ResultsSeason, type SeasonGrade, type SeasonRow } from "@/lib/api";
import { useShariah } from "@/lib/shariah";

const GRADE_COLOR: Record<SeasonGrade, string> = {
  Blockbuster: "var(--viz-grade-blockbuster)",
  Good: "var(--viz-grade-good)",
  Turnaround: "var(--viz-grade-turnaround)",
  Steady: "var(--viz-grade-steady)",
  Mixed: "var(--viz-grade-mixed)",
  Weak: "var(--viz-grade-weak)",
};
const GRADES: SeasonGrade[] = ["Blockbuster", "Good", "Turnaround", "Steady", "Mixed", "Weak"];
const qLabel = (q: string) => {
  const d = new Date(`${q}T00:00:00`);
  return d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
};
const pctTone = (v: number | null | undefined): Tone => signTone(v ?? null);

const COLS: DrawerCol<SeasonRow>[] = [
  { label: "Sales YoY", value: (r) => ({ text: signed(r.sales_g, 0, "%"), tone: pctTone(r.sales_g) }) },
  { label: "Profit YoY", value: (r) => ({ text: r.pat_g == null ? (r.grade === "Turnaround" ? "To profit" : "—") : signed(r.pat_g, 0, "%"), tone: r.grade === "Turnaround" ? "up" : pctTone(r.pat_g) }) },
  { label: "20d vs mkt", value: (r) => ({ text: signed(r.ar20, 1, "%"), tone: pctTone(r.ar20) }) },
];

export default function ResultsPage() {
  const [data, setData] = useState<ResultsSeason | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [quarter, setQuarter] = useState<string | undefined>(undefined);
  const [drawer, setDrawer] = useState<{ title: string; grade?: string; industry?: string } | null>(null);

  const load = useCallback((q?: string) => {
    setState("loading");
    api
      .resultsSeason(q)
      .then((d) => (setData(d), setState("ok")))
      .catch(() => setState("error"));
  }, []);
  useEffect(() => load(quarter), [load, quarter]);

  return (
    <AppShell>
      <div className="mx-auto flex max-w-[1400px] flex-col gap-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="t-title text-primary">Results season</h1>
            <p className="t-caption mt-1">
              {data?.quarter ? `${qLabel(data.quarter)} quarter · ${data.reported.toLocaleString("en-IN")} companies graded against the same quarter last year. ` : "Every company's quarter, graded. "}
              <Link href="/earnings" className="hover:text-primary hover:underline">
                Calendar
              </Link>
              {" · "}
              <Link href="/glossary" className="hover:text-primary hover:underline">
                Terms ↗
              </Link>
            </p>
          </div>
          {data && data.quarters.length > 1 && (
            <Segmented label="Quarter" value={data.quarter ?? ""} onChange={(q) => setQuarter(q)} options={data.quarters.map((q) => ({ id: q, label: qLabel(q) }))} />
          )}
        </header>

        {state !== "ok" || !data?.quarter ? (
          <SectionState title="Results season" state={state === "ok" ? "error" : state} onRetry={() => load(quarter)} height="h-64" />
        ) : (
          <>
            <section className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
              <GradesCard d={data} onOpen={(g) => setDrawer({ title: `${g} results · ${qLabel(data.quarter!)}`, grade: g })} />
              <GrowthCard d={data} />
            </section>

            <section className="flex flex-col gap-4">
              <SectionHead title="Standout results" hint="Blockbusters big enough to matter (sales ₹100 Cr+, profit ₹5 Cr+ now and a year ago), best profit growth first, with how the price took it." />
              <RowsTable rows={data.standouts} listName={`Standout results ${qLabel(data.quarter)}`} />
            </section>

            <section className="grid gap-6 lg:grid-cols-2">
              <div className="flex flex-col gap-4">
                <SectionHead title="Good results, price fell" hint="Blockbuster or Good, yet 5%+ behind the average stock 20 sessions later. Priced in, or a warning?" level={3} />
                <RowsTable rows={data.punished} listName="Good results, price fell" compact />
              </div>
              <div className="flex flex-col gap-4">
                <SectionHead title="Weak results, price rose" hint="Weak or Mixed, yet 10%+ ahead of the average stock 20 sessions later. The market looked past the quarter." level={3} />
                <RowsTable rows={data.rewarded_weak} listName="Weak results, price rose" compact />
              </div>
            </section>

            <section className="flex flex-col gap-4">
              <SectionHead title="Industries" hint="Which industries reported best: share of companies graded Blockbuster, Good or Turnaround (industries with 5+ reporters). Click one for its companies." />
              <IndustryTable d={data} onOpen={(ind) => setDrawer({ title: `${ind} · ${qLabel(data.quarter!)}`, industry: ind })} />
            </section>
          </>
        )}
      </div>
      {drawer && data?.quarter && (
        <StockListDrawer<SeasonRow>
          title={drawer.title}
          note="graded vs the same quarter last year"
          columns={COLS}
          load={() => api.resultsSeasonRows({ quarter: data.quarter!, grade: drawer.grade, industry: drawer.industry })}
          onClose={() => setDrawer(null)}
        />
      )}
    </AppShell>
  );
}

/* ---------------------------------------------------------------- grades */

function GradesCard({ d, onOpen }: { d: ResultsSeason; onOpen: (g: SeasonGrade) => void }) {
  const total = d.grades.reduce((a, g) => a + g.count, 0) || 1;
  const maxAbs = Math.max(1, ...d.grades.map((g) => Math.abs(g.ar20 ?? 0)));
  return (
    <Card className="flex flex-col gap-5 p-6">
      <div>
        <h2 className="t-heading text-primary">Grades, and did the market reward them?</h2>
        <p className="t-caption mt-0.5">Reaction = the stock&apos;s move minus the average stock&apos;s move over the same days, from the close before the results.</p>
      </div>
      <StackedBar
        height={28}
        unit="companies"
        segments={d.grades.map((g) => ({
          key: g.grade,
          label: g.grade,
          value: g.count,
          color: GRADE_COLOR[g.grade],
          onClick: () => onOpen(g.grade),
          detail: (
            <>
              <p className="t-caption mb-2 max-w-60">{g.rule}</p>
              <KeyValues rows={[{ k: "Companies", v: g.count.toLocaleString("en-IN") }, { k: "Share", v: `${((g.count / total) * 100).toFixed(1)}%` }]} />
            </>
          ),
        }))}
      />
      <table className="w-full text-[13px]">
        <thead>
          <tr className="t-eyebrow text-left">
            <th className="pb-2 font-[650]">Grade</th>
            <th className="pb-2 text-right font-[650]">Companies</th>
            <th className="pb-2 text-right font-[650]">Day 1</th>
            <th className="pb-2 pl-4 font-[650]">20 days vs market</th>
            <th className="pb-2 text-right font-[650]" title="Share that beat the average stock over 20 sessions">Beat mkt</th>
          </tr>
        </thead>
        <tbody>
          {d.grades.map((g) => (
            <tr key={g.grade} className="group">
              <td className="py-1.5">
                <button type="button" onClick={() => onOpen(g.grade)} className="flex items-center gap-2 text-left text-primary hover:underline" title={g.rule}>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: GRADE_COLOR[g.grade] }} aria-hidden />
                  {g.grade}
                </button>
              </td>
              <td className="num py-1.5 text-right text-secondary">{g.count.toLocaleString("en-IN")}</td>
              <td className={`num py-1.5 text-right ${g.ar1 == null ? "text-muted" : g.ar1 >= 0 ? "text-up" : "text-down"}`}>{signed(g.ar1, 1, "%")}</td>
              <td className="py-1.5 pl-4">
                <DivergingBar v={g.ar20} max={maxAbs} />
              </td>
              <td className="num py-1.5 text-right text-secondary">{g.up20 != null ? `${g.up20.toFixed(0)}%` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="t-caption">Medians. Day 1 is the first session after the results; 20 days counts from the same close.</p>
    </Card>
  );
}

/** A value on a bar that grows left (negative) or right (positive) from a centre line. */
function DivergingBar({ v, max }: { v: number | null; max: number }) {
  if (v == null) return <span className="t-caption">—</span>;
  const w = (Math.abs(v) / max) * 50;
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-3 w-28 shrink-0" aria-hidden>
        <span className="absolute inset-y-0 left-1/2 w-px bg-border-strong" />
        <span className={`absolute inset-y-0.5 rounded-sm ${v >= 0 ? "bg-up" : "bg-down"}`} style={v >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
      </div>
      <span className={`num text-[13px] font-semibold ${v >= 0 ? "text-up" : "text-down"}`}>{signed(v, 1, "%")}</span>
    </div>
  );
}

/* ----------------------------------------------------------- growth bars */

function GrowthCard({ d }: { d: ResultsSeason }) {
  const series = [
    { key: "sales" as const, label: "Sales", color: "var(--viz-large)" },
    { key: "op" as const, label: "Operating profit", color: "var(--viz-mid)" },
    { key: "pat" as const, label: "Profit", color: "var(--viz-small)" },
  ];
  const vals = d.trend.flatMap((t) => series.map((s) => t[s.key] ?? 0));
  const hi = Math.max(1, ...vals);
  const lo = Math.min(0, ...vals);
  const H = 180;
  const y = (v: number) => ((hi - v) / (hi - lo || 1)) * H;
  const [hover, setHover] = useState<string | null>(null);
  return (
    <Card className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="t-heading text-primary">Earnings growth</h2>
        <p className="t-caption mt-0.5">Median year-on-year growth of every company that reported, by quarter.</p>
      </div>
      <div className="flex flex-wrap gap-4 text-[12px] text-secondary">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            {s.label}
          </span>
        ))}
      </div>
      <div className="relative flex items-end justify-around gap-4" style={{ height: H + 44 }}>
        <span className="absolute inset-x-0 h-px bg-border-strong" style={{ top: y(0) }} aria-hidden />
        {d.trend.map((t) => (
          <div key={t.quarter} className="flex flex-col items-center" style={{ height: H + 44 }}>
            <div className="relative flex gap-[2px]" style={{ height: H }}>
              {series.map((s) => {
                const v = t[s.key];
                if (v == null) return <span key={s.key} className="w-6" />;
                const top = Math.min(y(v), y(0));
                const h = Math.max(2, Math.abs(y(v) - y(0)));
                const id = `${t.quarter}-${s.key}`;
                return (
                  <button
                    key={s.key}
                    type="button"
                    className="relative w-6"
                    onMouseEnter={() => setHover(id)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(id)}
                    onBlur={() => setHover(null)}
                    aria-label={`${qLabel(t.quarter)} ${s.label}: ${signed(v, 1, "%")}`}
                  >
                    <span className={`absolute inset-x-0 ${v >= 0 ? "rounded-t" : "rounded-b"}`} style={{ top, height: h, background: s.color, opacity: hover && hover !== id ? 0.5 : 1 }} />
                    <span className="num absolute inset-x-[-8px] text-center text-[11px] text-secondary" style={{ top: v >= 0 ? top - 16 : top + h + 2 }}>
                      {v.toFixed(0)}
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="t-label mt-3 text-primary">{qLabel(t.quarter)}</span>
            <span className="t-caption num">{t.n.toLocaleString("en-IN")} cos</span>
          </div>
        ))}
      </div>
      {d.trend.length < 4 && <p className="t-caption">Only quarters with a year-ago quarter to compare are shown; older ones fill in as the history grows.</p>}
    </Card>
  );
}

/* -------------------------------------------------------------- tables */

function RowsTable({ rows, listName, compact }: { rows: SeasonRow[]; listName: string; compact?: boolean }) {
  const shariah = useShariah();
  const shown = useMemo(() => rows.filter((r) => shariah.allowed(r.symbol)), [rows, shariah]);
  if (!shown.length) return <Card className="p-6"><p className="t-caption">None this season.</p></Card>;
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="t-eyebrow text-left" style={{ boxShadow: "inset 0 -1px 0 var(--border)" }}>
              <th className="px-5 py-3 font-[650]">Company</th>
              {!compact && <th className="px-3 py-3 font-[650]">Grade</th>}
              <th className="px-3 py-3 text-right font-[650]">Sales YoY</th>
              <th className="px-3 py-3 text-right font-[650]">Profit YoY</th>
              <th className="px-3 py-3 text-right font-[650]">Day 1</th>
              <th className="px-5 py-3 text-right font-[650]">20d vs mkt</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.symbol} className="hover:bg-hover">
                <td className="max-w-0 px-5 py-2.5">
                  <StockLink symbol={r.symbol} className="font-semibold text-primary hover:underline" />
                  <div className="truncate text-[12px] text-muted" title={[r.name, r.industry].filter(Boolean).join(" · ")}>
                    {[r.name, r.industry].filter(Boolean).join(" · ")}
                  </div>
                </td>
                {!compact && (
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-1.5 text-secondary">
                      <span className="h-2 w-2 rounded-sm" style={{ background: GRADE_COLOR[r.grade] }} aria-hidden />
                      {r.grade}
                    </span>
                  </td>
                )}
                <td className={`num px-3 py-2.5 text-right ${pctTone(r.sales_g) === "up" ? "text-up" : pctTone(r.sales_g) === "down" ? "text-down" : "text-muted"}`}>{signed(r.sales_g, 0, "%")}</td>
                <td className={`num px-3 py-2.5 text-right ${pctTone(r.pat_g) === "up" ? "text-up" : pctTone(r.pat_g) === "down" ? "text-down" : "text-muted"}`}>{r.pat_g == null ? "—" : signed(r.pat_g, 0, "%")}</td>
                <td className={`num px-3 py-2.5 text-right ${r.ar1 == null ? "text-muted" : r.ar1 >= 0 ? "text-up" : "text-down"}`}>{signed(r.ar1, 1, "%")}</td>
                <td className={`num px-5 py-2.5 text-right font-semibold ${r.ar20 == null ? "text-muted" : r.ar20 >= 0 ? "text-up" : "text-down"}`}>{signed(r.ar20, 1, "%")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end px-5 py-3" style={{ boxShadow: "inset 0 1px 0 var(--border)" }}>
        <ListActions name={listName} items={shown.map((r) => ({ symbol: r.symbol, line: `${r.grade} · sales ${signed(r.sales_g, 0, "%")} · profit ${signed(r.pat_g, 0, "%")}` }))} />
      </div>
    </Card>
  );
}

function IndustryTable({ d, onOpen }: { d: ResultsSeason; onOpen: (industry: string) => void }) {
  const [show, setShow] = useState(20);
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="t-eyebrow text-left" style={{ boxShadow: "inset 0 -1px 0 var(--border)" }}>
              <th className="px-5 py-3 font-[650]">Industry</th>
              <th className="px-3 py-3 text-right font-[650]">Cos</th>
              <th className="w-[34%] px-3 py-3 font-[650]">Grades</th>
              <th className="px-3 py-3 text-right font-[650]">Good share</th>
              <th className="px-3 py-3 text-right font-[650]">Sales YoY</th>
              <th className="px-3 py-3 text-right font-[650]">Profit YoY</th>
              <th className="px-5 py-3 text-right font-[650]">20d vs mkt</th>
            </tr>
          </thead>
          <tbody>
            {d.industries.slice(0, show).map((r) => (
              <tr key={r.industry} className="cursor-pointer hover:bg-hover" onClick={() => onOpen(r.industry)}>
                <td className="max-w-0 px-5 py-2.5">
                  <button type="button" className="block max-w-full truncate text-left font-semibold text-primary hover:underline" onClick={(e) => {
                      e.stopPropagation();
                      onOpen(r.industry);
                    }}>
                    {r.industry}
                  </button>
                  {r.sector && <div className="truncate text-[12px] text-muted">{r.sector}</div>}
                </td>
                <td className="num px-3 py-2.5 text-right text-secondary">{r.n}</td>
                <td className="px-3 py-2.5">
                  <StackedBar height={10} showCounts={false} unit="companies" segments={GRADES.map((g) => ({ key: g, label: g, value: r.counts[g] ?? 0, color: GRADE_COLOR[g], detail: <KeyValues rows={[{ k: "Companies", v: String(r.counts[g] ?? 0) }]} /> }))} />
                </td>
                <td className="num px-3 py-2.5 text-right font-semibold text-primary">{r.good_share.toFixed(0)}%</td>
                <td className={`num px-3 py-2.5 text-right ${r.sales_g == null ? "text-muted" : r.sales_g >= 0 ? "text-up" : "text-down"}`}>{signed(r.sales_g, 0, "%")}</td>
                <td className={`num px-3 py-2.5 text-right ${r.pat_g == null ? "text-muted" : r.pat_g >= 0 ? "text-up" : "text-down"}`}>{signed(r.pat_g, 0, "%")}</td>
                <td className={`num px-5 py-2.5 text-right ${r.ar20 == null ? "text-muted" : r.ar20 >= 0 ? "text-up" : "text-down"}`}>{signed(r.ar20, 1, "%")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.industries.length > show && (
        <div className="px-5 py-3" style={{ boxShadow: "inset 0 1px 0 var(--border)" }}>
          <button type="button" onClick={() => setShow((s) => s + 30)} className="t-label text-accent hover:underline">
            Show more ({d.industries.length - show} left)
          </button>
        </div>
      )}
    </Card>
  );
}
