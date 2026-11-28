/**
 * Requests page presentation choices (Settings › Appearance › Page layouts). Purely presentational:
 * each option changes how the same rows, actions and permission gates are arranged; decisions
 * always go through the existing decision panel with its required reason. Stored as
 * `settings.requestsLayout`; signed-in users read full settings, so no public projection is needed.
 */
export const QUEUE_VIEWS = ["list", "inbox", "board"] as const;
export type QueueView = (typeof QUEUE_VIEWS)[number];
export const FILTER_STYLES = ["pills", "menu"] as const;
export type FilterStyle = (typeof FILTER_STYLES)[number];
export const ACTIVITY_VIEWS = ["combined", "tabs"] as const;
export type ActivityView = (typeof ACTIVITY_VIEWS)[number];
export const WIZARD_STEP_STYLES = ["compact", "described"] as const;
export type WizardSteps = (typeof WIZARD_STEP_STYLES)[number];

export interface RequestsLayout {
  queue: QueueView;
  filters: FilterStyle;
  activity: ActivityView;
  wizardSteps: WizardSteps;
  /** Admins see a table of reviewer actions under the timeline. */
  decisionLog: boolean;
}

export const DEFAULT_REQUESTS_LAYOUT: RequestsLayout = {
  queue: "list",
  filters: "pills",
  activity: "combined",
  wizardSteps: "compact",
  decisionLog: false,
};

type Info<T> = { id: T; name: string; description: string }[];

export const QUEUE_VIEW_INFO: Info<QueueView> = [
  { id: "list", name: "List", description: "One card per request, overdue and oldest first." },
  {
    id: "inbox",
    name: "Inbox",
    description:
      "Grouped by technology, with how long each request has waited and a Review button.",
  },
  {
    id: "board",
    name: "Board",
    description: "Columns by stage: submitted, in review, needs info, committee, ready to apply.",
  },
];
export const FILTER_STYLE_INFO: Info<FilterStyle> = [
  { id: "pills", name: "Status pills", description: "A row of status buttons with counts." },
  {
    id: "menu",
    name: "Filter menu",
    description: "One Filters button with status and type groups, and removable chips.",
  },
];
export const ACTIVITY_VIEW_INFO: Info<ActivityView> = [
  {
    id: "combined",
    name: "One timeline",
    description: "Messages, decisions and files in one list.",
  },
  {
    id: "tabs",
    name: "Activity tabs",
    description: "Tabs for everything, messages only and status changes only.",
  },
];
export const WIZARD_STEPS_INFO: Info<WizardSteps> = [
  { id: "compact", name: "Compact steps", description: "Numbered steps with short names." },
  {
    id: "described",
    name: "Described steps",
    description: "Each step also says what it asks for.",
  },
];

const pick = <T extends string>(list: readonly T[], v: unknown, fallback: T): T =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : fallback;

/** Valid layout from any stored value; unknown or missing parts fall back to the defaults. */
export function parseRequestsLayout(v: unknown): RequestsLayout {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const d = DEFAULT_REQUESTS_LAYOUT;
  return {
    queue: pick(QUEUE_VIEWS, o["queue"], d.queue),
    filters: pick(FILTER_STYLES, o["filters"], d.filters),
    activity: pick(ACTIVITY_VIEWS, o["activity"], d.activity),
    wizardSteps: pick(WIZARD_STEP_STYLES, o["wizardSteps"], d.wizardSteps),
    decisionLog: o["decisionLog"] === true,
  };
}

/** Preview overrides from the URL (`?queue=board&filters=menu…`) on top of the saved layout. */
export function previewRequestsLayout(
  saved: RequestsLayout,
  search: Partial<Record<keyof RequestsLayout, unknown>>,
): RequestsLayout {
  return parseRequestsLayout({
    ...saved,
    ...Object.fromEntries(Object.entries(search).filter(([, v]) => v !== undefined)),
  });
}
