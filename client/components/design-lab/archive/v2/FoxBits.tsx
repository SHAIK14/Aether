"use client";

import type { FoxTheme } from "./foxTheme";

export function Spark({
  up,
  t,
  width = 78,
  height = 24,
}: {
  up: boolean;
  t: FoxTheme;
  width?: number;
  height?: number;
}) {
  const color = up ? t.up : t.down;
  const d = up
    ? `M1 ${height - 4} C ${width * 0.2} ${height * 0.7}, ${width * 0.35} ${height * 0.9}, ${width * 0.5} ${height * 0.45} S ${width * 0.8} ${height * 0.2}, ${width - 1} 4`
    : `M1 6 C ${width * 0.25} ${height * 0.15}, ${width * 0.4} ${height * 0.55}, ${width * 0.55} ${height * 0.4} S ${width * 0.8} ${height * 0.85}, ${width - 1} ${height - 3}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden>
      <path d={d} stroke={color} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function LineChart({
  points,
  height = 160,
  stroke,
  fill = true,
}: {
  points: number[];
  height?: number;
  stroke: string;
  fill?: boolean;
}) {
  const w = 520;
  const pad = 8;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = pad + (1 - (p - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ");
  const area = `${line} L${coords[coords.length - 1][0]} ${height} L${coords[0][0]} ${height} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="h-full w-full" preserveAspectRatio="none">
      {fill && <path d={area} fill={stroke} opacity={0.12} />}
      <path d={line} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function fmtPct(n: number, digits = 1) {
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(digits)}%`;
}

export function Mono({
  children,
  className = "",
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span className={className} style={{ fontFamily: "var(--font-fox-mono), ui-monospace, monospace", fontVariantNumeric: "tabular-nums", ...style }}>
      {children}
    </span>
  );
}
