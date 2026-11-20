import { describe, expect, it } from "bun:test";
import {
  EMPTY_FILTERS,
  computeKpis,
  expandQuery,
  filterItems,
  sanitizeFilters,
  summarizeBulk,
} from "./dashboard";
import type { RadarItem } from "./radar-types";

const base: RadarItem = {
  id: "k8s",
  name: "Kubernetes",
  nameAr: "كوبرنيتس",
  quadrant: "platforms",
  ring: "adopt",
  status: "no-change",
  tags: ["container"],
  description: "",
  descriptionAr: "",
  rationale: "",
  rationaleAr: "",
  history: [],
};
const items: RadarItem[] = [
  {
    ...base,
    techChampion: "Sara",
    securityStatus: "Approved",
    nextReviewDate: "2027-01-01",
    teamsUsing: "Platform, Ops",
  },
  {
    ...base,
    id: "pg",
    name: "PostgreSQL",
    tags: ["database"],
    ring: "trial",
    status: "new",
    nextReviewDate: "2025-01-01",
  },
];
const ctx = {
  today: "2026-10-15",
  edition: new Map([
    ["k8s", { ring: "adopt", quadrant: "platforms" }],
    ["pg", { ring: "assess", quadrant: "platforms" }],
  ]),
};

describe("dashboard filters", () => {
  it("unassigned, overdue, newly added", () => {
    expect(
      filterItems(items, { ...EMPTY_FILTERS, unassigned: true }, ctx).map((i) => i.id),
    ).toEqual(["pg"]);
    expect(filterItems(items, { ...EMPTY_FILTERS, overdue: true }, ctx).map((i) => i.id)).toEqual([
      "pg",
    ]);
    expect(
      filterItems(items, { ...EMPTY_FILTERS, newlyAdded: true }, ctx).map((i) => i.id),
    ).toEqual(["pg"]);
  });
  it("security approval and team", () => {
    expect(
      filterItems(items, { ...EMPTY_FILTERS, security: "approved" }, ctx).map((i) => i.id),
    ).toEqual(["k8s"]);
    expect(filterItems(items, { ...EMPTY_FILTERS, team: "ops" }, ctx).map((i) => i.id)).toEqual([
      "k8s",
    ]);
  });
  it("changed this edition compares ring with the published edition", () => {
    expect(
      filterItems(items, { ...EMPTY_FILTERS, changedEdition: true }, ctx).map((i) => i.id),
    ).toEqual(["pg"]);
  });
  it("Arabic synonyms and letter variants", () => {
    expect(expandQuery("قاعدة بيانات")).toContain("database");
    expect(
      filterItems(items, { ...EMPTY_FILTERS, q: "قاعدة بيانات" }, ctx).map((i) => i.id),
    ).toEqual(["pg"]);
    expect(filterItems(items, { ...EMPTY_FILTERS, q: "حاويات" }, ctx).map((i) => i.id)).toEqual([
      "k8s",
    ]);
  });
  it("saved view JSON is sanitized", () => {
    const f = sanitizeFilters({ ring: "bogus", security: "x", overdue: "yes", q: 5, evil: 1 });
    expect(f).toEqual(EMPTY_FILTERS);
  });
});

describe("KPIs and bulk", () => {
  it("health counts owner + security + current review", () => {
    expect(computeKpis(items, ctx.today)).toEqual({
      total: 2,
      needingReview: 1,
      overdue: 1,
      unassigned: 1,
      health: 50,
    });
  });
  it("partial failures are reported", () => {
    const s = summarizeBulk([
      { id: "a", name: "A", ok: true },
      { id: "b", name: "B", ok: false, error: "forbidden" },
    ]);
    expect(s.ok).toBe(1);
    expect(s.failed).toBe(1);
    expect(s.failures[0]?.id).toBe("b");
  });
});
