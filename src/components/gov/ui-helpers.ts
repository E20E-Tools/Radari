import { riyadhToday } from "@/lib/riyadh-date";
import type { GovBoard } from "@/lib/gov.functions";
import type { Tone } from "./ui";

export const TONE_BAR: Record<Tone, string> = {
  good: "bg-success",
  warn: "bg-warning",
  bad: "bg-destructive",
  info: "bg-info",
  neutral: "bg-muted-foreground/40",
};

export const TONE_EDGE: Record<Tone, string> = {
  good: "border-l-success",
  warn: "border-l-warning",
  bad: "border-l-destructive",
  info: "border-l-info",
  neutral: "border-l-border",
};

export const fieldClass =
  "mt-1 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground aria-[invalid=true]:border-destructive";

/** Date-only for date fields; time only for real event times (meetings). */
export const fmt = (v: string | null | undefined, withTime = false) =>
  v
    ? new Intl.DateTimeFormat(
        "en-GB",
        withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" },
      ).format(new Date(v))
    : "—";

export const todayIso = () => riyadhToday();

/** Member and technology names for display (ids never shown on their own). */
export function useNames(board: GovBoard) {
  const members = new Map(board.members.map((m) => [m.id, m]));
  const tech = new Map(board.technologies.map((t) => [t.id, t]));
  return {
    member: (id: string | null | undefined) =>
      id ? (members.get(id)?.name ?? "Former member") : "—",
    tech: (id: string | null | undefined) => (id ? (tech.get(id)?.name ?? id) : null),
    techRing: (id: string | null | undefined) => (id ? (tech.get(id)?.ring ?? null) : null),
  };
}
