// src/contexts/ThemeContext.tsx
// Light / Dark / System theme. The choice is persisted in localStorage and
// applied before first paint by the inline script in index.html (same key
// and same logic) — this provider keeps it in sync afterwards.
import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";

export type Theme = "light" | "dark" | "system";
export const THEME_STORAGE_KEY = "nexus_theme";

interface ThemeContextValue {
  theme: Theme;
  resolvedTheme: "light" | "dark";
  setTheme: (t: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "system",
  resolvedTheme: "light",
  setTheme: () => {},
});

const systemPrefersDark = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;

const readStored = (): Theme => {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch { /* storage unavailable */ }
  return "system";
};

const resolve = (t: Theme): "light" | "dark" => (t === "system" ? (systemPrefersDark() ? "dark" : "light") : t);

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [theme, setThemeState] = useState<Theme>(readStored);
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">(() => resolve(readStored()));

  const apply = useCallback((t: Theme, animate: boolean) => {
    const next = resolve(t);
    const root = document.documentElement;
    if (animate) {
      root.classList.add("theme-transition");
      window.setTimeout(() => root.classList.remove("theme-transition"), 350);
    }
    root.classList.toggle("dark", next === "dark");
    setResolvedTheme(next);
  }, []);

  const setTheme = useCallback(
    (t: Theme) => {
      try { localStorage.setItem(THEME_STORAGE_KEY, t); } catch { /* ignore */ }
      setThemeState(t);
      apply(t, true);
    },
    [apply]
  );

  // Follow the OS while on "System"
  useEffect(() => {
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("system", true);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme, apply]);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
