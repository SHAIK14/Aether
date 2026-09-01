"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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

  useEffect(() => {
    const stored = window.localStorage.getItem("aether-theme") as ThemeMode | null;
    if (stored === "light" || stored === "dark") setModeState(stored);
  }, []);

  useEffect(() => {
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
  }, [mode]);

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
