import type { RadarItem } from "./radar-types";

/**
 * Exit plans for technologies on Hold: replacement, retirement date, milestone, and progress
 * as teams move off it. A team "done" had used it and no longer does; "retiring" is moving off;
 * "using" has not started. Progress = done / (done + retiring + using).
 */
export interface PlanStewardship {
  item_id: string;
  plan_kind: string | null;
  replacement_id: string | null;
  migration_milestone: string | null;
  sunset_date: string | null;
}
export interface PlanUsage {
  team_id: string;
  item_id: string;
  status: string;
}
export type ExitStatus = "no_plan" | "not_started" | "on_track" | "overdue" | "done";
export interface ExitPlan {
  item: RadarItem;
  replacement: string | null;
  sunset: string | null;
  milestone: string;
  using: string[];
  retiring: string[];
  done: string[];
  progress: number | null;
  status: ExitStatus;
}

export function buildExitPlans(
  items: readonly RadarItem[],
  stewardship: readonly PlanStewardship[],
  usage: readonly PlanUsage[],
  removedTeams: ReadonlyMap<string, readonly string[]>, // item → teams that stopped using it
  teamName: (id: string) => string,
  today: string,
): ExitPlan[] {
  const name = (id: string | null) => (id ? (items.find((i) => i.id === id)?.name ?? id) : null);
  return items
    .filter((i) => i.ring === "hold")
    .map((item) => {
      const s = stewardship.find((x) => x.item_id === item.id);
      const rows = usage.filter((u) => u.item_id === item.id);
      const current = new Set(rows.map((r) => r.team_id));
      const using = rows.filter((r) => r.status !== "retiring").map((r) => teamName(r.team_id));
      const retiring = rows.filter((r) => r.status === "retiring").map((r) => teamName(r.team_id));
      const done = [...new Set(removedTeams.get(item.id) ?? [])]
        .filter((t) => !current.has(t))
        .map(teamName);
      const total = using.length + retiring.length + done.length;
      const progress = total ? Math.round((done.length / total) * 100) : null;
      const sunset = s?.sunset_date ?? null;
      const replacement =
        name(s?.replacement_id ?? null) ?? (item.recommendedAlternative?.trim() || null);
      const hasPlan = s?.plan_kind === "deprecation" || !!sunset || !!replacement;
      const status: ExitStatus = !hasPlan
        ? "no_plan"
        : total > 0 && done.length === total
          ? "done"
          : sunset && sunset < today
            ? "overdue"
            : progress
              ? "on_track"
              : "not_started";
      return {
        item,
        replacement,
        sunset,
        milestone: (s?.migration_milestone ?? "").trim(),
        using,
        retiring,
        done,
        progress,
        status,
      };
    })
    .sort(
      (a, b) =>
        ORDER[a.status] - ORDER[b.status] || (a.sunset ?? "9").localeCompare(b.sunset ?? "9"),
    );
}

const ORDER: Record<ExitStatus, number> = {
  overdue: 0,
  no_plan: 1,
  not_started: 2,
  on_track: 3,
  done: 4,
};

const STATUS_LABEL: Record<ExitStatus, string> = {
  overdue: "Past target date",
  no_plan: "No plan",
  not_started: "Not started",
  on_track: "On track",
  done: "Finished",
};

/** One row per Hold technology, for Excel and PDF exports. */
export function exitPlansTable(plans: readonly ExitPlan[]): {
  name: string;
  headers: string[];
  rows: string[][];
} {
  return {
    name: "Exit plans",
    headers: [
      "Technology",
      "Status",
      "Replacement",
      "Target date",
      "Next step",
      "Progress",
      "Teams still using",
      "Teams moving off",
      "Teams finished",
    ],
    rows: plans.map((p) => [
      p.item.name,
      STATUS_LABEL[p.status],
      p.replacement ?? "",
      p.sunset ?? "",
      p.milestone,
      p.progress === null ? "" : `${p.progress}%`,
      p.using.join(", "),
      p.retiring.join(", "),
      p.done.join(", "),
    ]),
  };
}
