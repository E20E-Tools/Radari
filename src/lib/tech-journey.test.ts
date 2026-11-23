import { describe, expect, test } from "bun:test";
import { buildJourney, durationText, journeyFromChanges } from "./tech-journey";

const history = [
  { date: "2024-01-10", ring: "assess" as const, note: "Spotted at a conference." },
  { date: "2024-03-01", ring: "assess" as const, note: "Proof of concept started." },
  { date: "2024-06-01", ring: "trial" as const, note: "Pilot in billing." },
  { date: "2025-06-01", ring: "adopt" as const, note: "Pilot succeeded." },
];

describe("buildJourney", () => {
  const j = buildJourney(
    history,
    [
      { date: "2024-05-20", kind: "request", title: "Request to move to Trial approved" },
      {
        date: "2025-05-25T10:00:00Z",
        kind: "clearance",
        title: "Cleared for Adopt by cybersecurity",
      },
      { date: "2025-07-01", kind: "decision", title: "Committee: approved" },
    ],
    "adopt",
    "2026-06-01",
  );
  test("one stage per ring, in order, with durations", () => {
    expect(j.map((s) => [s.ring, s.from, s.to, s.days])).toEqual([
      ["assess", "2024-01-10", "2024-06-01", 143],
      ["trial", "2024-06-01", "2025-06-01", 365],
      ["adopt", "2025-06-01", null, 365],
    ]);
    expect(j.map((s) => s.current)).toEqual([false, false, true]);
  });
  test("what happened is placed in the right stage", () => {
    expect(j[0]!.events.map((e) => e.kind)).toEqual(["entered", "note", "request"]);
    expect(j[0]!.events[0]!.title).toBe("Entered the radar in assess");
    expect(j[1]!.events.map((e) => e.kind)).toEqual(["entered", "clearance"]);
    expect(j[2]!.events.map((e) => e.title)).toEqual([
      "Moved from trial to adopt",
      "Committee: approved",
    ]);
  });
  test("a live ring that history does not show yet gets its own current stage", () => {
    const k = buildJourney(history.slice(0, 1), [], "trial", "2024-02-01");
    expect(k.map((s) => s.ring)).toEqual(["assess", "trial"]);
    expect(k[1]!.current).toBe(true);
  });
  test("no history: one current stage", () => {
    const k = buildJourney([], [], "hold", "2026-01-01");
    expect(k).toHaveLength(1);
    expect(k[0]!.ring).toBe("hold");
  });
  test("no history: the stage starts at the earliest known event", () => {
    const k = buildJourney(
      [],
      [{ date: "2026-09-15", kind: "decision", title: "Committee: Hold" }],
      "hold",
      "2026-11-21",
    );
    expect(k[0]!.from).toBe("2026-09-15");
    expect(k[0]!.days).toBe(67);
    expect(k[0]!.events[0]!.title).toBe("In hold (first recorded date)");
  });
});

test("durationText", () => {
  expect(durationText(1)).toBe("1 day");
  expect(durationText(143)).toBe("5 months");
  expect(durationText(365)).toBe("1 year");
  expect(durationText(430)).toBe("1 year 2 months");
});

describe("journeyFromChanges", () => {
  test("ring moves and additions join the history; other edits become events", () => {
    const { history: h, events } = journeyFromChanges(
      [{ date: "2025-01-01", ring: "assess", note: "Seen" }],
      [
        {
          created_at: "2025-01-01T09:00:00Z",
          operation: "INSERT",
          before: null,
          after: { ring: "assess" },
          reason: null,
        },
        {
          created_at: "2025-03-01T09:00:00Z",
          operation: "UPDATE",
          before: { ring: "assess", license: "" },
          after: { ring: "assess", license: "MIT", history: [] },
          reason: "licence checked",
        },
        {
          created_at: "2025-06-01T09:00:00Z",
          operation: "UPDATE",
          before: { ring: "assess" },
          after: { ring: "trial" },
          reason: "pilot",
        },
      ],
    );
    expect(h).toEqual([
      { date: "2025-01-01", ring: "assess", note: "Seen" },
      { date: "2025-06-01", ring: "trial", note: "pilot" },
    ]);
    expect(events).toEqual([
      {
        date: "2025-03-01T09:00:00Z",
        kind: "note",
        title: "Updated licence",
        detail: "licence checked",
      },
    ]);
  });
});

test("field keys are shown in plain words", async () => {
  const { fieldName } = await import("./tech-journey");
  expect(fieldName("strategyObjective")).toBe("strategy objective");
  expect(fieldName("whenNotToUse")).toBe("when not to use");
  expect(fieldName("someNewField")).toBe("some new field");
});
