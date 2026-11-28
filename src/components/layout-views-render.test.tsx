import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FilterMenu, QueueBoard, QueueInbox } from "./requests/QueueViews";
import {
  AttendanceFaces,
  DecisionQuarters,
  ExecutionTimeline,
  MeetingTrack,
  TargetRing,
} from "./gov/PartViews";
import { DailyHeatmap, QuadrantWaffle, QuarterPairedBars, Sparkline } from "./ReportViews";
import { EMPTY_LIST_FILTER, type DisplayStatus } from "@/lib/requests";
import { MEETING_STEPS, type GovAction, type GovMember } from "@/lib/gov";
import type { GovBoard } from "@/lib/gov.functions";
import type { RadarItem } from "@/lib/radar-types";
import type { TechnologyRequest } from "@/lib/technology-requests";

/**
 * Settings › Appearance layout options render their content with names, roles and text
 * alternatives (server render; the browser suites cover today's default views).
 */
const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const req = (id: string, name: string, status: string, age: number, extra = {}) =>
  ({
    id,
    kind: "add",
    status,
    payload: { name, requesterName: "Sara" },
    created_at: days(age),
    updated_at: days(age),
    published_at: null,
    conversation: [],
    ...extra,
  }) as unknown as TechnologyRequest;
const rows = [
  req("r1", "Kafka", "submitted", 9),
  req("r2", "Argo CD", "submitted", 0),
  req("r3", "kafka", "approved", 2),
];
const noop = () => {};

describe("requests layout views", () => {
  test("inbox groups by technology and names every Review button", () => {
    const html = renderToStaticMarkup(<QueueInbox rows={rows} onOpen={noop} />);
    expect(html).toContain('aria-label="Kafka"');
    expect(html).toContain("2 requests about this technology");
    expect(html).toContain('aria-label="Review Add a new technology request for Kafka"');
    expect(html).toContain("Waiting 9 days");
    expect(html).toContain("Today");
  });

  test("board has one labelled column per stage, with counts, and button cards", () => {
    const html = renderToStaticMarkup(<QueueBoard rows={rows} onOpen={noop} />);
    expect(html).toContain('aria-label="Submitted, 2"');
    expect(html).toContain('aria-label="Ready to apply, 1"');
    expect(html).not.toContain("Closed");
    expect(html.match(/<button type="button"/g)?.length).toBe(3);
  });

  test("filter menu shows a counter and removable chips for non-default filters", () => {
    const counts = Object.fromEntries(
      [
        "draft",
        "submitted",
        "in_review",
        "needs_info",
        "with_committee",
        "committee_decided",
        "deferred",
        "approved",
        "rejected",
        "applied",
        "withdrawn",
      ].map((k) => [k, 1]),
    ) as Record<DisplayStatus, number>;
    const html = renderToStaticMarkup(
      <FilterMenu
        f={{ ...EMPTY_LIST_FILTER, status: "approved", kind: "move" }}
        setF={noop}
        counts={counts}
        defaultStatus="open"
      />,
    );
    expect(html).toContain("Filters");
    expect(html).toMatch(/>2<\/span>/);
    expect(html).toContain('aria-label="Remove filter Status: Approved"');
    expect(html).toContain("Remove filter Type:");
    const clean = renderToStaticMarkup(
      <FilterMenu
        f={{ ...EMPTY_LIST_FILTER, status: "open" }}
        setF={noop}
        counts={counts}
        defaultStatus="open"
      />,
    );
    expect(clean).not.toContain("Remove filter");
  });
});

const member = (id: string, name: string) =>
  ({ id, name, role: "member", active: true, user_id: null, is_manager: false }) as GovMember;

