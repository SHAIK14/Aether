"use client";

/** One story in a feed: time, stock, type, the one-line summary, priority, size, how
 * many sources, whether a filing confirms it, and what this kind of event usually does. */

import type { NewsEvent } from "./types";
import { Chip, Priority, pct, tone, v, when } from "./ui";

export function EventRow({ e, onSelect, onSymbol, selected, compact }: { e: NewsEvent; onSelect?: (e: NewsEvent) => void; onSymbol?: (s: string) => void; selected?: boolean; compact?: boolean }) {
  const confirmed = e.story?.confirmed ?? e.confirmed;
  const sources = e.story?.sources?.length ?? 1;
  const br = e.base_rate?.stats?.h20;
  const text = e.story?.title || e.line;
  const body = e.symbol && text.startsWith(`${e.symbol} · `) ? text.slice(e.symbol.length + 3) : text;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect?.(e)}
      onKeyDown={(k) => k.key === "Enter" && onSelect?.(e)}
      style={{
        display: "grid",
        gridTemplateColumns: compact ? "44px 1fr 26px" : "54px 92px 1fr 28px",
        gap: 8,
        alignItems: "start",
        padding: "7px 10px",
        borderBottom: `1px solid ${v.border}`,
        background: selected ? v.hover : "transparent",
        cursor: onSelect ? "pointer" : "default",
        fontSize: 12,
        color: v.text,
        borderLeft: `3px solid ${tone(e.direction)}`,
      }}
    >
      <span style={{ color: v.muted, fontSize: 11, fontVariantNumeric: "tabular-nums", paddingTop: 1 }}>{when(e.published_at)}</span>
      {!compact && (
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {e.symbol ? (
            <b
              style={{ color: v.strong, cursor: onSymbol ? "pointer" : undefined }}
              onClick={(ev) => {
                if (!onSymbol || !e.symbol) return;
                ev.stopPropagation();
                onSymbol(e.symbol);
              }}
            >
              {e.symbol}
            </b>
          ) : (
            <span style={{ color: v.muted }}>{e.entity.replace("sector:", "")}</span>
          )}
        </span>
      )}
      <div style={{ display: "grid", gap: 3, minWidth: 0 }}>
        <div style={{ lineHeight: 1.35 }}>
          {compact && e.symbol ? <b style={{ marginRight: 6 }}>{e.symbol}</b> : null}
          {body}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <Chip color={tone(e.direction)}>
            {e.mark} {e.type_label}
          </Chip>
          {e.size_tier && <Chip title={`${e.size_pct}% of ${e.size_base === "sales" ? "yearly sales" : "market cap"}`}>{e.size_tier}</Chip>}
          {sources > 1 && <Chip title={e.story.sources.join(", ")}>{sources} sources</Chip>}
          {!confirmed && <Chip color={v.warn} title="Only news so far; no exchange filing yet">unconfirmed</Chip>}
          {e.reaction?.ar1 != null && (
            <Chip color={tone(e.reaction.ar1)} title="Day 1 against the market">
              d1 {pct(e.reaction.ar1)}
            </Chip>
          )}
          {br?.n ? (
            <Chip color={tone(br.mean)} title={e.base_rate?.text}>
              usually {pct(br.mean)} in 20d · n={br.n}
            </Chip>
          ) : null}
        </div>
      </div>
      <Priority p={e.priority} />
    </div>
  );
}
