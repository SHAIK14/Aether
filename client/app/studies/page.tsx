"use client";

import { PageIntro } from "@/components/ui/PageIntro";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { SegmentedControl } from "@/components/ui/primitives";
import { api, type ComboPeriod, type ComboRow, type ComboStudy, type SignalStudies, type StudyRow } from "@/lib/api";
import { changeClass, fmtDateShort } from "@/lib/format";

const PERIODS = [
  { years: 1, label: "1Y" },
  { years: 3, label: "3Y" },
  { years: 7, label: "All" },
] as const;

/** Horizons shown as columns; the API returns more. */
const SHOWN = [20, 60] as const;

function stat(row: StudyRow, sessions: number) {
  return row.stats.find((s) => s.sessions === sessions);
}

function pct(v: number | null | undefined) {
  if (v == null) return "—";
  return <span className={changeClass(v)}>{`${v > 0 ? "+" : ""}${v.toFixed(1)}%`}</span>;
}

/** Signal average minus the baseline average, in percentage points. */
function edge(row: StudyRow, base: StudyRow | null, sessions: number) {
  const a = stat(row, sessions)?.mean;
  const b = base ? stat(base, sessions)?.mean : null;
  if (a == null || b == null) return "—";
  const d = a - b;
  return <span className={`font-semibold ${changeClass(d)}`}>{`${d > 0 ? "+" : ""}${d.toFixed(1)}`}</span>;
}

const VERDICT = {
  holds: { label: "Holds", tone: "up" },
  mixed: { label: "Mixed", tone: "neutral" },
  fails: { label: "Fails", tone: "down" },
} as const;

function pts(v: number | undefined) {
  if (v == null) return "—";
  return <span className={changeClass(v)}>{`${v > 0 ? "+" : ""}${v.toFixed(1)}`}</span>;
}

function burstOdds(p: ComboPeriod) {
  if (p.burst_next10 == null || p.base_burst_next10 == null) return "—";
  return (
    <span title={`A 4% burst followed within 10 sessions ${p.burst_next10}% of the time; any liquid stock: ${p.base_burst_next10}%`}>
      <span className={changeClass(p.burst_next10 - p.base_burst_next10)}>{p.burst_next10.toFixed(0)}%</span>
      <span className="text-muted"> / {p.base_burst_next10.toFixed(0)}%</span>
    </span>
  );
}

/** Setups split by context: the same signal, measured where it worked and where it did not. */
function Combinations({ data }: { data: ComboStudy }) {
  const sections = [...new Set(data.combos.map((c) => c.section))];
  const year = (iso: string | null) => (iso ? iso.slice(0, 4) : "");
  return (
    <div className="mt-6">
      <h2 className="text-sm font-semibold text-primary">Combinations</h2>
      <p className="text-xs text-muted">
        Edge in percentage points over the average liquid stock · {data.rows_total.toLocaleString("en-IN")} stock-days ·{" "}
        {year(data.start)}–{year(data.split)} against {year(data.split)}–{year(data.asof)}
      </p>
      <section className="mt-2 overflow-hidden ui-surface">
        <div className="overflow-x-auto">
          <table className="desk-table">
            <thead>
              <tr>
                <th>Setup</th>
                <th className="num">Days</th>
                <th className="num">Edge 20d</th>
                <th className="num">Edge 60d</th>
                <th className="num" title="Edge at 60 sessions in the first half of the history">60d · early</th>
                <th className="num" title="Edge at 60 sessions in the second half of the history">60d · late</th>
                <th className="num">Win 20d</th>
                <th className="num" title="Chance of a 4% burst in the next 10 sessions, against any liquid stock">Burst ≤ 10d</th>
                <th>Both halves</th>
              </tr>
            </thead>
            <tbody>
              {sections.flatMap((section) => [
                <tr key={section}>
                  <td colSpan={9} className="!bg-transparent !pt-4 text-xs font-semibold text-secondary">
                    {section}
                  </td>
                </tr>,
                ...data.combos
                  .filter((c: ComboRow) => c.section === section)
                  .map((c: ComboRow) => (
                    <tr key={c.key}>
                      <td>
                        <div className="font-medium text-primary">{c.label}</div>
                        {c.rule && <div className="text-xs text-muted">{c.rule}</div>}
                      </td>
                      <td className="num">{c.all.n.toLocaleString("en-IN")}</td>
                      <td className="num font-semibold">{pts(c.all.edge20)}</td>
                      <td className="num font-semibold">{pts(c.all.edge60)}</td>
                      <td className="num">{pts(c.A.edge60)}</td>
                      <td className="num">{pts(c.B.edge60)}</td>
                      <td className="num">{c.all.win20 != null ? `${c.all.win20.toFixed(0)}%` : "—"}</td>
                      <td className="num">{burstOdds(c.all)}</td>
                      <td>
                        <span className="ui-badge" data-tone={VERDICT[c.verdict].tone}>
                          {VERDICT[c.verdict].label}
                        </span>
                      </td>
                    </tr>
                  )),
              ])}
            </tbody>
          </table>
        </div>
      </section>
      <p className="mt-2 max-w-4xl text-xs text-muted">{data.methodology}</p>
    </div>
  );
}

