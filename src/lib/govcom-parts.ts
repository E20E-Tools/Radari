/**
 * GovCom part views (Settings › Appearance › Page layouts › GovCom parts). Presentation only:
 * each option shows the same committee rows; every change still goes through the existing
 * committee actions and their checks. Stored as `settings.govcomParts`; only signed-in committee
 * users read it, so no public projection is needed.
 */
import type { GovAction, GovDecision, GovItem } from "./gov";

export const MEETING_STEP_VIEWS = ["cards", "track"] as const;
export const ATTENDANCE_VIEWS = ["list", "faces"] as const;
export const TEAM_VIEWS = ["table", "cards"] as const;
export const EXECUTION_VIEWS = ["list", "timeline"] as const;
export const TARGET_VIEWS = ["bars", "rings"] as const;
export const MINUTES_VIEWS = ["plain", "formatted"] as const;

export interface GovcomParts {
  meetingSteps: (typeof MEETING_STEP_VIEWS)[number];
  attendance: (typeof ATTENDANCE_VIEWS)[number];
  team: (typeof TEAM_VIEWS)[number];
  execution: (typeof EXECUTION_VIEWS)[number];
  targets: (typeof TARGET_VIEWS)[number];
  /** Minutes: plain text, or a formatting toolbar with preview (markdown subset, same field). */
  minutes: (typeof MINUTES_VIEWS)[number];
  /** Decisions tab: a quarter-by-quarter summary above the decision record. */
  decisionQuarters: boolean;
}

export const DEFAULT_GOVCOM_PARTS: GovcomParts = {
  meetingSteps: "cards",
  attendance: "list",
  team: "table",
  execution: "list",
  targets: "bars",
  minutes: "plain",
  decisionQuarters: false,
};

type Info<T> = { id: T; name: string; description: string }[];
export const MEETING_STEP_INFO: Info<GovcomParts["meetingSteps"]> = [
  { id: "cards", name: "Step boxes", description: "Five boxes, the current one highlighted." },
  {
    id: "track",
    name: "Progress track",
    description: "One line with milestone dots that fills as the meeting moves on.",
  },
];
export const ATTENDANCE_INFO: Info<GovcomParts["attendance"]> = [
  { id: "list", name: "List", description: "Names with their attendance choice." },
  {
    id: "faces",
    name: "List with faces",
    description: "Adds a row of member initials marked present, absent or not set.",
  },
];
export const TEAM_INFO: Info<GovcomParts["team"]> = [
  { id: "table", name: "Table", description: "One row per member with activity columns." },
  {
    id: "cards",
    name: "Member cards",
    description: "A card per member: initials, role, term and activity.",
  },
];
export const EXECUTION_INFO: Info<GovcomParts["execution"]> = [
  { id: "list", name: "List", description: "Actions with owner, due date and progress." },
  {
    id: "timeline",
    name: "Timeline",
    description:
      "Adds a timeline above the list: each action as a bar to its due date, progress and today marked.",
  },
];
export const TARGET_INFO: Info<GovcomParts["targets"]> = [
  { id: "bars", name: "Progress bars", description: "A bar under each target." },
  { id: "rings", name: "Progress rings", description: "A ring with the percentage per target." },
];

export const MINUTES_INFO: Info<GovcomParts["minutes"]> = [
  { id: "plain", name: "Plain text", description: "A text box; minutes show as written." },
  {
    id: "formatted",
    name: "Formatted",
    description: "Toolbar for headings, bold, lists and links, with a preview; shown formatted.",
  },
];

const pick = <T extends string>(list: readonly T[], v: unknown, fallback: T): T =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : fallback;

/** Valid parts from any stored value; unknown or missing parts fall back to the defaults. */
export function parseGovcomParts(v: unknown): GovcomParts {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const d = DEFAULT_GOVCOM_PARTS;
  return {
    meetingSteps: pick(MEETING_STEP_VIEWS, o["meetingSteps"], d.meetingSteps),
    attendance: pick(ATTENDANCE_VIEWS, o["attendance"], d.attendance),
    team: pick(TEAM_VIEWS, o["team"], d.team),
    execution: pick(EXECUTION_VIEWS, o["execution"], d.execution),
    targets: pick(TARGET_VIEWS, o["targets"], d.targets),
    minutes: pick(MINUTES_VIEWS, o["minutes"], d.minutes),
    decisionQuarters: o["decisionQuarters"] === true,
  };
}

/** Up to two initials for a name ("Lina Al Saud" → "LS"). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

const day = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`);

/**
 * Timeline rows: each action's bar runs from its creation day to its due day as percentages of
 * one shared window (earliest start to latest due, and today). Actions without a due date are
 * listed with `bar: null`. `today` is the window position of today (0–100).
 */
export function actionTimeline(actions: GovAction[], todayIso: string) {
  const dated = actions.filter((a) => a.due_on);
  const starts = dated.map((a) => day(a.created_at));
  const ends = dated.map((a) => day(a.due_on as string));
  const today = day(todayIso);
  const min = Math.min(today, ...starts);
  const max = Math.max(today, ...ends);
  const span = Math.max(1, max - min);
  const pos = (t: number) => Math.round(((t - min) / span) * 1000) / 10;
  return {
    from: new Date(min).toISOString().slice(0, 10),
    to: new Date(max).toISOString().slice(0, 10),
    today: pos(today),
    rows: actions.map((a) => {
      if (!a.due_on) return { action: a, bar: null };
      const s = Math.min(day(a.created_at), day(a.due_on));
      const left = pos(s);
      return {
        action: a,
        bar: { left, width: Math.max(1, pos(day(a.due_on)) - left) },
      };
    }),
  };
}

/** Quarter label of a date ("2026-Q4"). */
export const quarterOfDate = (iso: string) =>
  `${iso.slice(0, 4)}-Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;

/** Decisions per quarter (newest quarter first), each with its item and outcome. */
export function decisionsByQuarter(decisions: GovDecision[], items: GovItem[], limit = 4) {
  const byQ = new Map<string, { decision: GovDecision; item: GovItem | undefined }[]>();
  for (const d of [...decisions].sort((a, b) => b.decided_at.localeCompare(a.decided_at))) {
    const q = quarterOfDate(d.decided_at);
    byQ.set(q, [
      ...(byQ.get(q) ?? []),
      { decision: d, item: items.find((i) => i.id === d.item_id) },
    ]);
  }
  return [...byQ.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, limit)
    .map(([quarter, rows]) => ({ quarter, rows }));
}
