"use client";

import { useEffect, useMemo } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { SegmentedControl } from "@/components/ui/primitives";
import {
  STANDARD_LABEL,
  ensureShariahStatuses,
  setShariahSettings,
  useShariah,
  type ShariahStandard,
} from "@/lib/shariah";

const STANDARDS: ShariahStandard[] = ["tasis", "aaoifi"];

const RULES: Record<ShariahStandard, { source: string; href: string; rules: string[] }> = {
  tasis: {
    source: "NSE Indices — methodology of the Nifty Shariah indices (screened by TASIS)",
    href: "https://www.niftyindices.com/Methodology/Method_Nifty_Shariah_Indices.pdf",
    rules: [
      "Interest-based debt ≤ 25% of total assets",
      "Interest income + 7.5% of interest-based investments ≤ 3% of total income",
      "Receivables + cash and bank balances ≤ 90% of total assets",
    ],
  },
  aaoifi: {
    source: "AAOIFI Shariah Standard No. 21",
    href: "https://aaoifi.com/shariaa-standards/?lang=en",
    rules: [
      "Interest-bearing debt < 30% of market capitalisation",
      "Cash + interest-bearing securities < 30% of market capitalisation",
      "Interest income < 5% of total income",
    ],
  },
};

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors ${on ? "bg-accent" : "bg-track"}`}
    >
      <span className={`h-4 w-4 rounded-full bg-surface shadow-sm transition-transform ${on ? "translate-x-[20px]" : ""}`} />
    </button>
  );
}

function Row({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 border-t border-border py-3 first:border-t-0">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-primary">{title}</div>
        <p className="mt-0.5 text-xs text-muted">{note}</p>
      </div>
      {children}
    </div>
  );
}

export default function SettingsPage() {
  const { settings, statuses } = useShariah();

  useEffect(() => {
    ensureShariahStatuses();
  }, []);

  const counts = useMemo(() => {
    const idx = settings.standard === "aaoifi" ? 1 : 0;
    const out = { c: 0, d: 0, n: 0 };
    for (const pair of Object.values(statuses ?? {})) {
      const code = pair[idx] as keyof typeof out;
      if (code in out) out[code] += 1;
    }
    return out;
  }, [statuses, settings.standard]);

  const active = RULES[settings.standard];

  return (
    <AppShell dense>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
        <h1 className="text-lg font-semibold tracking-tight">Settings</h1>

        <section className="ui-surface px-4 py-2">
          <h2 className="pt-2 text-xs font-semibold text-secondary">Shariah filter</h2>
          <Row
            title="Show only Shariah-compliant stocks"
            note="Scans return only stocks that pass. Everywhere else, stocks that fail are struck through."
          >
            <Switch on={settings.enabled} label="Shariah filter" onChange={(v) => setShariahSettings({ enabled: v })} />
          </Row>
          <Row title="Standard" note="Both are always shown on a stock's page; this picks the one the filter uses.">
            <SegmentedControl label="Shariah standard">
              {STANDARDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={settings.standard === id ? "is-nav-active" : ""}
                  aria-pressed={settings.standard === id}
                  onClick={() => setShariahSettings({ standard: id })}
                >
                  {id === "tasis" ? "Nifty Shariah" : "AAOIFI"}
                </button>
              ))}
            </SegmentedControl>
          </Row>
          <Row
            title="Allow doubtful stocks"
            note="Doubtful means the business is ambiguous or a number needed for a rule is missing. Off keeps the filter strict."
          >
            <Switch
              on={settings.includeDoubtful}
              label="Allow doubtful stocks"
              onChange={(v) => setShariahSettings({ includeDoubtful: v })}
            />
          </Row>
        </section>

        <section className="ui-surface px-4 py-3">
          <h2 className="text-xs font-semibold text-secondary">{STANDARD_LABEL[settings.standard]}</h2>
          {statuses && (
            <p className="mt-1 font-data text-[13px] tabular-nums">
              <span className="text-up">{counts.c} compliant</span>
              <span className="text-muted"> · {counts.d} doubtful · </span>
              <span className="text-down">{counts.n} non-compliant</span>
            </p>
          )}
          <ul className="mt-2 list-disc space-y-1 pl-4 text-[13px] text-secondary">
            {active.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            Business screen (both standards): conventional finance, insurance, alcohol, tobacco, entertainment,
            hotels and gambling are excluded. Ratios use the latest annual statement and current market cap.
          </p>
          <a href={active.href} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-medium text-accent hover:underline">
            {active.source}
          </a>
          <p className="mt-2 text-xs text-muted">This is a screening aid built from company filings, not a religious ruling.</p>
        </section>
      </div>
    </AppShell>
  );
}
