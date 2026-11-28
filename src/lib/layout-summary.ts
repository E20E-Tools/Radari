/**
 * Plain-language list of the page layout choices in force (Settings › Overview), so admins see
 * what is chosen without opening Appearance. Uses the same parsers as the pages themselves.
 */
import {
  GOVCOM_LAYOUT_INFO,
  TECH_PAGE_LAYOUT_INFO,
  parseGovcomLayout,
  parseTechPageLayout,
} from "./page-layouts";
import {
  ACTIVITY_VIEW_INFO,
  FILTER_STYLE_INFO,
  QUEUE_VIEW_INFO,
  WIZARD_STEPS_INFO,
  parseRequestsLayout,
} from "./requests-layout";
import {
  ATTENDANCE_INFO,
  EXECUTION_INFO,
  MEETING_STEP_INFO,
  MINUTES_INFO,
  TARGET_INFO,
  TEAM_INFO,
  parseGovcomParts,
} from "./govcom-parts";
import { DAILY_INFO, FIGURE_INFO, MIX_INFO, parseReportsViews } from "./reports-views";
import type { RadarSettings } from "./radar-types";

const name = (info: { id: string; name: string }[], id: string) =>
  info.find((i) => i.id === id)?.name ?? id;
const onOff = (v: boolean) => (v ? "On" : "Off");

export interface LayoutSummaryGroup {
  area: string;
  rows: { label: string; value: string; changed: boolean }[];
}

/** Every choice with its value and whether it differs from today's default. */
export function layoutSummary(s: RadarSettings): LayoutSummaryGroup[] {
  const tech = parseTechPageLayout(s.techPageLayout);
  const gov = parseGovcomLayout(s.govcomLayout);
  const r = parseRequestsLayout(s.requestsLayout);
  const g = parseGovcomParts(s.govcomParts);
  const rep = parseReportsViews(s.reportsViews);
  return [
    {
      area: "Pages",
      rows: [
        {
          label: "Technology page",
          value: name(TECH_PAGE_LAYOUT_INFO, tech),
          changed: tech !== "classic",
        },
        {
          label: "GovCom overview",
          value: name(GOVCOM_LAYOUT_INFO, gov),
          changed: gov !== "classic",
        },
      ],
    },
    {
      area: "Requests page",
      rows: [
        {
          label: "Review queue",
          value: name(QUEUE_VIEW_INFO, r.queue),
          changed: r.queue !== "list",
        },
        {
          label: "Queue filters",
          value: name(FILTER_STYLE_INFO, r.filters),
          changed: r.filters !== "pills",
        },
        {
          label: "Request timeline",
          value: name(ACTIVITY_VIEW_INFO, r.activity),
          changed: r.activity !== "combined",
        },
        {
          label: "New request steps",
          value: name(WIZARD_STEPS_INFO, r.wizardSteps),
          changed: r.wizardSteps !== "compact",
        },
        { label: "Decision log", value: onOff(r.decisionLog), changed: r.decisionLog },
      ],
    },
    {
      area: "GovCom parts",
      rows: [
        {
          label: "Meeting steps",
          value: name(MEETING_STEP_INFO, g.meetingSteps),
          changed: g.meetingSteps !== "cards",
        },
        {
          label: "Attendance",
          value: name(ATTENDANCE_INFO, g.attendance),
          changed: g.attendance !== "list",
        },
        { label: "Team", value: name(TEAM_INFO, g.team), changed: g.team !== "table" },
        {
          label: "Execution",
          value: name(EXECUTION_INFO, g.execution),
          changed: g.execution !== "list",
        },
        { label: "Targets", value: name(TARGET_INFO, g.targets), changed: g.targets !== "bars" },
        { label: "Minutes", value: name(MINUTES_INFO, g.minutes), changed: g.minutes !== "plain" },
        {
          label: "Decisions by quarter",
          value: onOff(g.decisionQuarters),
          changed: g.decisionQuarters,
        },
      ],
    },
    {
      area: "Reports",
      rows: [
        {
          label: "Visitor figures",
          value: name(FIGURE_INFO, rep.figures),
          changed: rep.figures !== "cards",
        },
        {
          label: "Daily activity",
          value: name(DAILY_INFO, rep.daily),
          changed: rep.daily !== "bars",
        },
        {
          label: "Technologies per quadrant",
          value: name(MIX_INFO, rep.mix),
          changed: rep.mix !== "bars",
        },
        {
          label: "Compare quarters",
          value: onOff(rep.quarterCompare),
          changed: rep.quarterCompare,
        },
      ],
    },
  ];
}

/** How many choices differ from the defaults. */
export const changedCount = (groups: LayoutSummaryGroup[]) =>
  groups.reduce((n, g) => n + g.rows.filter((r) => r.changed).length, 0);
