"use client";

import { useState } from "react";
import Link from "next/link";
import { foxDark, foxLight, type ThemeMode } from "./foxTheme";
import { OverviewMock } from "./OverviewMock";
import { IndustryGainersMock } from "./IndustryGainersMock";
import { SectoralMock } from "./SectoralMock";
import { ConceptIdeas } from "./ConceptIdeas";
import { RuvexContrastLab } from "./RuvexContrastLab";
import { DenseDeskV3 } from "./DenseDeskV3";
import { DenseDashboardV3 } from "./DenseDashboardV3";
import { FoxAetherDashboard as SavedV1 } from "./archive/FoxAetherDashboard.v1";

type Screen =
  | "v3-dash"
  | "v3-desk"
  | "contrast"
  | "ideas"
  | "overview"
  | "industries"
  | "sectoral"
  | "saved-v1";

export function DesignLabApp() {
  const [mode, setMode] = useState<ThemeMode>("light");
  const [screen, setScreen] = useState<Screen>("v3-dash");
  const t = mode === "light" ? foxLight : foxDark;

  if (screen === "v3-dash" || screen === "v3-desk") {
    return (
      <div>
        <div
          className="sticky top-0 z-40 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[11px]"
          style={{ background: "#0a0a0a", color: "#9a9a96", borderColor: "#2a2a2a" }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <strong style={{ color: "#d6ff00" }}>v3</strong>
            <button
              type="button"
              onClick={() => setScreen("v3-dash")}
              className="rounded-full px-2.5 py-1 font-semibold"
              style={{
                background: screen === "v3-dash" ? "#d6ff00" : "transparent",
                color: screen === "v3-dash" ? "#121212" : "#9a9a96",
                border: screen === "v3-dash" ? "none" : "1px solid #2a2a2a",
              }}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setScreen("v3-desk")}
              className="rounded-full px-2.5 py-1 font-semibold"
              style={{
                background: screen === "v3-desk" ? "#d6ff00" : "transparent",
                color: screen === "v3-desk" ? "#121212" : "#9a9a96",
                border: screen === "v3-desk" ? "none" : "1px solid #2a2a2a",
              }}
            >
              Desk
            </button>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-full border px-3 py-1 font-medium"
              style={{ borderColor: "#2a2a2a", color: "#f5f5f2" }}
              onClick={() => setScreen("contrast")}
            >
              v2 Contrast
            </button>
            <button
              type="button"
              className="rounded-full border px-3 py-1 font-medium"
              style={{ borderColor: "#2a2a2a", color: "#f5f5f2" }}
              onClick={() => setScreen("ideas")}
            >
              Fox lab
            </button>
            <Link href="/industries" className="rounded-full px-3 py-1 hover:underline">
              Live app
            </Link>
          </div>
        </div>
        {screen === "v3-dash" ? (
          <DenseDashboardV3 onOpenDesk={() => setScreen("v3-desk")} />
        ) : (
          <DenseDeskV3 />
        )}
      </div>
    );
  }

  if (screen === "contrast") {
    return (
      <div className="min-h-screen bg-[#e8e8e4] px-3 py-4 md:px-6 md:py-6">
        <div className="mx-auto mb-3 flex max-w-[1280px] flex-wrap items-center justify-between gap-2 text-[12px] text-[#6b6b6b]">
          <span>v2 Contrast · morph enabled · archive of pre-morph in v2-contrast/</span>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-full bg-[#121212] px-3 py-1.5 font-semibold text-white"
              onClick={() => setScreen("v3-dash")}
            >
              v3 Dense desk
            </button>
            <button
              type="button"
              className="rounded-full border border-[#ccc] px-3 py-1.5 font-medium"
              onClick={() => setScreen("ideas")}
            >
              Fox lab
            </button>
          </div>
        </div>
        <div className="mx-auto max-w-[1280px]">
          <RuvexContrastLab />
        </div>
      </div>
    );
  }

  if (screen === "saved-v1") {
    return (
      <div>
        <div
          className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[12px]"
          style={{ background: "#1a1428", color: "#f3f0fa", borderColor: "#322a45" }}
        >
          <span>Archived sidebar mock — read-only.</span>
          <button
            type="button"
            className="rounded-md px-3 py-1.5 font-semibold text-white"
            style={{ background: "#8b5cff" }}
            onClick={() => setScreen("v3-dash")}
          >
            Back to lab
          </button>
        </div>
        <SavedV1 />
      </div>
    );
  }

  const foxScreens = [
    { id: "ideas" as const, label: "Ideas" },
    { id: "overview" as const, label: "Overview" },
    { id: "industries" as const, label: "Industry gainers" },
    { id: "sectoral" as const, label: "Sectoral" },
  ];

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
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setScreen("v3-dash")}
              className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
              style={{ background: "#d6ff00", color: "#121212" }}
            >
              v3 Desk
            </button>
            <button
              type="button"
              onClick={() => setScreen("contrast")}
              className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
              style={{ background: t.purple, color: "#fff" }}
            >
              v2 Contrast
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-[14px]" style={{ background: t.page, boxShadow: t.softShadow }}>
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
              {foxScreens.map((s) => {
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
      </div>
    </div>
  );
}