describe("GovCom part views", () => {
  test("progress track marks done, current and future steps in text", () => {
    const html = renderToStaticMarkup(<MeetingTrack steps={MEETING_STEPS} step={2} />);
    expect(html).toContain('aria-label="Meeting steps"');
    expect(html).toContain('aria-current="step"');
    expect(html.match(/\(done\)/g)?.length).toBe(2);
    expect(html).toContain("(current)");
  });

  test("attendance faces say each member's status, not only by colour", () => {
    const html = renderToStaticMarkup(
      <AttendanceFaces
        members={[member("a", "Lina Al Saud"), member("b", "Omar")]}
        attendance={[{ member_id: "a", status: "present" }]}
      />,
    );
    expect(html).toContain("Lina Al Saud: present");
    expect(html).toContain("Omar: not set");
    expect(html).toContain(">LS<");
  });

  test("execution timeline keeps owner, due date and progress as text", () => {
    const html = renderToStaticMarkup(
      <ExecutionTimeline
        actions={[
          {
            id: "x",
            title: "Migrate jobs",
            created_at: "2026-11-01",
            due_on: "2026-12-01",
            progress: 40,
            status: "open",
            owner_member: "a",
          } as GovAction,
          {
            id: "y",
            title: "Write ADR",
            created_at: "2026-11-02",
            due_on: null,
            progress: 0,
            status: "open",
            owner_member: null,
          } as GovAction,
        ]}
        today="2026-11-16"
        ownerName={(id) => (id ? "Lina" : "—")}
      />,
    );
    expect(html).toContain("Lina · due 2026-12-01 · 40%");
    expect(html).toContain("no due date");
    expect(html).toContain("The red line is today");
  });

  test("target ring is a progress bar with value text", () => {
    const html = renderToStaticMarkup(<TargetRing value={72} label="Progress towards speed" />);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuetext="72%"');
    expect(renderToStaticMarkup(<TargetRing value={null} label="x" />)).toContain("No data yet");
  });

  test("decisions by quarter list each decision under its quarter", () => {
    const board = {
      decisions: [{ id: "d1", item_id: "i1", decided_at: "2026-11-02", outcome: "approved" }],
      items: [{ id: "i1", ref: 7, title: "Kafka" }],
    } as unknown as GovBoard;
    const html = renderToStaticMarkup(<DecisionQuarters board={board} />);
    expect(html).toContain('aria-label="2026-Q4"');
    expect(html).toContain("GOV-7 Kafka");
  });
});

describe("reports views", () => {
  test("heatmap is one image with a summary and a legend", () => {
    const html = renderToStaticMarkup(
      <DailyHeatmap
        days={[
          { day: "2026-11-25", total: 0 },
          { day: "2026-11-26", total: 6 },
        ]}
      />,
    );
    expect(html).toContain('role="img"');
    expect(html).toContain("busiest 2026-11-26 with 6 events");
    expect(html).toContain("Less");
    expect(html).toContain("More");
  });

  test("waffle has a text count per ring for each quadrant", () => {
    const items = [
      { id: "1", name: "A", quadrant: "tools", ring: "adopt" },
      { id: "2", name: "B", quadrant: "tools", ring: "hold" },
    ] as RadarItem[];
    const html = renderToStaticMarkup(
      <QuadrantWaffle
        items={items}
        quadrants={[{ id: "tools", name: "Tools" }]}
        label="Technologies per quadrant"
      />,
    );
    expect(html).toContain("Tools — Technologies per quadrant: Adopt 1, Trial 0, Assess 0, Hold 1");
    expect(html.match(/size-4 rounded-sm/g)?.length).toBe(2);
  });

  test("paired bars print both numbers with their period for screen readers", () => {
    const now = new Date();
    const iso = now.toISOString().slice(0, 10);
    const html = renderToStaticMarkup(
      <QuarterPairedBars
        items={
          [{ quadrant: "tools", history: [{ date: iso, ring: "adopt", note: "" }] }] as RadarItem[]
        }
        quadrants={[{ id: "tools", name: "Tools" }]}
      />,
    );
    expect(html).toContain("<dt");
    expect(html).toContain("This quarter");
    expect(html).toContain("Last quarter");
  });

  test("sparkline is decorative and needs two points", () => {
    expect(renderToStaticMarkup(<Sparkline values={[1, 3, 2]} />)).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<Sparkline values={[1]} />)).toBe("");
  });
});
