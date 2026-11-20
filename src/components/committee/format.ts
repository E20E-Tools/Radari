import type { MeetingStatus, Outcome } from "@/lib/committee";

export type Tone = "neutral" | "info" | "progress" | "success" | "warning" | "danger";

export const field =
  "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60";

export const MEETING_STATUS: Record<MeetingStatus, { label: string; tone: Tone }> = {
  draft: { label: "Agenda", tone: "neutral" },
  review: { label: "In review", tone: "info" },
  held: { label: "In session", tone: "progress" },
  finalized: { label: "Finalized", tone: "success" },
};

export const OUTCOME_TONE: Record<Outcome, Tone> = {
  approved: "success",
  rejected: "danger",
  deferred: "neutral",
  changes_requested: "warning",
};

export const fmtDate = (iso: string | null | undefined, withTime = false) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
};

export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
