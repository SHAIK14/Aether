"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ExploreTabs } from "@/components/explore/ExploreTabs";
import { DeskLoader, DeskLoaderBlock } from "@/components/ui/DeskLoader";
import { api, type ExploreView, type IndustrySummary, type SectorSummary, type StockRow } from "@/lib/api";
import { StockLink } from "@/components/stock/StockLink";
import { ListActions } from "@/components/ui/ListActions";
import { changeClass, fmtPct, fmtPrice } from "@/lib/format";
import { deskParam } from "@/lib/deskQuery";

export default function ExplorePage() {
  const [view, setView] = useState<ExploreView>("nse");
  const [sectors, setSectors] = useState<SectorSummary[]>([]);
  const [industries, setIndustries] = useState<IndustrySummary[]>([]);
  const [stocks, setStocks] = useState<StockRow[]>([]);
  const [selectedSector, setSelectedSector] = useState<string | null>(null);
  const [selectedIndustry, setSelectedIndustry] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingIndustries, setLoadingIndustries] = useState(false);
  const [loadingStocks, setLoadingStocks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stocksRef = useRef<HTMLDivElement>(null);

  const mappedTotal = sectors.reduce((sum, s) => sum + s.total, 0);

  const resetDrill = () => {
    setSelectedSector(null);
    setSelectedIndustry(null);
    setIndustries([]);
    setStocks([]);
  };

  const loadSectors = useCallback(async (nextView: ExploreView) => {
    const res = await api.sectors({ view: nextView });
    setSectors(res.sectors);
    return res.sectors;
  }, []);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        setError(null);
        resetDrill();
        const list = await loadSectors(view);
        // Open on the largest sector instead of two empty "click on the left" panels.
        const want = deskParam("sector") ?? list[0]?.sector ?? null;
        if (want) {
          setSelectedSector(want);
          setLoadingIndustries(true);
          try {
            const res = await api.industries(want, { view });
            setIndustries(res.industries);
            const ind = deskParam("industry");
            if (ind) {
              setSelectedIndustry(ind);
              setLoadingStocks(true);
              const sts = await api.stocks(want, ind, { view });
              setStocks(sts.stocks);
              setLoadingStocks(false);
            }
          } catch {
            setIndustries([]);
          } finally {
            setLoadingIndustries(false);
          }
        }
      } catch {
        setError("Couldn’t load sectors. Check that the Aether API is running, then reload the page.");
      } finally {
        setLoading(false);
      }
    })();
  }, [view, loadSectors]);

  const onSectorClick = async (sector: string) => {
    setSelectedSector(sector);
    setSelectedIndustry(null);
    setIndustries([]);
    setStocks([]);
    setLoadingIndustries(true);
    setError(null);
    try {
      const res = await api.industries(sector, { view });
      setIndustries(res.industries);
    } catch {
      setError("Failed to load industries.");
      setIndustries([]);
    } finally {
      setLoadingIndustries(false);
    }
  };

  const onIndustryClick = async (industry: string) => {
    if (!selectedSector) return;
    setSelectedIndustry(industry);
    setLoadingStocks(true);
    setError(null);
    try {
      const res = await api.stocks(selectedSector, industry, { view });
      setStocks(res.stocks);
      requestAnimationFrame(() => {
        stocksRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    } catch {
      setError(`Failed to load stocks for ${industry}.`);
      setStocks([]);
    } finally {
      setLoadingStocks(false);
    }
  };

  if (error && !sectors.length) {
    return (
      <AppShell>
        <ExploreTabs />
        <div className="ui-feedback p-12 text-center">
          <p className="text-secondary">{error}</p>
        </div>
      </AppShell>
    );
  }

  const viewLabel =
    view === "nse" ? "22 NSE sectors" : "58 industry groups";

  return (
    <AppShell>
      <ExploreTabs />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-secondary">
          Sector → industry → stock · {viewLabel}
          <span className="ml-2">· {mappedTotal.toLocaleString("en-IN")} NSE symbols</span>
        </p>
        <div className="ui-segmented text-sm">
          <button
            type="button"
            onClick={() => setView("nse")}
            className={`rounded px-3 py-1.5 font-medium ${
              view === "nse" ? "is-selected-slab" : "text-secondary hover:bg-hover"
            }`}
          >
            NSE · 22
          </button>
          <button
            type="button"
            onClick={() => setView("screener")}
            className={`rounded px-3 py-1.5 font-medium ${
              view === "screener" ? "is-selected-slab" : "text-secondary hover:bg-hover"
            }`}
          >
            Fine · 58
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-down/30 bg-down/5 px-4 py-2 text-sm text-down">
          {error}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-1 text-sm">
        <button
          type="button"
          onClick={resetDrill}
          className={`rounded px-2.5 py-1 font-medium ${!selectedSector ? "is-selected-slab" : "text-secondary hover:bg-hover"}`}
        >
          All Sectors
        </button>
        {selectedSector && (
          <>
            <span className="text-secondary">/</span>
            <button
              type="button"
              onClick={() => {
                setSelectedIndustry(null);
                setStocks([]);
              }}
              className={`rounded px-2.5 py-1 font-medium ${!selectedIndustry ? "is-selected-slab" : "text-secondary hover:bg-hover"}`}
            >
              {selectedSector}
            </button>
          </>
        )}
        {selectedIndustry && (
          <>
            <span className="text-secondary">/</span>
            <span className="is-selected-slab rounded px-2.5 py-1 font-medium">
              {selectedIndustry} ({stocks.length})
            </span>
          </>
        )}
      </div>

      {loading ? (
        <DeskLoaderBlock label="Loading drill" className="min-h-[24rem]" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title={`Sectors (${sectors.length})`}>
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Sector</th>
                  <th className="num">Ind.</th>
                  <th className="num">Stocks</th>
                </tr>
              </thead>
              <tbody>
                {sectors.map((s) => (
                  <tr
                    key={s.sector}
                    className={selectedSector === s.sector ? "selected" : ""}
                    onClick={() => onSectorClick(s.sector)}
                  >
                    <td className="w-full max-w-0 truncate font-medium text-primary" title={s.sector}>{s.sector}</td>
                    <td className="num font-data text-secondary">{s.industry_count}</td>
                    <td className="num font-data text-secondary">{s.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>

          <Panel title={selectedSector ? `Industries (${industries.length})` : "Select a sector"}>
            {!selectedSector ? (
              <EmptyHint>Click a sector on the left</EmptyHint>
            ) : loadingIndustries ? (
              <EmptyHint>
                <DeskLoader label="Industries" variant="inline" />
              </EmptyHint>
            ) : industries.length === 0 ? (
              <EmptyHint>No industries in this sector</EmptyHint>
            ) : (
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Industry</th>
                    <th className="num">Stocks</th>
                  </tr>
                </thead>
                <tbody>
                  {industries.map((i) => (
                    <tr
                      key={i.industry}
                      className={selectedIndustry === i.industry ? "selected" : ""}
                      onClick={() => onIndustryClick(i.industry)}
                    >
                      <td className="w-full max-w-0 truncate font-medium text-primary" title={i.industry}>{i.industry}</td>
                      <td className="num font-data font-semibold text-primary">{i.stock_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <div ref={stocksRef}>
            <Panel
              title={
                selectedIndustry
                  ? `Stocks · ${selectedIndustry} (${loadingStocks ? "…" : stocks.length})`
                  : "Select an industry"
              }
              actions={
                selectedIndustry && stocks.length > 0 ? (
                  <ListActions
                    name={selectedIndustry}
                    items={stocks.map((x) => ({
                      symbol: x.symbol,
                      line: x.name ?? undefined,
                    }))}
                  />
                ) : undefined
              }
            >
              {!selectedIndustry ? (
                <EmptyHint>Click an industry in the middle</EmptyHint>
              ) : loadingStocks ? (
                <EmptyHint>
                  <DeskLoader label="Stocks" variant="inline" />
                </EmptyHint>
              ) : stocks.length === 0 ? (
                <EmptyHint>No stocks found for this industry</EmptyHint>
              ) : (
                <table className="desk-table">
                  <thead>
                    <tr>
                      <th className="num">#</th>
                      <th>Symbol</th>
                      <th>Company</th>
                      <th className="num">Close</th>
                      <th className="num">Chg%</th>
                      <th className="num">vs 52W</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stocks.map((s, idx) => (
                      <tr key={s.symbol} style={{ cursor: "default" }}>
                        <td className="num font-data text-muted">{idx + 1}</td>
                        <td className="font-data text-base font-bold text-primary">
                          <StockLink symbol={s.symbol} />
                        </td>
                        <td className="w-full max-w-0 truncate text-sm text-secondary" title={s.name}>{s.name}</td>
                        <td className="num font-data text-primary">
                          {s.close != null ? fmtPrice(s.close) : "—"}
                        </td>
                        <td
                          className={`num font-data ${
                            s.change_pct != null ? changeClass(s.change_pct) : "text-muted"
                          }`}
                        >
                          {s.change_pct != null ? fmtPct(s.change_pct) : "—"}
                        </td>
                        <td className="num font-data text-secondary">
                          {s.pct_from_52w_high != null ? fmtPct(s.pct_from_52w_high) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function Panel({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="ui-surface overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-hover px-4 py-2.5">
        <h2 className="text-sm font-semibold text-primary">{title}</h2>
        {actions}
      </div>
      <div className="overflow-y-auto lg:max-h-[calc(100vh-220px)]">{children}</div>
    </div>
  );
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-48 items-center justify-center p-6 text-center text-sm text-secondary">
      {children}
    </div>
  );
}
