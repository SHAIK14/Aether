/** Aether's lists for the chart's list column (after Watchlists):
 *  Hotlists  today's action lists, the tested shortlist, IPOs at new highs / basing
 *  Scans     your saved screens and the built-in presets (run on demand)
 *  Indices   every index we track
 *  Groups    industries ranked by how they moved, strongest first
 * Every item loads its symbols only when picked. */

import type { ListSourceGroup, ListSourceItem } from "@/chart-engine/workspace/ListSources";
import { api } from "@/lib/api";
import type { ScanGroup } from "@/lib/scanAtoms";
import { PRESETS } from "@/lib/scanPresets";
import { listScans } from "@/lib/scanStore";

async function runScan(groups: ScanGroup[]): Promise<string[]> {
  const r = await api.scanRun({ groups: groups.map((g) => ({ mode: g.mode, clauses: g.clauses.map((c) => ({ id: c.id, value: c.value })) })), limit: 500 });
  return r.rows.map((x) => x.symbol);
}

export function aetherListSources(): ListSourceGroup[] {
  return [
    {
      id: "hot",
      label: "Hotlists",
      async items() {
        const [today, shortlist, ipos] = await Promise.all([api.marketToday().catch(() => null), api.shortlist().catch(() => null), api.ipos(365).catch(() => null)]);
        const out: ListSourceItem[] = [];
        for (const l of today?.lists ?? []) {
          out.push({ id: `today:${l.key}`, name: l.title, hint: l.hint, count: l.count, symbols: () => api.marketTodayList(l.key).then((r) => r.rows.map((x) => x.symbol)) });
        }
        if (shortlist) {
          const all = [...shortlist.ready, ...shortlist.moving, ...shortlist.late].map((x) => x.symbol);
          out.push({ id: "shortlist", name: "Today's shortlist", hint: "Leaders near their highs, ranked by the tested setup", count: all.length, symbols: async () => all });
        }
        if (ipos) {
          const hi = ipos.rows.filter((r) => r.state === "New high").map((r) => r.symbol);
          const base = ipos.rows.filter((r) => r.state === "Basing").map((r) => r.symbol);
          out.push({ id: "ipo:high", name: "IPOs at a new high", hint: "Listed in the last year, at their highest close since listing", count: hi.length, symbols: async () => hi });
          out.push({ id: "ipo:base", name: "IPOs basing", hint: "Listed in the last year, forming their first base", count: base.length, symbols: async () => base });
        }
        return out;
      },
    },
    {
      id: "scans",
      label: "Scans",
      async items() {
        const saved = listScans().items.map(
          (x): ListSourceItem => ({ id: `scan:${x.id}`, name: x.name, hint: "Your saved scan", symbols: () => runScan(x.groups) }),
        );
        const presets = PRESETS.map((p): ListSourceItem => ({ id: p.id, name: p.name, hint: `${p.folder}: ${p.note}`, symbols: () => runScan(p.groups()) }));
        return [...saved, ...presets];
      },
    },
    {
      id: "indices",
      label: "Indices",
      async items() {
        const r = await api.indexUniverses();
        return r.universes.map((u): ListSourceItem => ({ id: `idx:${u.code}`, name: u.name, count: u.members, symbols: () => api.indexMembers(u.code).then((m) => m.members.map((x) => x.symbol)) }));
      },
    },
    {
      id: "groups",
      label: "Groups",
      async items() {
        const r = await api.groupRank({ limit: 80, leaders: 0 });
        return r.groups.map(
          (g): ListSourceItem => ({
            id: `grp:${g.industry}`,
            name: `${g.rank}. ${g.industry}`,
            hint: `${g.sector ?? ""} · median ${parseFloat(g.median_return_pct ?? "0").toFixed(1)}% over the window`,
            count: g.stock_count,
            symbols: () => runScan([{ id: "g", mode: "all", clauses: [{ id: "industry_eq", value: g.industry, uid: "u" }] }]),
          }),
        );
      },
    },
  ];
}
