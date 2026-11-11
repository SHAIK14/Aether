"use client";

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";

export type ThemeMode = "light" | "dark";

type ThemeCtx = {
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  toggle: () => void;
};

const Ctx = createContext<ThemeCtx | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("dark");
  const [ready, setReady] = useState(false);

  // Adopt the theme the pre-hydration script in layout.tsx already applied
  // (from localStorage) before the apply effect below can write anything.
  useLayoutEffect(() => {
    const applied = document.documentElement.dataset.theme;
    if (applied === "light" || applied === "dark") setModeState(applied);
    setReady(true);
  }, []);

  // Layout effect, not a plain effect: React runs children's effects before
  // their parents', so charts reading CSS colour tokens in their own effects
  // would otherwise see the previous theme. Layout effects all finish first.
  useLayoutEffect(() => {
    if (!ready) return;
    // A theme flip changes color/background/border/shadow on nearly every
    // element at once. Kill transitions for the swap, force a reflow, then
    // restore on the next frame so the change snaps instead of smearing.
    const root = document.documentElement;
    const kill = document.createElement("style");
    kill.appendChild(
      document.createTextNode("*,*::before,*::after{transition:none !important}"),
    );
    document.head.appendChild(kill);
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    window.localStorage.setItem("aether-theme", mode);
    // read a layout property to force the style recalculation
    void window.getComputedStyle(kill).opacity;
    requestAnimationFrame(() => kill.remove());
  }, [mode, ready]);

  const setMode = useCallback((m: ThemeMode) => setModeState(m), []);
  const toggle = useCallback(
    () => setModeState((m) => (m === "dark" ? "light" : "dark")),
    []
  );

  return <Ctx.Provider value={{ mode, setMode, toggle }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTheme outside ThemeProvider");
  return v;
}
