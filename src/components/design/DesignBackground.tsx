import { Suspense, lazy, useEffect, useState } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { LEVEL_FACTOR, applyPrefsToDocument, useDesignPrefs } from "@/lib/design-theme";
import { useTheme } from "@/lib/theme";

// Deferred: the scene painter (~20 KB) stays out of the first-load bundle and mounts
// only after the browser is idle, so the decorative background never delays first paint.
const SceneCanvas = lazy(() => import("./SceneCanvas").then((m) => ({ default: m.SceneCanvas })));

/** True once the page has loaded and the browser is idle (or after a 3 s fallback). */
function useIdle() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let done = false;
    const mark = () => {
      if (!done) {
        done = true;
        setIdle(true);
      }
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (w.requestIdleCallback) {
      w.requestIdleCallback(mark, { timeout: 3000 });
      return undefined;
    }
    const t = setTimeout(mark, 1500);
    return () => clearTimeout(t);
  }, []);
  return idle;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(m.matches);
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

function Background() {
  const prefs = useDesignPrefs();
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const idle = useIdle();
  // Keep <html> attributes in sync after hydration (pre-paint script set them first).
  useEffect(() => applyPrefsToDocument(prefs), [prefs]);
  if (prefs.theme === "classic" || !idle) return null;
  return (
    <div className="design-bg" aria-hidden="true">
      <Suspense fallback={null}>
        <SceneCanvas
          theme={prefs.theme}
          dark={theme === "dark"}
          factor={LEVEL_FACTOR[prefs.level]}
          animate={prefs.motion && !reduced}
          labels
          interactive={prefs.theme === "quantum"}
          className="size-full"
        />
      </Suspense>
      <div className="design-bg-scrim" />
    </div>
  );
}

/** Fixed, click-through animated layer behind all content. */
export function DesignBackground() {
  return (
    <ClientOnly fallback={null}>
      <Background />
    </ClientOnly>
  );
}
