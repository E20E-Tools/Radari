import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Gavel,
  Megaphone,
  MoveRight,
  Plus,
  X,
} from "lucide-react";
import { getPublicDecisions } from "@/lib/gov.functions";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/feature-provider";
import { useRadarStore } from "@/lib/radar-store";
import { buildRadarUpdates, updatesKey, type RadarUpdate } from "@/lib/radar-updates";
import { useI18n } from "@/lib/i18n";

const KEY = "radar-updates:dismissed";
const ICON: Record<RadarUpdate["kind"], typeof Plus> = {
  added: Plus,
  moved: MoveRight,
  decision: Gavel,
  review: CalendarClock,
};

/**
 * Slim "What's new on the radar" strip under the header: recent additions and moves, committee
 * decisions and reviews due soon — all from data already on the site. One item at a time,
 * arrows to browse, pauses on hover/focus and under reduced motion; dismissing hides it until
 * something new appears.
 */
export function RadarUpdatesStrip() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { items, loaded } = useRadarStore();
  const committee = useFeature("governance_committee").allowed;
  const stripOn = useFeature("radar_updates").allowed;
  const fetchDecisions = useServerFn(getPublicDecisions);
  const decisions = useQuery({
    queryKey: ["radar-updates-decisions"],
    queryFn: () => fetchDecisions({ data: { technologyId: null } }),
    enabled: !!user && committee,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const updates = useMemo(
    () => buildRadarUpdates(items, decisions.data ?? []),
    [items, decisions.data],
  );
  const key = updatesKey(updates);
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(KEY));
    } catch {
      setDismissed(null);
    }
  }, []);
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const { tx } = useI18n();
  useEffect(() => setAt(0), [key]);
  useEffect(() => {
    if (paused || updates.length < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setAt((n) => (n + 1) % updates.length), 6000);
    return () => clearInterval(t);
  }, [paused, updates.length]);

  if (!stripOn || !loaded || !updates.length || dismissed === key) return null;
  if (pathname === "/auth" || pathname.startsWith("/reset") || pathname.startsWith("/embed"))
    return null;
  const u = updates[Math.min(at, updates.length - 1)]!;
  const Icon = ICON[u.kind];
  const text = (
    <>
      <Icon className="size-3.5 shrink-0 text-primary" aria-hidden />
      <span className="truncate">{u.text}</span>
    </>
  );
  return (
    <section
      aria-label={tx("What's new on the radar")}
      aria-roledescription="carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="radar-updates border-b border-border bg-primary/[0.06] print:hidden"
    >
      <div className="flex h-9 w-full items-center gap-2 px-3 text-sm sm:px-5">
        <span className="hidden shrink-0 items-center gap-1.5 rounded-full bg-primary/12 px-2 py-0.5 text-xs font-semibold text-primary sm:inline-flex">
          <Megaphone className="size-3.5" aria-hidden />
          {tx("What's new")}
        </span>
        <p className="min-w-0 flex-1" aria-live={paused ? "polite" : "off"}>
          {u.itemId ? (
            <Link
              to="/tech/$itemId"
              params={{ itemId: u.itemId }}
              className="flex min-w-0 items-center gap-2 text-foreground hover:underline"
            >
              {text}
            </Link>
          ) : (
            <span className="flex min-w-0 items-center gap-2 text-foreground">{text}</span>
          )}
        </p>
        {updates.length > 1 && (
          <span className="flex shrink-0 items-center">
            <button
              type="button"
              aria-label={tx("Previous update")}
              onClick={() => setAt((n) => (n - 1 + updates.length) % updates.length)}
              className="grid size-10 place-items-center sm:size-7 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="min-w-9 text-center text-xs tabular-nums text-muted-foreground">
              {at + 1}/{updates.length}
            </span>
            <button
              type="button"
              aria-label={tx("Next update")}
              onClick={() => setAt((n) => (n + 1) % updates.length)}
              className="grid size-10 place-items-center sm:size-7 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronRight className="size-4" />
            </button>
          </span>
        )}
        <button
          type="button"
          aria-label={tx("Hide updates until something new happens")}
          title={tx("Hide")}
          onClick={() => {
            setDismissed(key);
            try {
              localStorage.setItem(KEY, key);
            } catch {
              /* hidden for this visit only */
            }
          }}
          className="grid size-10 shrink-0 place-items-center sm:size-7 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
    </section>
  );
}
