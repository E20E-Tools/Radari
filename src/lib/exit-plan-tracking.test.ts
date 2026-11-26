import { describe, expect, test } from "bun:test";
import { exitPlanErrorText, percentComplete, planHealth, stepState } from "./exit-plan-tracking";

const T = "2026-11-26";
const step = (due: string | null, done = false) => ({
  id: due ?? "x",
  position: 0,
  title: "s",
  due_date: due,
  done_at: done ? "2026-11-01T00:00:00Z" : null,
});

describe("tracked exit plans", () => {
  test("percent complete is derived from steps; no steps means no figure", () => {
    expect(percentComplete([])).toBeNull();
    expect(percentComplete([step(null, true), step(null), step(null)])).toBe(33);
    expect(percentComplete([step(null, true)])).toBe(100);
  });
  test("step state matches the reminder window", () => {
    expect(stepState(step("2026-11-25"), T)).toBe("overdue");
    expect(stepState(step("2026-11-26"), T)).toBe("due_soon");
    expect(stepState(step("2026-12-03"), T)).toBe("due_soon");
    expect(stepState(step("2026-12-04"), T)).toBe("open");
    expect(stepState(step(null), T)).toBe("open");
    expect(stepState(step("2026-01-01", true), T)).toBe("done");
  });
  test("plan health", () => {
    const base = { status: "active" as const, target_date: null };
    expect(planHealth({ ...base, steps: [] }, T)).toBe("attention");
    expect(planHealth({ ...base, steps: [step("2027-05-01")] }, T)).toBe("on_track");
    expect(planHealth({ ...base, steps: [step("2026-11-01")] }, T)).toBe("overdue");
    expect(planHealth({ ...base, target_date: "2026-11-01", steps: [step(null)] }, T)).toBe(
      "overdue",
    );
    expect(planHealth({ ...base, status: "completed", steps: [] }, T)).toBe("finished");
    expect(planHealth({ ...base, status: "cancelled", steps: [] }, T)).toBe("cancelled");
  });
  test("database refusals become plain text", () => {
    expect(exitPlanErrorText("revision conflict")).toContain("Someone else changed");
    expect(exitPlanErrorText("not_authorized")).toBe("You cannot change this exit plan.");
    expect(exitPlanErrorText("feature_disabled")).toBe("Exit plans are switched off.");
    expect(exitPlanErrorText("boom")).toBe("The exit plan could not be saved.");
  });
});
