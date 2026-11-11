"use client";

import { useMemo, useState } from "react";
import type { TaxonomyMacro, TaxonomySector } from "@/lib/api";

// Category palette only — never --up/--down, which mean gain/loss everywhere else.
// Ten distinct hues, so the 12 macro groups repeat at most twice.
const MACRO_COLORS = Array.from({ length: 10 }, (_, i) => `var(--cat-${i + 1})`);

type FlatSector = TaxonomySector & { macro: string; color: string; index: number };

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const a = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function arcPath(cx: number, cy: number, rInner: number, rOuter: number, a0: number, a1: number) {
  const large = a1 - a0 > 180 ? 1 : 0;
  const p0o = polar(cx, cy, rOuter, a0);
  const p1o = polar(cx, cy, rOuter, a1);
  const p1i = polar(cx, cy, rInner, a1);
  const p0i = polar(cx, cy, rInner, a0);
  return [
    `M ${p0o.x} ${p0o.y}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${p1o.x} ${p1o.y}`,
    `L ${p1i.x} ${p1i.y}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${p0i.x} ${p0i.y}`,
    "Z",
  ].join(" ");
}

export function TaxonomyMaze({
  tree,
  selected,
  onSelect,
}: {
  tree: TaxonomyMacro[];
  selected: string | null;
  onSelect: (sector: string | null) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);

  const sectors = useMemo(() => {
    const out: FlatSector[] = [];
    let index = 0;
    tree.forEach((macro, i) => {
      const color = MACRO_COLORS[i % MACRO_COLORS.length];
      for (const s of macro.sectors) {
        out.push({ ...s, macro: macro.name, color, index: index++ });
      }
    });
    return out;
  }, [tree]);

  const size = 420;
  const cx = size / 2;
  const cy = size / 2;
  const rOuter = 168;
  const rInner = 88;
  const gap = 1.2;
  const slice = 360 / Math.max(sectors.length, 1);

  const focusName = hover ?? selected;
  const focus = sectors.find((s) => s.name === focusName) ?? null;

  return (
    <div className="ui-surface">
      <div className="grid items-center gap-2 sm:grid-cols-[minmax(0,420px)_1fr]">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="mx-auto block h-auto w-full max-w-[420px]"
          role="img"
          aria-label="NSE sector donut"
        >
          {sectors.map((s) => {
            const a0 = s.index * slice + gap / 2;
            const a1 = (s.index + 1) * slice - gap / 2;
            const isOn = s.name === focusName;
            const dim = focusName != null && !isOn;
            return (
              <path
                key={s.name}
                d={arcPath(cx, cy, rInner, isOn ? rOuter + 8 : rOuter, a0, a1)}
                fill={s.color}
                fillOpacity={dim ? 0.22 : isOn ? 1 : 0.85}
                className="cursor-pointer transition-[fill-opacity] duration-150"
                role="button"
                tabIndex={0}
                aria-label={`${s.name}, ${s.macro}, ${s.basic_count} industries`}
                onMouseEnter={() => setHover(s.name)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onSelect(selected === s.name ? null : s.name)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(selected === s.name ? null : s.name);
                  }
                }}
              >
                <title>
                  {s.name} · {s.macro} · {s.basic_count} industries
                </title>
              </path>
            );
          })}
          <circle cx={cx} cy={cy} r={rInner - 2} fill="var(--bg-surface)" />
          <text
            x={cx}
            y={cy - (focus ? 10 : 2)}
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize={focus ? 12 : 14}
            fontWeight={700}
            fontFamily="var(--font-body), system-ui, sans-serif"
          >
            {focus ? shortCenter(focus.name) : "Pick a sector"}
          </text>
          {focus && (
            <text
              x={cx}
              y={cy + 14}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize={11}
              fontFamily="var(--font-data), monospace"
            >
              {focus.basic_count} basics · {focus.industries.length} mid
            </text>
          )}
        </svg>

        <div className="border-t border-border p-4 sm:border-t-0 sm:border-l">
          <p className="mb-3 text-xs font-medium text-secondary">
            Macros (color groups)
          </p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {tree.map((macro, i) => (
              <li key={macro.code} className="flex items-start gap-2 text-sm">
                <span
                  className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: MACRO_COLORS[i % MACRO_COLORS.length] }}
                />
                <span>
                  <span className="font-medium text-primary">{macro.name}</span>
                  <span className="ml-1 text-muted">· {macro.sectors.length}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-secondary">
            Pick a wedge or a sector in the list to see its industries.
          </p>
        </div>
      </div>
    </div>
  );
}

function shortCenter(name: string) {
  if (name.length <= 26) return name;
  return `${name.slice(0, 24)}…`;
}

export function sectorColorMap(tree: TaxonomyMacro[]): Map<string, string> {
  const map = new Map<string, string>();
  tree.forEach((macro, i) => {
    const color = MACRO_COLORS[i % MACRO_COLORS.length];
    for (const s of macro.sectors) map.set(s.name, color);
  });
  return map;
}
