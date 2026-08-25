"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { InternalsStrip } from "@/components/market/InternalsStrip";
import { AppShell } from "@/components/shell/AppShell";
import { ChartGrid } from "@/components/charts/ChartGrid";
import { IconCandles, IconTable } from "@/components/charts/LayoutIcons";
import { DeskLoader } from "@/components/ui/DeskLoader";
import { StockLink } from "@/components/stock/StockLink";
import { DeskActions } from "@/components/ui/DeskActions";
import { api, type IndexMember, type IndexTapeRow } from "@/lib/api";
import { deskParam } from "@/lib/deskQuery";
import { downloadCsv } from "@/lib/exportDesk";
import { changeClass, fmtPct, fmtPrice, fmtVolume } from "@/lib/format";

type Kind = "all" | "broad" | "sectoral" | "thematic";
type WindowKey = "1d" | "1w" | "1m" | "3m" | "6m" | "ytd";

const KINDS: { id: Kind; label: string }[] = [
  { id: "broad", label: "Broad" },
  { id: "sectoral", label: "Sectoral" },
  { id: "thematic", label: "Thematic" },
  { id: "all", label: "All" },
];

const WINDOW_FIELD: Record<WindowKey, keyof IndexTapeRow> = {
  "1d": "change_pct",
  "1w": "chg_1w",
  "1m": "chg_1m",
  "3m": "chg_3m",
  "6m": "chg_6m",
  ytd: "chg_ytd",
};

type SortKey = keyof IndexTapeRow;

