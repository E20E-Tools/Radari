/** Pure helpers for the Mission Brief, Decision Dossier and Signal Board looks. */
import type { CSSProperties } from "react";
import type { TechSignals } from "@/components/item-detail/use-tech-signals";
import type { TechPageLayout } from "@/lib/page-layouts";

/** Dark band tinted by the ring colour; text on it stays light in both modes. */
export function bandStyle(ringColor: string): CSSProperties {
  return {
    background: `color-mix(in oklab, ${ringColor} 16%, oklch(0.2 0.03 160))`,
    color: "oklch(0.96 0.02 160)",
  };
}
export const bandMuted = "text-[oklch(0.84_0.04_160)]";

export type Tone = "good" | "warn" | "bad" | "plain";

export function securityTone(status: string | undefined): Tone {
  const s = (status ?? "").trim().toLowerCase();
  if (!s) return "plain";
  if (s === "approved") return "good";
  if (s.includes("not")) return "bad";
  return "warn";
}

/** Review countdown value and a bar that fills as the date approaches (six-month window). */
export function reviewVital(days: number | null) {
  if (days === null) return null;
  const overdue = days < 0;
  const value = overdue ? `${Math.abs(days)} days late` : days === 0 ? "Today" : `${days} days`;
  const filled = overdue ? 100 : Math.max(4, Math.min(100, 100 - (days / 183) * 100));
  const tone: Tone = overdue ? "bad" : days <= 30 ? "warn" : "plain";
  return { value, filled, tone, overdue };
}

export function riskTone(level: TechSignals["risk"]["level"]): Tone {
  return level === "high" ? "bad" : level === "medium" ? "warn" : "good";
}

/** Section frame per layout (Classic keeps its own Panel in the route). */
export function panelClass(layout: Exclude<TechPageLayout, "classic">) {
  if (layout === "dossier")
    return {
      section:
        "scroll-mt-32 grid gap-6 border-t-2 border-foreground pt-6 md:grid-cols-[12rem_minmax(0,1fr)]",
      heading: "font-display text-2xl font-semibold text-foreground",
      body: "min-w-0 space-y-4",
    };
  if (layout === "board")
    return {
      section: "scroll-mt-32 min-w-0 rounded-3xl border border-border bg-card p-6",
      heading: "font-display text-xl font-semibold text-card-foreground",
      body: "mt-4 space-y-4",
    };
  return {
    section: "scroll-mt-32 overflow-hidden rounded-2xl border border-border bg-card",
    heading:
      "flex items-center gap-3 border-b border-border px-6 py-4 font-display text-xl font-semibold text-card-foreground before:size-2.5 before:rounded-full before:bg-primary before:content-['']",
    body: "space-y-4 p-6",
  };
}
