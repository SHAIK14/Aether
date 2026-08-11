"use client";

import { useState } from "react";
import Link from "next/link";
import { foxDark, foxLight, type ThemeMode } from "./foxTheme";
import { OverviewMock } from "./OverviewMock";
import { IndustryGainersMock } from "./IndustryGainersMock";
import { SectoralMock } from "./SectoralMock";
import { ConceptIdeas } from "./ConceptIdeas";
import { FoxAetherDashboard as SavedV1 } from "./archive/FoxAetherDashboard.v1";

type Screen = "ideas" | "overview" | "industries" | "sectoral" | "saved-v1";

const SCREENS: { id: Screen; label: string }[] = [
  { id: "ideas", label: "Ideas" },
  { id: "overview", label: "Overview" },
  { id: "industries", label: "Industry gainers" },
  { id: "sectoral", label: "Sectoral" },
  { id: "saved-v1", label: "Saved v1" },
];

export function DesignLabApp() {
  const [mode, setMode] = useState<ThemeMode>("light");
  const [screen, setScreen] = useState<Screen>("ideas");
  const t = mode === "light" ? foxLight : foxDark;

  if (screen === "saved-v1") {
    return (
      <div>
        <div
          className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[12px]"
          style={{ background: "#1a1428", color: "#f3f0fa", borderColor: "#322a45" }}
        >
          <span>Archived sidebar mock — read-only. Do not edit archive files.</span>
          <button
            type="button"
            className="rounded-md px-3 py-1.5 font-semibold text-white"
            style={{ background: "#8b5cff" }}
            onClick={() => setScreen("industries")}
          >
            Back to v2 lab
          </button>
        </div>
        <SavedV1 />
      </div>
    );
  }

  return (
    <div
      className="min-h-screen"
      style={{
        background: t.pageOuter,
        color: t.ink,
        fontFamily: "var(--font-fox), system-ui, sans-serif",
      }}
    >
      <div className="mx-auto max-w-[1280px] px-3 py-4 md:px-6 md:py-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: t.muted }}>
          <Link href="/industries" className="font-medium hover:underline" style={{ color: t.purple }}>
            ← Live app
          </Link>
          <span>Design lab v2 · top nav · Outfit + Plex Mono · light/dark</span>
        </div>

        <div
          className="overflow-hidden rounded-[14px]"
          style={{ background: t.page, boxShadow: t.softShadow }}
        >
          {/* Top nav */}
          <header
            className="flex flex-wrap items-center gap-3 px-4 py-3 md:gap-5 md:px-5"
            style={{ background: t.surface, borderBottom: `1px solid ${t.border}` }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[13px] font-bold text-white"
                style={{ background: t.purple }}
              >
                Æ
              </span>
              <span className="text-[17px] font-semibold tracking-tight">Aether</span>
            </div>

            <nav className="flex min-w-0 flex-1 flex-wrap gap-1">
              {SCREENS.filter((s) => s.id !== "saved-v1").map((s) => {
                const on = screen === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setScreen(s.id)}
                    className="rounded-lg px-3 py-1.5 text-[13px] font-semibold transition"
                    style={{
                      background: on ? t.navActive : "transparent",
                      color: on ? t.navActiveText : t.muted,
                    }}
                  >
                    {s.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScreen("saved-v1")}
                className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
                style={{ color: t.muted, border: `1px solid ${t.border}` }}
              >
                Saved v1
              </button>
              <div className="flex rounded-lg p-0.5" style={{ background: t.page, border: `1px solid ${t.border}` }}>
                {(["light", "dark"] as ThemeMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className="rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize"
                    style={{
                      background: mode === m ? t.purple : "transparent",
                      color: mode === m ? "#fff" : t.muted,
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </header>

          <main className="p-4 md:p-5">
            {screen === "ideas" && <ConceptIdeas t={t} />}
            {screen === "overview" && <OverviewMock t={t} />}
            {screen === "industries" && <IndustryGainersMock t={t} />}
            {screen === "sectoral" && <SectoralMock t={t} />}
          </main>
        </div>

        <p className="mt-4 text-center text-[11px]" style={{ color: t.muted }}>
          Colors locked to Fox family · Industry + Sectoral rebuilt to Overview grammar · archive untouched
        </p>
      </div>
    </div>
  );
}
