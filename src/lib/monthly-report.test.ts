import { describe, expect, test } from "bun:test";
import { monthlyReportText } from "./monthly-report";

describe("monthlyReportText", () => {
  test("one line per report and a pointer to the full tables", () => {
    const r = monthlyReportText(
      [
        {
          id: "a",
          name: "A",
          quadrant: "q",
          ring: "adopt",
          status: "new",
          tags: [],
          description: "",
          rationale: "",
          history: [],
        },
      ] as never,
      [{ id: "q", name: "Tools" }] as never,
      [],
      "2026-11",
      new Date("2026-11-21"),
    );
    expect(r.subject).toBe("Technology Radar: monthly summary (2026-11)");
    expect(r.text.split("\n").filter((l) => l.startsWith("• "))).toHaveLength(5);
    expect(r.text).toContain("Settings → Reports");
  });
});
