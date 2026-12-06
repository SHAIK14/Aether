"use client";

import { PageIntro } from "@/components/ui/PageIntro";
import { useEffect, useState } from "react";
import { BreadthChart } from "@/components/market/BreadthChart";
import { AppShell } from "@/components/shell/AppShell";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { Feedback, SegmentedControl, StatBlock, Surface } from "@/components/ui/primitives";
import { api, type InternalsResponse } from "@/lib/api";

type Uni = "nifty50" | "nifty500" | "niftybank" | "all";

const UNIS: { id: Uni; label: string }[] = [
  { id: "nifty50", label: "50" },
  { id: "nifty500", label: "500" },
  { id: "niftybank", label: "Bank" },
  { id: "all", label: "All EQ" },
];

const WINDOWS = [63, 126, 252] as const;

export default function BreadthPage() {
  const [uni, setUni] = useState<Uni>("nifty500");
  const [sessions, setSessions] = useState<number>(126);
  const [data, setData] = useState<InternalsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void api
      .internals({ universe: uni, sessions })
      .then((r) => {
        if (!live) return;
        setData(r);
        setError(null);
      })
      .catch(() => {
        if (!live) return;
        setData(null);
        setError("Could not load internals. Is the API up?");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [uni, sessions]);

  const t = data?.today;
  const sma200 = data?.ma_lines.find((l) => l.id === "sma200");

  return (
    <AppShell dense>
      <div className="flex flex-col gap-2">
        <PageIntro>
          How many stocks are rising vs falling. When the index rises but fewer
          stocks join in, the rally is narrow and weaker.
        </PageIntro>
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="text-sm font-semibold">Market breadth</h1>
          <SegmentedControl label="Breadth universe">
            {UNIS.map((u) => {
              const on = uni === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setUni(u.id)}
                  className={on ? "is-nav-active" : ""}
                  aria-pressed={on}
                >
                  {u.label}
                </button>
              );
            })}
          </SegmentedControl>
          <SegmentedControl label="History window">
            {WINDOWS.map((w) => {
              const on = sessions === w;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => setSessions(w)}
                  className={on ? "is-nav-active font-data" : "font-data"}
                  aria-pressed={on}
                >
                  {w}d
                </button>
              );
            })}
          </SegmentedControl>
          <span className="ml-auto font-data text-xs text-muted">
            {data?.asof ?? "—"}
            {data ? ` · ${data.universe_n.toLocaleString("en-IN")}` : ""}
          </span>
        </header>

        {error && <Feedback tone="error">{error}</Feedback>}
        {loading && !data && <DeskLoader label="Counting advances" />}

        {t && (
          <Surface className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-4 lg:grid-cols-7">
            <StatBlock label="Adv" value={String(t.adv)} />
            <StatBlock label="Dec" value={String(t.dec)} />
            <StatBlock label="Unc" value={String(t.unc)} />
            <StatBlock label="A/D" value={t.ratio ?? "—"} />
            <StatBlock label="Net" value={`${t.net > 0 ? "+" : ""}${t.net}`} tone={t.net >= 0 ? "up" : "down"} />
            <StatBlock label="NH" value={String(t.nh)} tone="up" />
            <StatBlock label="NL" value={String(t.nl)} tone="down" />
          </Surface>
        )}

        <section className="ui-surface overflow-hidden">
          {data?.series.length ? (
            <BreadthChart series={data.series} />
          ) : (
            !loading && <p className="px-3 py-6 text-[12px] text-muted">No series. Ingest EOD + Nifty members.</p>
          )}
        </section>

        {data && data.ma_lines.length > 0 && (
          <section className="ui-surface overflow-hidden">
            <div className="flex flex-wrap items-baseline gap-2 border-b border-border px-3 py-1.5">
              <h2 className="text-xs font-semibold text-secondary">Confirmation</h2>
              <span className="text-[12px] font-semibold">{data.ma_read}</span>
              <span className="font-data text-xs text-muted">
                {uni === "all" ? "All EQ" : "Nifty 500"} · % above own MA
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 p-3 sm:grid-cols-4">
              {data.ma_lines.map((ln) => {
                const n = ln.pct != null ? parseFloat(ln.pct) : 0;
                // Threshold bands carry a word as well as a colour (never colour alone).
                const band =
                  ln.pct == null
                    ? { fill: "var(--track)", word: "" }
                    : n >= 70
                      ? { fill: "var(--up)", word: "Strong" }
                      : n >= 50
                        ? { fill: "var(--text-secondary)", word: "Healthy" }
                        : n >= 30
                          ? { fill: "var(--text-muted)", word: "Weak" }
                          : { fill: "var(--down)", word: "Broken" };
                const fill = band.fill;
                return (
                  <div key={ln.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-secondary">{ln.label}</span>
                      <span className="font-data text-[12px] font-semibold">{ln.pct != null ? `${ln.pct}%` : "—"}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-track">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, n))}%`, background: fill }} />
                    </div>
                    <div className="mt-1 flex justify-between font-data text-xs text-muted">
                      <span>
                        {ln.above}/{ln.total}
                      </span>
                      <span className={n >= 70 ? "text-up" : n < 30 && ln.pct != null ? "text-down" : ""}>{band.word}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            {sma200 && (
              <p className="border-t border-border px-3 py-2 text-xs text-muted">
                SMA200 is the regime read. A/D line + NH/NL are the internals. Index can rise on a thin tape.
              </p>
            )}
          </section>
        )}

        <p className="text-xs text-muted">
          Advancers close above the prior close. The A/D line is the running total of advancers minus decliners. New highs and lows use a 252-session window.
        </p>
      </div>
    </AppShell>
  );
}