export default function StudiesPage() {
  const [years, setYears] = useState<number>(3);
  const [data, setData] = useState<SignalStudies | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api
      .signalStudies(years)
      .then((r) => live && setData(r))
      .catch(() => live && setError("Could not load the track record. Is the API up?"))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [years]);

  const [combos, setCombos] = useState<ComboStudy | null>(null);
  useEffect(() => {
    api.comboStudy().then(setCombos).catch(() => setCombos(null));
  }, []);

  const base = data?.baseline ?? null;

  return (
    <AppShell dense>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Track record</h1>
          <PageIntro>
            Every time a signal first fired, what the stock did next compared with the market
            {data?.start && data.asof ? ` · ${fmtDateShort(data.start)} to ${fmtDateShort(data.asof)}` : ""}.
          </PageIntro>
        </div>
        <SegmentedControl label="Study period">
          {PERIODS.map((p) => (
            <button
              key={p.years}
              type="button"
              className={years === p.years ? "is-nav-active font-data" : "font-data"}
              aria-pressed={years === p.years}
              onClick={() => setYears(p.years)}
            >
              {p.label}
            </button>
          ))}
        </SegmentedControl>
      </div>

      {error && <p className="ui-feedback text-down" data-tone="error">{error}</p>}
      {loading && <DeskLoader label="Running the study" />}

      {!loading && data && data.studies.length > 0 && (
        <>
          <section className="overflow-hidden ui-surface">
            <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Signal</th>
                    <th className="num">Entries</th>
                    {SHOWN.map((h) => (
                      <th key={`e${h}`} className="num" title={`Average ${h}-session return minus the baseline average, in percentage points`}>
                        Edge {h}d
                      </th>
                    ))}
                    {SHOWN.flatMap((h) => [
                      <th key={`a${h}`} className="num">Avg {h}d</th>,
                      <th key={`m${h}`} className="num">Median {h}d</th>,
                      <th key={`w${h}`} className="num">Win {h}d</th>,
                    ])}
                  </tr>
                </thead>
                <tbody>
                  {data.studies.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <div className="font-medium text-primary">
                          {row.preset ? (
                            <Link href={`/scan?preset=${encodeURIComponent(row.preset)}`} className="hover:underline">
                              {row.label}
                            </Link>
                          ) : (
                            row.label
                          )}
                        </div>
                        <div className="text-xs text-muted">{row.rule}</div>
                      </td>
                      <td className="num">{row.entries.toLocaleString("en-IN")}</td>
                      {SHOWN.map((h) => (
                        <td key={`e${h}`} className="num">{edge(row, base, h)}</td>
                      ))}
                      {SHOWN.flatMap((h) => {
                        const s = stat(row, h);
                        return [
                          <td key={`a${h}`} className="num">{pct(s?.mean)}</td>,
                          <td key={`m${h}`} className="num">{pct(s?.median)}</td>,
                          <td key={`w${h}`} className="num">{s?.win_pct != null ? `${s.win_pct.toFixed(0)}%` : "—"}</td>,
                        ];
                      })}
                    </tr>
                  ))}
                  {base && (
                    <tr>
                      <td>
                        <div className="font-medium text-secondary">Baseline</div>
                        <div className="text-xs text-muted">Any liquid stock, sampled every 20th session</div>
                      </td>
                      <td className="num">{base.entries.toLocaleString("en-IN")}</td>
                      {SHOWN.map((h) => (
                        <td key={`e${h}`} className="num text-muted">—</td>
                      ))}
                      {SHOWN.flatMap((h) => {
                        const s = stat(base, h);
                        return [
                          <td key={`a${h}`} className="num">{pct(s?.mean)}</td>,
                          <td key={`m${h}`} className="num">{pct(s?.median)}</td>,
                          <td key={`w${h}`} className="num">{s?.win_pct != null ? `${s.win_pct.toFixed(0)}%` : "—"}</td>,
                        ];
                      })}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
          <p className="mt-2 max-w-4xl text-xs text-muted">{data.methodology}</p>
        </>
      )}
      {combos && combos.combos.length > 0 && <Combinations data={combos} />}
    </AppShell>
  );
}
