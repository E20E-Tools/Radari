import { expect, test } from "bun:test";
import { buildRadarUpdates, updatesKey } from "./radar-updates";
import type { RadarItem } from "./radar-types";

const item = (o: Partial<RadarItem>) =>
  ({
    id: "k",
    name: "Kafka",
    quadrant: "data",
    ring: "trial",
    status: "no-change",
    tags: [],
    description: "",
    rationale: "",
    history: [],
    ...o,
  }) as RadarItem;

test("recent additions, moves, decisions and upcoming reviews; news first", () => {
  const today = new Date("2026-11-20T12:00:00Z");
  const u = buildRadarUpdates(
    [
      item({
        history: [
          { date: "2026-11-01", ring: "assess", note: "" },
          { date: "2026-11-15", ring: "trial", note: "" },
        ],
      }),
      item({
        id: "j",
        name: "Jenkins",
        history: [{ date: "2025-01-01", ring: "adopt", note: "" }],
        nextReviewDate: "2026-11-25",
      }),
      item({
        id: "o",
        name: "Old",
        history: [{ date: "2026-01-01", ring: "hold", note: "" }],
        nextReviewDate: "2027-05-01",
      }),
    ],
    [
      {
        ref: 3,
        title: "Dagger",
        technology_id: "d",
        outcome: "approved",
        decided_at: "2026-11-18T09:00:00Z",
      },
    ],
    today,
  );
  expect(u.map((x) => x.text)).toEqual([
    "Committee approved Dagger",
    "Kafka moved to Trial",
    "Kafka added in Assess",
    "Jenkins is due for review on 2026-11-25",
  ]);
  expect(updatesKey(u)).toContain("gov:3");
});
