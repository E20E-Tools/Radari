import { expect, test } from "bun:test";
import { createClient } from "@supabase/supabase-js";
import { loadQuarterlyReport, quarterEndItems, reportPages } from "./quarterly-report.server";
import { buildQuarterlyReport, type ChangeEventRow } from "./quarterly-report";
import type { RadarItem } from "./radar-types";

test("closed-quarter loader uses the cutoff and refuses an unavailable decision source", async () => {
  let failDecisions = false;
  const client = createClient("https://reports.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url) => {
        const { pathname, searchParams } = new URL(String(url));
        const source = pathname.split("/").pop();
        const offset = Number(searchParams.get("offset"));
        if (offset) return Response.json([]);
        if (source === "radar_config_public")
          return Response.json([{ key: "categories", value: [] }]);
        if (source === "gov_public_decisions")
          return failDecisions
            ? Response.json({ message: "offline" }, { status: 503 })
            : Response.json([]);
        if (source === "radar_items")
          return Response.json([{ id: "new", data: { name: "New", ring: "trial" } }]);
        if (source === "radar_change_events") {
          if (searchParams.get("created_at") === "gte.2026-10-01T00:00:00Z")
            return Response.json([{ item_id: "new", before: null }]);
          return Response.json([]);
        }
        throw new Error("Unexpected source: " + pathname);
      },
    },
  });
  expect(
    (await loadQuarterlyReport(client, "2026-Q3", new Date("2026-12-01Z"))).totals.technologies,
  ).toBe(0);
  failDecisions = true;
  await expect(loadQuarterlyReport(client, "2026-Q3", new Date("2026-12-01Z"))).rejects.toThrow(
    "public decisions unavailable",
  );
});

test("a later move, extension, deletion and insertion preserve quarter-end facts", () => {
  const old = {
    id: "a",
    name: "Alpha",
    ring: "trial",
    nextReviewDate: "2026-09-01",
    history: [],
  } as unknown as RadarItem;
  const deleted = { ...old, id: "b", name: "Beta" };
  const later = { ...old, ring: "adopt" as const, nextReviewDate: "2027-01-01" };
  const event = (id: string, before: RadarItem | null): ChangeEventRow => ({
    item_id: id,
    operation: "update",
    created_at: "2026-10-01T00:00:00Z",
    before,
  });
  const items = quarterEndItems(
    [later, { ...later, id: "new" }],
    [event("a", old), event("a", later), event("b", deleted), event("new", null)],
  );
  const report = buildQuarterlyReport({
    period: "2026-Q3",
    categories: [],
    items,
    now: new Date("2026-12-01Z"),
    historicalRisk: true,
  });
  expect(report.totals.byRing.trial).toBe(2);
  expect(report.overdue.map((i) => i.name)).toEqual(["Alpha", "Beta"]);
  expect(items).toEqual([old, deleted]);
});

test("imported history determines quarter membership and the ring at entry and at the cutoff", async () => {
  const client = createClient("https://reports.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url) => {
        const { pathname, searchParams } = new URL(String(url));
        if (Number(searchParams.get("offset"))) return Response.json([]);
        switch (pathname.split("/").pop()) {
          case "radar_config_public":
            return Response.json([{ key: "categories", value: [{ id: "tools", name: "Tools" }] }]);
          case "gov_public_decisions":
          case "radar_change_events":
          case "technology_stewardship":
            return Response.json([]);
          case "radar_items":
            return Response.json([
              {
                id: "backstage",
                data: {
                  name: "Backstage",
                  quadrant: "tools",
                  ring: "assess",
                  history: [{ date: "2026-10", ring: "trial" }],
                },
              },
              {
                id: "terraform",
                data: {
                  name: "Terraform",
                  quadrant: "tools",
                  ring: "hold",
                  history: [
                    { date: "2026-10-12", ring: "assess" },
                    { date: "2026-10-01", ring: "adopt" },
                    { date: "2026-12-31", ring: "hold" },
                  ],
                },
              },
            ]);
          default:
            throw new Error("Unexpected source: " + pathname);
        }
      },
    },
  });
  const now = new Date("2026-12-09T21:42:00Z");
  const q3 = await loadQuarterlyReport(client, "2026-Q3", now);
  expect(q3.totals.technologies).toBe(0);
  expect(q3.added).toEqual([]);
  expect(q3.radar.blips).toEqual([]);
  const q4 = await loadQuarterlyReport(client, "2026-Q4", now);
  expect(q4.totals.byRing).toEqual({ adopt: 0, trial: 1, assess: 1, hold: 0 });
  expect(q4.added).toEqual([
    { name: "Backstage", ring: "trial", date: "2026-10-01" },
    { name: "Terraform", ring: "adopt", date: "2026-10-01" },
  ]);
  expect(q4.movements).toEqual([
    { name: "Terraform", from: "adopt", to: "assess", date: "2026-10-12", towardAdopt: false },
  ]);
});

test("paging accepts short server pages and rejects partial results after an error", async () => {
  const records = Array.from({ length: 5107 }, (_, i) => i);
  expect(
    await reportPages("changes", async (start) => ({
      data: records.slice(start, start + 300),
      error: null,
    })),
  ).toEqual(records);
  await expect(
    reportPages("changes", async (start) =>
      start ? { error: "offline", data: null } : { error: null, data: [1] },
    ),
  ).rejects.toThrow("changes unavailable");
});
