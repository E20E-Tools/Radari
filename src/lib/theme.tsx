import { createContext, useContext } from "react";

export type Theme = "light" | "dark";

export const ThemeContext = createContext<{
  theme: Theme;
  toggle: () => void;
  /** Sets light/dark; `persist: false` previews without saving the choice. */
  set: (t: Theme, persist: boolean) => void;
  /** Updates the site default while retaining a new explicit personal light/night choice. */
  setDefault: (t: Theme) => void;
} | null>(null);

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
