import { expect, test } from "bun:test";
import { changedCount, layoutSummary } from "./layout-summary";

test("defaults show today's names and nothing changed", () => {
  const groups = layoutSummary({});
  expect(changedCount(groups)).toBe(0);
  expect(groups.map((g) => g.area)).toEqual(["Pages", "Requests page", "GovCom parts", "Reports"]);
  expect(groups[1]?.rows[0]).toEqual({ label: "Review queue", value: "List", changed: false });
});

test("saved choices are named and counted; invalid ones read as defaults", () => {
  const groups = layoutSummary({
    techPageLayout: "dossier",
    requestsLayout: {
      queue: "board",
      filters: "pills",
      activity: "combined",
      wizardSteps: "compact",
      decisionLog: true,
    },
    govcomParts: { team: "nonsense" } as never,
    reportsViews: { daily: "heatmap" } as never,
  });
  expect(changedCount(groups)).toBe(4);
  const rows = groups.flatMap((g) => g.rows);
  expect(rows.find((r) => r.label === "Technology page")?.value).toBe("Decision Dossier");
  expect(rows.find((r) => r.label === "Review queue")?.value).toBe("Board");
  expect(rows.find((r) => r.label === "Decision log")?.value).toBe("On");
  expect(rows.find((r) => r.label === "Team")).toMatchObject({ value: "Table", changed: false });
  expect(rows.find((r) => r.label === "Daily activity")?.value).toBe("Calendar heatmap");
});
