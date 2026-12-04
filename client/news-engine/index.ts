/** News engine UI kit (docs/NEWS_ENGINE.md §14). Like the chart engine's workspace
 * parts: plain components that take a NewsFeed plug or plain data, usable on any
 * page or outside Aether. Theme through --ne-* CSS variables (falls back to the chart
 * engine's --ce-* ones). */

export type * from "./types";
export { EventRow } from "./EventRow";
export { StoryView } from "./StoryView";
export { BaseRateTable, CalendarList, ClusterList, EarningsCockpit, HealthView, PromiseTable } from "./Panels";
export { Chip, Empty, Priority, Section, SOURCE, ago, pct, tone, v as newsTheme, when } from "./ui";
