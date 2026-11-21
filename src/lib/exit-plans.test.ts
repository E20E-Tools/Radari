import { describe, expect, test } from "bun:test";
import { buildExitPlans } from "./exit-plans";

const items = [
  { id: "jenkins", name: "Jenkins", ring: "hold" },
  { id: "argo", name: "Argo CD", ring: "adopt" },
  { id: "vsphere", name: "VMware vSphere", ring: "hold", recommendedAlternative: "Kubernetes" },
  { id: "sha1", name: "SHA-1", ring: "hold" },
] as never;
const team = (id: string) => ({ t1: "Payments", t2: "Data", t3: "Web" })[id] ?? id;

describe("buildExitPlans", () => {
  const plans = buildExitPlans(
    items,
    [
      {
        item_id: "jenkins",
        plan_kind: "deprecation",
        replacement_id: "argo",
        migration_milestone: "Pipelines moved",
        sunset_date: "2027-01-31",
      },
      {
        item_id: "sha1",
        plan_kind: "deprecation",
        replacement_id: null,
        migration_milestone: "",
        sunset_date: "2026-06-30",
      },
    ],
    [
      { team_id: "t1", item_id: "jenkins", status: "retiring" },
      { team_id: "t2", item_id: "jenkins", status: "using" },
      { team_id: "t3", item_id: "sha1", status: "using" },
    ],
    new Map([["jenkins", ["t3", "t1"]]]),
    team,
    "2026-11-21",
  );
  const by = (id: string) => plans.find((p) => p.item.id === id)!;
  test("only Hold technologies; overdue, then not started, then on track", () => {
    expect(plans.map((p) => p.item.id)).toEqual(["sha1", "vsphere", "jenkins"]);
  });
  test("progress counts teams that moved off; a team still listed is not done", () => {
    const j = by("jenkins");
    expect(j.replacement).toBe("Argo CD");
    expect(j.done).toEqual(["Web"]);
    expect(j.retiring).toEqual(["Payments"]);
    expect(j.using).toEqual(["Data"]);
    expect(j.progress).toBe(33);
    expect(j.status).toBe("on_track");
  });
  test("past the retirement date is overdue", () => {
    expect(by("sha1").status).toBe("overdue");
    expect(by("sha1").progress).toBe(0);
  });
  test("a recommended alternative counts as a plan; no teams means no progress figure", () => {
    expect(by("vsphere").replacement).toBe("Kubernetes");
    expect(by("vsphere").status).toBe("not_started");
    expect(by("vsphere").progress).toBeNull();
  });
});

test("exit plans export: one row per plan with readable status and progress", async () => {
  const { exitPlansTable } = await import("./exit-plans");
  const t = exitPlansTable([
    {
      item: { name: "Old CI" } as never,
      replacement: "New CI",
      sunset: "2027-03-01",
      milestone: "Move pipelines",
      using: ["A"],
      retiring: ["B"],
      done: ["C"],
      progress: 33,
      status: "on_track",
    },
  ]);
  expect(t.headers).toHaveLength(9);
  expect(t.rows[0]).toEqual([
    "Old CI",
    "On track",
    "New CI",
    "2027-03-01",
    "Move pipelines",
    "33%",
    "A",
    "B",
    "C",
  ]);
});
