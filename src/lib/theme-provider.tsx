import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRadarStore } from "./radar-store";
import { ThemeContext, type Theme } from "./theme";
import { savedSiteDesign, savedSiteMode } from "./unified-appearance";
import { previewDesignPrefs } from "./design-theme";
import { effectiveMode, parsePersonalMode, PERSONAL_MODE_KEY } from "./personal-mode";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Theme>("dark");
  const [personal, setPersonal] = useState<Theme | null>(null);
  const [preview, setPreview] = useState<Theme | null>(null);
  const theme = preview ?? effectiveMode(saved, personal);
  useEffect(() => {
    try {
      setPersonal(parsePersonalMode(localStorage.getItem(PERSONAL_MODE_KEY)));
    } catch {
      // A blocked store never prevents changing mode for this visit.
    }
  }, []);
  const choose = (next: Theme) => {
    setPreview(null);
    setPersonal(next);
    try {
      localStorage.setItem(PERSONAL_MODE_KEY, next);
    } catch {
      // Keep the in-memory choice when storage is unavailable.
    }
  };
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  return (
    <ThemeContext.Provider
      value={{
        theme,
        toggle: () => choose(theme === "dark" ? "light" : "dark"),
        set: (next, persist) => (persist ? choose(next) : setPreview(next)),
        setDefault: (next) => {
          setSaved(next);
          setPreview(null);
        },
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function RadarColorTheme() {
  const { settings, loaded } = useRadarStore();
  const ctx = useContext(ThemeContext);
  const setDefault = useRef(ctx?.setDefault);
  setDefault.current = ctx?.setDefault;
  useEffect(() => {
    document.documentElement.dataset["colorTheme"] = settings.colorTheme ?? "classic";
    document.documentElement.dataset["fontTheme"] = settings.fontTheme ?? "modern";
    previewDesignPrefs(savedSiteDesign({ designTheme: settings.designTheme }));
    setDefault.current?.(
      savedSiteMode(settings.colorTheme, settings.designTheme, settings.siteMode),
    );
    // The saved settings are on the page (not the defaults used while they load): fonts may follow.
    if (loaded) document.documentElement.dataset["themeReady"] = "";
  }, [settings.colorTheme, settings.fontTheme, settings.designTheme, settings.siteMode, loaded]);
  return null;
}
