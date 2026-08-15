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
import { downloadCsv } from "@/lib/exportDesk";
import { changeClass, fmtPct, fmtPrice } from "@/lib/format";

type Kind = "all" | "broad" | "sectoral" | "thematic";
type WindowKey = "1d" | "1w" | "1m";

const KINDS: { id: Kind; label: string }[] = [
  { id: "broad", label: "Broad" },
  { id: "sectoral", label: "Sectoral" },
  { id: "thematic", label: "Thematic" },
  { id: "all", label: "All" },
];

export default function IndicesPage() {
  const [kind, setKind] = useState<Kind>("broad");
  const [window, setWindow] = useState<WindowKey>("1d");
  const [rows, setRows] = useState<IndexTapeRow[]>([]);
  const [asof, setAsof] = useState<string | null>(null);
  const [selected, setSelected] = useState<IndexTapeRow | null>(null);
  const [members, setMembers] = useState<IndexMember[]>([]);
  const [memberView, setMemberView] = useState<"table" | "charts">("table");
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

  const chg = (r: IndexTapeRow) =>
    window === "1w" ? r.chg_1w : window === "1m" ? r.chg_1m : r.change_pct;

  const leaders = useMemo(() => rows.filter((r) => num(chg(r)) != null).slice(0, 6), [rows, window]);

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
            {(["1d", "1w", "1m"] as const).map((w) => (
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
              className="rounded-lg border border-border bg-surface px-3 py-2 text-left"
              style={selected?.code === r.code ? { borderColor: "var(--accent-ink)" } : undefined}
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
                    <th className="num">Close</th>
                    <th className="num">1D</th>
                    <th className="num">1W</th>
                    <th className="num">1M</th>
                    <th className="num">PE</th>
                    <th className="num">Names</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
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
                      <td className="num font-data text-muted">{r.pe ?? "—"}</td>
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
                    className="flex items-center justify-center px-2 py-1"
                    style={{
                      background: memberView === "table" ? "var(--accent)" : "transparent",
                      color: memberView === "table" ? "var(--accent-ink)" : "var(--text-secondary)",
                    }}
                  >
                    <IconTable />
                  </button>
                  <button
                    type="button"
                    title="Charts"
                    onClick={() => setMemberView("charts")}
                    className="flex items-center justify-center px-2 py-1"
                    style={{
                      background: memberView === "charts" ? "var(--accent)" : "transparent",
                      color: memberView === "charts" ? "var(--accent-ink)" : "var(--text-secondary)",
                    }}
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
