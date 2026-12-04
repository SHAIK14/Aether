"use client";

/** The news engine's page (docs/NEWS_ENGINE.md): the live feed of stories, one per
 * real-world happening, sized and scored; a story's sources, reaction and base rate;
 * what is coming; sector clusters; what each kind of event has done before; source
 * health; and alert settings. Built from the news engine UI kit (client/news-engine). */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { createAetherNewsFeed } from "@/lib/newsEngine/aetherNewsFeed";
import { useAdminSession } from "@/lib/useAdminSession";
import {
  BaseRateTable,
  CalendarList,
  ClusterList,
  Empty,
  EventRow,
  HealthView,
  StoryView,
  newsTheme as v,
  type BaseRate,
  type CalendarItem,
  type Cluster,
  type Health,
  type NewsEvent,
} from "@/news-engine";

type Tab = "feed" | "rates" | "health" | "alerts";
const GROUPS: [string, string][] = [
  ["earnings", "Earnings"],
  ["business", "Business"],
  ["corporate", "Corporate"],
  ["ownership", "Ownership"],
  ["credit", "Credit"],
  ["legal", "Legal"],
  ["guidance", "Calls"],
  ["people", "People"],
  ["market", "Market"],
  ["sector", "Sector / policy"],
];
const PAGE = 100;
const REFRESH_MS = 15_000;
const SUBS_KEY = "news.subscriptions";

interface Sub {
  id: string;
  name: string;
  active: boolean;
  push: boolean;
  min_priority: number;
  watchlists?: boolean;
  symbols?: string[] | null;
  groups?: string[] | null;
}

const btn = (on: boolean) => ({
  height: 28,
  padding: "0 10px",
  borderRadius: 7,
  border: `1px solid ${v.border}`,
  background: on ? v.hover : "transparent",
  color: "inherit",
  cursor: "pointer",
  fontSize: 12.5,
  fontWeight: on ? 650 : 500,
});