export default function IndicesPage() {
  const [kind, setKind] = useState<Kind>("broad");
  const [window, setWindow] = useState<WindowKey>("1d");
  const [rows, setRows] = useState<IndexTapeRow[]>([]);
  const [asof, setAsof] = useState<string | null>(null);
  const [selected, setSelected] = useState<IndexTapeRow | null>(null);
  const [members, setMembers] = useState<IndexMember[]>([]);
  const [memberView, setMemberView] = useState<"table" | "charts">("table");
  const [sortKey, setSortKey] = useState<SortKey>("change_pct");
  const [sortDir, setSortDir] = useState<1 | -1>(-1);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async (k = kind, w = window) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.indices({ kind: k, window: w });
      setRows(res.rows);
      setAsof(res.asof);
      setSelected((prev) => {
        const want = deskParam("code");
        if (want) {
          const hit = res.rows.find((r) => r.code === want);
          if (hit) return hit;
        }
        if (!prev) return res.rows[0] ?? null;
        return res.rows.find((r) => r.code === prev.code) ?? res.rows[0] ?? null;
      });
    } catch {
      setError("No index tape yet. Sync from NSE (button) or run ingest_nse_indices.py.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [kind, window]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!selected?.members) {
      setMembers([]);
      return;
    }
    let live = true;
    void api.indexMembers(selected.code).then((r) => {
      if (live) setMembers(r.members);
    }).catch(() => {
      if (live) setMembers([]);
    });
    return () => {
      live = false;
    };
  }, [selected?.code, selected?.members]);

  const chg = (r: IndexTapeRow) => r[WINDOW_FIELD[window]] as string | null;

  const leaders = useMemo(() => rows.filter((r) => num(chg(r)) != null).slice(0, 6), [rows, window]);

  const sortedRows = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const af = av == null ? -Infinity : typeof av === "number" ? av : parseFloat(String(av));
      const bf = bv == null ? -Infinity : typeof bv === "number" ? bv : parseFloat(String(bv));
      return (Number.isFinite(af) ? af : -Infinity) < (Number.isFinite(bf) ? bf : -Infinity)
        ? -sortDir
        : sortDir;
    });
    return copy;
  }, [rows, sortKey, sortDir]);

  function sortBy(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortKey(key);
      setSortDir(-1);
    }
  }

  const th = (label: string, key: SortKey) => (
    <th className="num cursor-pointer select-none" onClick={() => sortBy(key)}>
      {label}
      {sortKey === key ? (sortDir === 1 ? " ↑" : " ↓") : ""}
    </th>
  );

  return (
    <AppShell dense>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface px-2 py-1.5 text-[12px]">
          <span className="px-1 text-[10px] font-semibold uppercase text-muted">Indices</span>
          <div className="flex rounded-md border border-border p-0.5">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => {
                  setKind(k.id);
                  void load(k.id, window);
                }}
                className={`rounded px-2.5 py-0.5 text-[11px] font-semibold ${
                  kind === k.id ? "is-selected-slab" : ""
                }`}
                style={kind === k.id ? undefined : { color: "var(--text-secondary)" }}
              >
                {k.label}
              </button>
            ))}
          </div>
          <div className="flex rounded-md border border-border p-0.5">
            {(["1d", "1w", "1m", "3m", "6m", "ytd"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  setWindow(w);
                  void load(kind, w);
                }}
                className={`rounded px-2 py-0.5 font-data text-[11px] font-semibold uppercase ${
                  window === w ? "is-selected-slab" : ""
                }`}
                style={window === w ? undefined : { color: "var(--text-secondary)" }}
              >
                {w}
              </button>
            ))}
          </div>
          <span className="font-data text-[11px] text-muted">
            {loading ? "…" : `${rows.length} · ${asof ?? "—"}`}
          </span>
          <button
            type="button"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              setFlash(null);
              try {
                const r = await api.indicesIngest({ days: 30 });
                setFlash(`Synced ${r.sessions} sessions · ${r.closes} closes · ${r.members} members`);
                await load();
              } catch {
                setFlash("Sync failed — NSE archive busy?");
              } finally {
                setSyncing(false);
              }
            }}
            className="ml-auto rounded-md border border-border px-2 py-1 text-[11px] font-semibold hover:border-primary hover:text-primary disabled:opacity-40"
          >
            {syncing ? "Syncing…" : "Sync NSE"}
          </button>
        </div>

        {error && <p className="rounded-md border border-border px-3 py-2 text-sm text-down">{error}</p>}
        {flash && <p className="font-data text-[11px] text-secondary">{flash}</p>}

        {loading && !rows.length ? (
          <DeskLoader label="Loading indices" />
        ) : (
          <>
        <InternalsStrip compact />

        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-6">
          {leaders.map((r, i) => (
            <button
              key={r.code}
              type="button"
              onClick={() => setSelected(r)}
              className={`rounded-lg border border-border bg-surface px-3 py-2 text-left ${
                selected?.code === r.code ? "is-selected-slab border-transparent" : ""
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[11px] font-semibold">{r.name}</span>
                <span className="font-data text-[10px] text-muted">#{i + 1}</span>
              </div>
              <div className={`font-data text-lg font-semibold ${changeClass(chg(r))}`}>{fmtPct(chg(r))}</div>
              <div className="font-data text-[11px] text-muted">{fmtPrice(r.close)}</div>
            </button>
          ))}
        </div>

        <div className="grid min-h-0 gap-2 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="h-[calc(100vh-var(--header-h)-220px)] min-h-[320px] overflow-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Index</th>
                    {th("Close", "close")}
                    {th("1D", "change_pct")}
                    {th("1W", "chg_1w")}
                    {th("1M", "chg_1m")}
                    {th("3M", "chg_3m")}
                    {th("6M", "chg_6m")}
                    {th("YTD", "chg_ytd")}
                    {th("Volume", "volume")}
                    {th("Turnover (Cr)", "turnover_cr")}
                    {th("PE", "pe")}
                    {th("PB", "pb")}
                    {th("Constituents", "members")}
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map((r, i) => (
                    <tr
                      key={r.code}
                      onClick={() => setSelected(r)}
                      className="cursor-pointer"
                      style={selected?.code === r.code ? { background: "var(--hover)" } : undefined}
                    >
                      <td className="font-data text-muted">{i + 1}</td>
                      <td>
                        <div className="font-semibold">{r.name}</div>
                        <div className="text-[10px] uppercase text-muted">{r.kind}</div>
                      </td>
                      <td className="num font-data">{fmtPrice(r.close)}</td>
                      <td className={`num font-data ${changeClass(r.change_pct)}`}>{fmtPct(r.change_pct)}</td>
                      <td className={`num font-data ${changeClass(r.chg_1w)}`}>{fmtPct(r.chg_1w)}</td>
                      <td className={`num font-data ${changeClass(r.chg_1m)}`}>{fmtPct(r.chg_1m)}</td>
                      <td className={`num font-data ${changeClass(r.chg_3m)}`}>{fmtPct(r.chg_3m)}</td>
                      <td className={`num font-data ${changeClass(r.chg_6m)}`}>{fmtPct(r.chg_6m)}</td>
                      <td className={`num font-data ${changeClass(r.chg_ytd)}`}>{fmtPct(r.chg_ytd)}</td>
                      <td className="num font-data text-muted">
                        {r.volume != null ? fmtVolume(r.volume) : "—"}
                      </td>
                      <td className="num font-data text-muted">
                        {r.turnover_cr != null ? Number(r.turnover_cr).toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "—"}
                      </td>
                      <td className="num font-data text-secondary">{r.pe ?? "—"}</td>
                      <td className="num font-data text-secondary">{r.pb ?? "—"}</td>
                      <td className="num font-data">{r.members || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
              <div>
                <h2 className="text-[12px] font-semibold">{selected?.name ?? "Members"}</h2>
                <p className="text-[10px] text-muted">
                  {selected?.members ? `${members.length} in universe` : "No constituent file for this index"}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex overflow-hidden rounded-md border border-border">
                  <button
                    type="button"
                    title="Table"
                    onClick={() => setMemberView("table")}
                    className={`flex items-center justify-center px-2 py-1 ${memberView === "table" ? "is-selected-slab" : ""}`}
                    style={memberView === "table" ? undefined : { color: "var(--text-secondary)" }}
                  >
                    <IconTable />
                  </button>
                  <button
                    type="button"
                    title="Charts"
                    onClick={() => setMemberView("charts")}
                    className={`flex items-center justify-center px-2 py-1 ${memberView === "charts" ? "is-selected-slab" : ""}`}
                    style={memberView === "charts" ? undefined : { color: "var(--text-secondary)" }}
                  >
                    <IconCandles />
                  </button>
                </div>
                <DeskActions
                  dense
                  symbols={members.map((m) => m.symbol)}
                  onExport={() =>
                    downloadCsv(
                      `aether-${(selected?.code ?? "index").toLowerCase()}`,
                      ["symbol", "name", "rs", "1d", "sector"],
                      members.map((m) => [m.symbol, m.name, m.rs_rating, m.change_pct, m.sector])
                    )
                  }
                />
              </div>
            </div>
            {memberView === "charts" ? (
              <div className="h-[calc(100vh-var(--header-h)-260px)] min-h-[280px]">
                <ChartGrid items={members.map((m) => ({ symbol: m.symbol, label: m.rs_rating != null ? `RS ${m.rs_rating}` : undefined }))} />
              </div>
            ) : (
              <div className="h-[calc(100vh-var(--header-h)-260px)] min-h-[280px] overflow-auto">
                <table className="desk-table">
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th className="num">RS</th>
                      <th className="num">1D</th>
                      <th>Sector</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m) => (
                      <tr key={m.symbol}>
                        <td>
                          <StockLink symbol={m.symbol} />
                          <div className="max-w-[160px] truncate text-[10px] text-muted">{m.name}</div>
                        </td>
                        <td className="num font-data">{m.rs_rating ?? "—"}</td>
                        <td className={`num font-data ${changeClass(m.change_pct)}`}>{fmtPct(m.change_pct)}</td>
                        <td className="text-[11px] text-muted">{m.sector ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

function num(v: string | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}
