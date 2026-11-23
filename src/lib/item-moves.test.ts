import { describe, expect, test } from "bun:test";
import { historyRows, inRingSince, lastMove, staleTechnologies } from "./item-moves";
import type { RadarItem } from "./radar-types";

const it = (id: string, ring: string, history: { date: string; ring: string; note?: string }[]) =>
  ({ id, name: id.toUpperCase(), ring, quadrant: "tools", history }) as unknown as RadarItem;

const kafka = it("kafka", "trial", [
  { date: "2024-06", ring: "assess", note: "Imported" },
  { date: "2025-03-15", ring: "trial", note: "Pilot in payments" },
]);
const old = it("old", "assess", [{ date: "2023-01", ring: "assess", note: "" }]);
const fresh = it("fresh", "adopt", [{ date: "2025-10-01", ring: "adopt", note: "Standard" }]);
const nohist = it("nohist", "trial", []);

describe("item moves", () => {
  test("last move and time in ring", () => {
    expect(lastMove(kafka)).toEqual({
      date: "2025-03-15",
      ring: "trial",
      note: "Pilot in payments",
      added: false,
    });
    expect(lastMove(fresh)?.added).toBe(true);
    expect(lastMove(old)).toBeNull(); // no reason recorded
    expect(
      lastMove(it("x", "hold", [{ date: "2025-01-01", ring: "trial", note: "n" }])),
    ).toBeNull();
    expect(inRingSince(kafka)).toBe("2025-03-15");
    expect(inRingSince(old)).toBe("2023-01-01");
    expect(inRingSince(nohist)).toBeNull();
  });
  test("stale Trial/Assess items by time in ring", () => {
    const s = staleTechnologies([kafka, old, fresh, nohist], "2025-11-23");
    expect(s.map((x) => [x.item.id, x.since])).toEqual([["old", "2023-01-01"]]);
    expect(staleTechnologies([kafka], "2026-04-01").map((x) => x.item.id)).toEqual(["kafka"]);
  });
  test("history rows, oldest first, with from-ring", () => {
    expect(historyRows([kafka], () => "Tools")).toEqual([
      ["2024-06-01", "KAFKA", "Tools", "", "assess", "Imported"],
      ["2025-03-15", "KAFKA", "Tools", "assess", "trial", "Pilot in payments"],
    ]);
  });
});