export default function NewsPage() {
  const feed = useMemo(() => createAetherNewsFeed(), []);
  const { getToken } = useAdminSession();
  const [tab, setTab] = useState<Tab>("feed");
  const [events, setEvents] = useState<NewsEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [minP, setMinP] = useState(40);
  const [groups, setGroups] = useState<string[]>([]);
  const [symbol, setSymbol] = useState("");
  const [watchOnly, setWatchOnly] = useState(false);
  const [watch, setWatch] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [calendar, setCalendar] = useState<CalendarItem[]>([]);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [side, setSide] = useState<"coming" | "clusters">("coming");
  const [rates, setRates] = useState<BaseRate[] | null>(null);
  const [rateType, setRateType] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const newest = useRef<string | null>(null);

  const store = useCallback(
    async (key: string, value?: unknown) => {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(`/api/v1/me/store/${encodeURIComponent(key)}`, {
        method: value === undefined ? "GET" : "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: value === undefined ? undefined : JSON.stringify({ value }),
        cache: "no-store",
      });
      if (!res.ok) return null;
      return value === undefined ? ((await res.json()) as { value: unknown }).value : true;
    },
    [getToken]
  );

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const s = q.get("story");
    if (s) setOpen(s);
    const sym = q.get("symbol");
    if (sym) setSymbol(sym.toUpperCase());
  }, []);

  useEffect(() => {
    store("chart.watchlists").then((lists) => {
      const syms = ((lists as { symbols?: string[] }[] | null) ?? []).flatMap((w) => w.symbols ?? []);
      setWatch([...new Set(syms)]);
    });
  }, [store]);

  const symbols = useMemo(() => (symbol.trim() ? [symbol.trim().toUpperCase()] : watchOnly ? watch : undefined), [symbol, watchOnly, watch]);

  const load = useCallback(
    async (before?: string) => {
      try {
        const rows = await feed.feed({ minPriority: minP, groups, symbols, limit: PAGE, before });
        setEvents((old) => (before ? [...old, ...rows] : rows));
        if (!before) newest.current = rows[0]?.published_at ?? null;
        setErr(null);
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [feed, minP, groups, symbols]
  );

  useEffect(() => {
    if (tab !== "feed") return;
    setLoading(true);
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load, tab]);

  useEffect(() => {
    const today = new Date();
    const to = new Date(today.getTime() + 14 * 86400_000);
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    feed.calendar({ from: ymd(today), to: ymd(to), symbols: watchOnly && watch.length ? watch : undefined }).then(setCalendar).catch(() => setCalendar([]));
    feed.clusters(10).then(setClusters).catch(() => setClusters([]));
  }, [feed, watchOnly, watch]);

  useEffect(() => {
    if (tab === "rates") feed.baseRates({ type: rateType ?? undefined, size: rateType ? undefined : "*", cap: rateType ? undefined : "*", dir: rateType ? undefined : "*", window: rateType ? undefined : "*", minN: rateType ? 0 : 20 }).then((r) => setRates(rateType ? r : [...r].sort((a, b) => (b.stats.h20?.mean ?? 0) - (a.stats.h20?.mean ?? 0))));
    if (tab === "health") feed.health().then(setHealth);
  }, [feed, tab, rateType]);

  const openSymbol = (s: string) => window.open(`/chart?symbol=${encodeURIComponent(s)}`, "_blank");

  return (
    <AppShell dense>
      <div style={{ display: "grid", gap: 12, padding: "12px 0", color: v.text }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <h1 style={{ fontSize: 18, fontWeight: 700, margin: "0 10px 0 0" }}>News engine</h1>
          {(["feed", "rates", "health", "alerts"] as Tab[]).map((k) => (
            <button key={k} type="button" style={btn(tab === k)} onClick={() => setTab(k)}>
              {k === "feed" ? "Live feed" : k === "rates" ? "What events do" : k === "health" ? "Sources" : "Alerts"}
            </button>
          ))}
        </div>

        {tab === "feed" && (
          <>
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: 12 }}>
              <input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                placeholder="Symbol"
                style={{ height: 28, width: 110, padding: "0 8px", borderRadius: 7, border: `1px solid ${v.border}`, background: "transparent", color: "inherit" }}
              />
              <button type="button" style={btn(watchOnly)} onClick={() => setWatchOnly((x) => !x)} disabled={!watch.length} title={watch.length ? `${watch.length} symbols` : "No watchlists"}>
                My watchlists
              </button>
              <label style={{ display: "flex", gap: 6, alignItems: "center", color: v.muted }}>
                Priority ≥ <b style={{ color: v.text, width: 20 }}>{minP}</b>
                <input type="range" min={0} max={90} step={5} value={minP} onChange={(e) => setMinP(Number(e.target.value))} />
              </label>
              <span style={{ width: 8 }} />
              {GROUPS.map(([g, label]) => (
                <button key={g} type="button" style={{ ...btn(groups.includes(g)), height: 24, fontSize: 11.5 }} onClick={() => setGroups((x) => (x.includes(g) ? x.filter((y) => y !== g) : [...x, g]))}>
                  {label}
                </button>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.5fr) minmax(320px, 1fr)", gap: 12, alignItems: "start" }}>
              <div style={{ border: `1px solid ${v.border}`, borderRadius: 10, overflow: "hidden", background: v.panel }}>
                {err && <div style={{ padding: 10, color: v.down }}>{err}</div>}
                {loading && !events.length ? (
                  <Empty>Loading…</Empty>
                ) : events.length ? (
                  <>
                    {events.map((e) => (
                      <EventRow key={e.id} e={e} selected={open === e.story_id} onSelect={(x) => setOpen(x.story_id)} onSymbol={openSymbol} />
                    ))}
                    {events.length >= PAGE && (
                      <button type="button" style={{ ...btn(false), margin: 10 }} onClick={() => void load(events[events.length - 1].published_at)}>
                        Older
                      </button>
                    )}
                  </>
                ) : (
                  <Empty>No stories match.</Empty>
                )}
              </div>
              <div style={{ position: "sticky", top: 70, display: "grid", gap: 12, maxHeight: "calc(100vh - 90px)", overflow: "auto" }}>
                {open ? (
                  <div style={{ border: `1px solid ${v.border}`, borderRadius: 10, background: v.panel }}>
                    <div style={{ display: "flex", padding: "8px 10px 0" }}>
                      <span style={{ flex: 1 }} />
                      <button type="button" onClick={() => setOpen(null)} style={{ border: 0, background: "transparent", color: v.muted, cursor: "pointer" }}>
                        Close ✕
                      </button>
                    </div>
                    <StoryView feed={feed} storyId={open} onSymbol={openSymbol} />
                  </div>
                ) : null}
                <div style={{ border: `1px solid ${v.border}`, borderRadius: 10, background: v.panel, padding: 10, display: "grid", gap: 10 }}>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" style={btn(side === "coming")} onClick={() => setSide("coming")}>
                      Coming up
                    </button>
                    <button type="button" style={btn(side === "clusters")} onClick={() => setSide("clusters")}>
                      Sector clusters{clusters.length ? ` (${clusters.length})` : ""}
                    </button>
                  </div>
                  {side === "coming" ? <CalendarList items={calendar.slice(0, 120)} onSymbol={openSymbol} /> : <ClusterList items={clusters} onSymbol={openSymbol} />}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === "rates" && (
          <div style={{ border: `1px solid ${v.border}`, borderRadius: 10, background: v.panel, padding: 4 }}>
            <div style={{ padding: 8, display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
              {rateType ? (
                <>
                  <button type="button" style={btn(false)} onClick={() => setRateType(null)}>
                    ← All event types
                  </button>
                  <span style={{ color: v.muted }}>By size, market cap, direction and filing time</span>
                </>
              ) : (
                <span style={{ color: v.muted }}>Which catalysts actually move prices. Click a row for its detail.</span>
              )}
            </div>
            {rates ? <BaseRateTable rows={rates} onPick={rateType ? undefined : (r) => setRateType(r.type)} /> : <Empty>Loading…</Empty>}
          </div>
        )}

        {tab === "health" && <div style={{ border: `1px solid ${v.border}`, borderRadius: 10, background: v.panel, padding: 12 }}>{health ? <HealthView data={health} /> : <Empty>Loading…</Empty>}</div>}

        {tab === "alerts" && <AlertSettings store={store} />}
      </div>
    </AppShell>
  );
}

function AlertSettings({ store }: { store: (key: string, value?: unknown) => Promise<unknown> }) {
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    store(SUBS_KEY).then((x) =>
      setSubs(
        (x as Sub[] | null) ?? [
          { id: "default", name: "My watchlists", active: true, push: true, min_priority: 55, watchlists: true },
          { id: "market", name: "Big stories, any stock", active: true, push: true, min_priority: 70 },
        ]
      )
    );
  }, [store]);
  if (!subs) return <Empty>Loading… (sign in to set alerts)</Empty>;
  const set = (i: number, patch: Partial<Sub>) => setSubs(subs.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const save = async () => setSaved((await store(SUBS_KEY, subs)) ? "Saved" : "Could not save (signed in?)");
  return (
    <div style={{ border: `1px solid ${v.border}`, borderRadius: 10, background: v.panel, padding: 12, display: "grid", gap: 12, fontSize: 12.5 }}>
      <div style={{ color: v.muted }}>
        One alert per story, not per source. If a filing later confirms a headline, you get one short update. Alerts land in the chart&apos;s Alerts log and as a push to your devices (turn push on in the chart&apos;s Alerts tab). A daily digest comes at 6:30 pm.
      </div>
      {subs.map((s, i) => (
        <div key={s.id} style={{ display: "grid", gap: 8, padding: 10, border: `1px solid ${v.border}`, borderRadius: 8 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <input value={s.name} onChange={(e) => set(i, { name: e.target.value })} style={{ height: 26, padding: "0 8px", borderRadius: 6, border: `1px solid ${v.border}`, background: "transparent", color: "inherit", fontWeight: 600 }} />
            <label>
              <input type="checkbox" checked={s.active} onChange={(e) => set(i, { active: e.target.checked })} /> on
            </label>
            <label>
              <input type="checkbox" checked={s.push} onChange={(e) => set(i, { push: e.target.checked })} /> push
            </label>
            <label>
              <input type="checkbox" checked={!!s.watchlists} onChange={(e) => set(i, { watchlists: e.target.checked })} /> my watchlists
            </label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              priority ≥ <b>{s.min_priority}</b>
              <input type="range" min={0} max={90} step={5} value={s.min_priority} onChange={(e) => set(i, { min_priority: Number(e.target.value) })} />
            </label>
            <span style={{ flex: 1 }} />
            <button type="button" style={btn(false)} onClick={() => setSubs(subs.filter((_, k) => k !== i))}>
              Remove
            </button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ color: v.muted }}>Also these symbols:</span>
            <input
              value={(s.symbols ?? []).join(", ")}
              onChange={(e) => set(i, { symbols: e.target.value.split(/[,\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean) })}
              placeholder="HAL, BEL"
              style={{ flex: 1, minWidth: 160, height: 26, padding: "0 8px", borderRadius: 6, border: `1px solid ${v.border}`, background: "transparent", color: "inherit" }}
            />
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ color: v.muted, marginRight: 4 }}>Only these kinds (none = all):</span>
            {GROUPS.map(([g, label]) => {
              const on = (s.groups ?? []).includes(g);
              return (
                <button key={g} type="button" style={{ ...btn(on), height: 22, fontSize: 11 }} onClick={() => set(i, { groups: on ? (s.groups ?? []).filter((x) => x !== g) : [...(s.groups ?? []), g] })}>
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button type="button" style={btn(false)} onClick={() => setSubs([...subs, { id: `s${Date.now().toString(36)}`, name: "New alert", active: true, push: true, min_priority: 60, symbols: [] }])}>
          + Add
        </button>
        <button type="button" style={{ ...btn(true), background: v.accent, color: "#fff", border: 0 }} onClick={() => void save()}>
          Save
        </button>
        {saved && <span style={{ color: v.muted }}>{saved}</span>}
      </div>
    </div>
  );
}
