import { useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BUILD_ID } from "@/lib/build-id";
import {
  createVersionChecker,
  fetchServedBuildId,
  onStaleBuildSuspected,
  VISIBLE_INTERVAL_MS,
} from "@/lib/version-check";

const DISMISS_KEY = "radar:new-version-dismissed";

/**
 * Small non-blocking notice shown when a newer build is served. Polite live region, never takes
 * focus, never reloads on its own; dismissal lasts for this browser session.
 */
export function NewVersionBanner() {
  const [newId, setNewId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const checker = useRef<ReturnType<typeof createVersionChecker> | null>(null);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_KEY)) setDismissed(true);
    } catch {
      /* storage unavailable: show normally */
    }
    const c = createVersionChecker({
      currentId: BUILD_ID,
      fetchId: () => fetchServedBuildId(),
      onNewVersion: setNewId,
      isOnline: () => navigator.onLine !== false,
    });
    checker.current = c;
    const visible = () => document.visibilityState === "visible";
    const onFocus = () => {
      if (visible()) void c.check();
    };
    const timer = window.setInterval(
      () => {
        if (visible()) void c.tick();
      },
      Math.min(VISIBLE_INTERVAL_MS, 60_000),
    );
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const off = onStaleBuildSuspected((definite) => void c.check({ force: definite }));
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      off();
    };
  }, []);

  if (!newId || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* session-only anyway */
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-new-version-banner=""
      className="fixed inset-x-0 bottom-4 z-[60] mx-auto flex w-[min(100%-2rem,32rem)] items-center gap-3 rounded-lg border border-border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-lg print:hidden"
    >
      <span className="min-w-0 flex-1">A new version of Tech Radar is available.</span>
      <Button size="sm" onClick={() => window.location.reload()}>
        <RefreshCw aria-hidden="true" /> Reload
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label="Dismiss new version notice"
        onClick={dismiss}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
