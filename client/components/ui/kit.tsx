"use client";

/** Aether's shared building blocks for the redesigned screens (market, today, results,
 * IPOs, stock drawer). One look everywhere:
 *  - cards use a shadow ring, not a border; groups are separated by space first;
 *  - type comes from the scale in globals.css (t-title, t-heading, t-body, t-caption…);
 *  - green / red only for signed changes; state words use neutral or accent pills;
 *  - every number that changes uses tabular digits. */

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { ListActions, type ListItem } from "@/components/ui/ListActions";
import { StockLink } from "@/components/stock/StockLink";

function cx(...v: Array<string | false | null | undefined>) {
  return v.filter(Boolean).join(" ");
}

export type Tone = "up" | "down" | "neutral" | "accent" | "warn";

const PILL: Record<Tone, string> = {
  up: "bg-up-soft text-up",
  down: "bg-down-soft text-down",
  neutral: "bg-hover text-secondary",
  accent: "bg-accent-soft text-accent",
  warn: "bg-hover text-warning",
};

const TEXT: Record<Tone, string> = {
  up: "text-up",
  down: "text-down",
  neutral: "text-secondary",
  accent: "text-accent",
  warn: "text-warning",
};

/** Sign of a number as a tone: positive green, negative red, zero neutral. */
export function signTone(n: number | null | undefined): Tone {
  if (n == null || !Number.isFinite(n) || n === 0) return "neutral";
  return n > 0 ? "up" : "down";
}

export function signed(n: number | null | undefined, digits = 1, unit = ""): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${abs}${unit}`;
}

export function Card({ children, className, interactive, as: Tag = "section" }: { children: ReactNode; className?: string; interactive?: boolean; as?: "section" | "div" | "article" }) {
  return (
    <Tag className={cx("kit-card", className)} data-interactive={interactive || undefined}>
      {children}
    </Tag>
  );
}

/** Section title, one plain line on what it shows, and optional actions on the trailing edge. */
export function SectionHead({ title, hint, actions, level = 2 }: { title: ReactNode; hint?: ReactNode; actions?: ReactNode; level?: 2 | 3 }) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <H className={level === 2 ? "t-title text-primary" : "t-heading text-primary"}>{title}</H>
        {hint && <p className="t-caption mt-1 max-w-[72ch]">{hint}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Pill({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex h-6 items-center whitespace-nowrap rounded-md px-2 text-[12px] font-semibold", PILL[tone])}>
      {children}
    </span>
  );
}

/** A headline number with its state word and how it changed. */
export function Stat({
  label,
  value,
  state,
  change,
  sub,
  size = "lg",
}: {
  label?: ReactNode;
  value: ReactNode;
  state?: { text: string; tone: Tone };
  change?: { text: string; tone: Tone };
  sub?: ReactNode;
  size?: "lg" | "md";
}) {
  return (
    <div className="min-w-0">
      {label && <div className="t-eyebrow mb-1.5">{label}</div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cx("num text-primary", size === "lg" ? "t-display" : "text-[20px] font-[650] leading-tight tracking-[-0.01em]")}>{value}</span>
        {state && <Pill tone={state.tone}>{state.text}</Pill>}
        {change && <span className={cx("num text-[13px] font-semibold", TEXT[change.tone])}>{change.text}</span>}
      </div>
      {sub && <div className="t-caption mt-1">{sub}</div>}
    </div>
  );
}

/** Small line chart, no axes. `baseline` draws a faint dashed reference line (e.g. 0 or 50%). */
export function Spark({
  values,
  width = 120,
  height = 32,
  tone,
  baseline,
  label,
}: {
  values: (number | null)[];
  width?: number;
  height?: number;
  tone?: Tone;
  baseline?: number;
  label?: string;
}) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null && Number.isFinite(p[1]));
  if (pts.length < 2) return <span className="inline-block" style={{ width, height }} aria-hidden />;
  const ys = pts.map((p) => p[1]).concat(baseline != null ? [baseline] : []);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const n = values.length - 1 || 1;
  const x = (i: number) => (i / n) * (width - 2) + 1;
  const y = (v: number) => height - 2 - ((v - lo) / (hi - lo || 1)) * (height - 4);
  const d = pts.map(([i, v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const t = tone ?? signTone(pts[pts.length - 1][1] - pts[0][1]);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={TEXT[t]}>
      {baseline != null && <line x1={0} x2={width} y1={y(baseline)} y2={y(baseline)} stroke="var(--border-strong)" strokeDasharray="2 3" strokeWidth={1} />}
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export type Segment = { key: string; label: string; value: number; color: string; detail?: ReactNode; href?: string; onClick?: () => void };

/** One bar split into parts (e.g. stages, result grades). Each part is focusable and shows
 * its own detail card on hover / focus; clicking opens its list when href / onClick is set. */
export function StackedBar({ segments, height = 28, showCounts = true, unit = "stocks" }: { segments: Segment[]; height?: number; showCounts?: boolean; unit?: string }) {
  const total = segments.reduce((a, s) => a + Math.max(0, s.value), 0) || 1;
  const [hover, setHover] = useState<string | null>(null);
  const id = useId();
  return (
    <div className="relative">
      <div className="flex w-full gap-[2px] overflow-hidden rounded-lg" style={{ height }} onMouseLeave={() => setHover(null)}>
        {segments.map((s) => {
          const pct = (Math.max(0, s.value) / total) * 100;
          if (pct <= 0) return null;
          const dim = hover != null && hover !== s.key;
          const body = (
            <span className="num whitespace-nowrap px-2 text-[12px] font-semibold text-white" aria-hidden>
              {showCounts && pct > 9 ? s.value.toLocaleString("en-IN") : ""}
            </span>
          );
          const common = {
            style: { width: `${pct}%`, background: s.color, opacity: dim ? 0.45 : 1 },
            className: "flex h-full min-w-[3px] items-center justify-center transition-opacity duration-150 focus-visible:relative focus-visible:z-10",
            onMouseEnter: () => setHover(s.key),
            onFocus: () => setHover(s.key),
            onBlur: () => setHover(null),
            "aria-label": `${s.label}: ${s.value.toLocaleString("en-IN")} ${unit}, ${pct.toFixed(1)}%`,
            "aria-describedby": hover === s.key ? `${id}-tip` : undefined,
          };
          return s.href ? (
            <Link key={s.key} href={s.href} {...common}>
              {body}
            </Link>
          ) : (
            <button key={s.key} type="button" onClick={s.onClick} {...common} tabIndex={0}>
              {body}
            </button>
          );
        })}
      </div>
      {hover &&
        (() => {
          const s = segments.find((x) => x.key === hover);
          if (!s?.detail) return null;
          return (
            <div id={`${id}-tip`} role="tooltip" className="kit-card pointer-events-none absolute bottom-[calc(100%+8px)] left-0 z-30 min-w-52 p-3 shadow-[var(--shadow-popover)]">
              <div className="t-label mb-1.5 text-primary">{s.label}</div>
              {s.detail}
            </div>
          );
        })()}
    </div>
  );
}

/** Label / value rows for tooltips and detail cards. */
export function KeyValues({ rows }: { rows: { k: ReactNode; v: ReactNode; tone?: Tone }[] }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[13px]">
      {rows.map((r, i) => (
        <div key={i} className="contents">
          <dt className="text-secondary">{r.k}</dt>
          <dd className={cx("num text-right font-semibold", r.tone ? TEXT[r.tone] : "text-primary")}>{r.v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Underlined tabs. Keyboard: ←/→ move between tabs (roving focus). */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (id: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-6 overflow-x-auto" style={{ boxShadow: "inset 0 -1px 0 var(--border)" }}>
      {tabs.map((t, i) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              const next = tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
              onChange(next.id);
              (e.currentTarget.parentElement?.children[tabs.indexOf(next)] as HTMLElement | undefined)?.focus();
            }}
            className={cx(
              "t-label relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors duration-150",
              on ? "text-primary" : "text-muted hover:text-primary",
            )}
          >
            {t.label}
            {t.count != null && <span className="num text-[12px] font-medium text-muted">{t.count.toLocaleString("en-IN")}</span>}
            {on && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-accent" aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}

export type StockRow = { symbol: string; name?: string | null; value?: ReactNode; valueTone?: Tone; extra?: ReactNode; line?: string };

/** A titled list of stocks: name under the symbol, one key value, one extra (e.g. RS),
 * and the list actions (open all in chart, copy) plus "See all". */
export function StockListCard({ title, hint, rows, seeAll, onSeeAll, total, listName, empty = "None today." }: { title: string; hint?: string; rows: StockRow[]; seeAll?: string; onSeeAll?: () => void; total?: number; listName?: string; empty?: string }) {
  const items: ListItem[] = rows.map((r) => ({ symbol: r.symbol, line: r.line }));
  return (
    <Card className="flex min-w-0 flex-col p-4">
      <div className="min-w-0">
        <h3 className="t-heading text-primary">{title}</h3>
        {hint && <p className="t-caption mt-0.5">{hint}</p>}
      </div>
      {rows.length === 0 ? (
        <p className="t-caption mt-4">{empty}</p>
      ) : (
        <ul className="mt-3 flex flex-col">
          {rows.map((r) => (
            <li key={r.symbol} className="flex min-w-0 items-center gap-3 py-1.5">
              <div className="min-w-0 flex-1">
                <StockLink symbol={r.symbol} className="text-[13px] font-semibold text-primary hover:underline" />
                {r.name && <div className="truncate text-[12px] text-muted" title={r.name}>{r.name}</div>}
              </div>
              {r.value != null && <span className={cx("num shrink-0 text-[13px] font-semibold", r.valueTone ? TEXT[r.valueTone] : "text-primary")}>{r.value}</span>}
              {r.extra != null && <span className="num w-14 shrink-0 text-right text-[12px] text-muted">{r.extra}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
        {seeAll ? (
          <Link href={seeAll} className="t-label text-accent hover:underline">
            See all{total != null ? ` ${total.toLocaleString("en-IN")}` : ""} →
          </Link>
        ) : onSeeAll && total != null && total > rows.length ? (
          <button type="button" onClick={onSeeAll} className="t-label text-accent hover:underline">
            See all {total.toLocaleString("en-IN")} →
          </button>
        ) : (
          <span />
        )}
        {rows.length > 0 && <ListActions name={listName ?? title} items={items} />}
      </div>
    </Card>
  );
}

/** Small segmented switch (20D / 50D / 200D, 1M / 3M / 1Y). */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T; onChange: (id: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-hover p-0.5">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className={cx("num h-7 rounded-md px-2.5 text-[12px] font-semibold transition-colors duration-150", on ? "bg-surface text-primary shadow-[var(--shadow-border)]" : "text-muted hover:text-primary")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
