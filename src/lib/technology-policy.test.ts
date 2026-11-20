import { describe, expect, test } from "bun:test";
import { LICENSE_CHOICES, policyErrors, proposeLicense, sixMonthLimit } from "./technology-policy";
import type { RadarItem } from "./radar-types";

const item: RadarItem = {
  id: "policy",
  name: "Policy",
  nameAr: "",
  description: "",
  descriptionAr: "",
  rationale: "",
  rationaleAr: "",
  ring: "trial",
  quadrant: "tools",
  status: "new",
  tags: [],
  history: [],
  license: "MIT",
};
describe("technology policy", () => {
  test("offers exactly Commercial and Opensource", () =>
    expect(LICENSE_CHOICES).toEqual(["Commercial", "Opensource"]));
  test("preserves unchanged historical license", () =>
    expect(policyErrors(item, item)).toEqual([]));
  test("rejects a newly entered legacy license", () =>
    expect(policyErrors(item, null)).toContain("Choose Commercial or Opensource for License."));
  test("accepts either requested license choice", () => {
    for (const license of LICENSE_CHOICES)
      expect(policyErrors({ ...item, license }, item)).toEqual([]);
  });
  test("six months clamps August month end to February", () =>
    expect(sixMonthLimit("2026-08-31")).toBe("2027-02-28"));
  test("six months respects leap years", () =>
    expect(sixMonthLimit("2027-08-31")).toBe("2028-02-29"));
  test("review limit is not a fixed 180-day interval", () =>
    expect(sixMonthLimit("2026-11-05")).toBe("2027-05-05"));
  test("invalid baseline is never guessed", () => expect(sixMonthLimit("2026-02-30")).toBeNull());
  test("non-approver cannot change approval", () => {
    const cap = {
      itemId: item.id,
      metadata: true,
      cybersecurity: false,
      move: false,
      delete: false,
      quadrants: [],
      baseline: "2026-11-05",
      reviewLimit: "2027-05-05",
      ownerId: null,
    };
    expect(policyErrors({ ...item, securityStatus: "Approved" }, item, cap)).toContain(
      "Only Admin or an authorized Cybersecurity approver can change Cybersecurity Approval.",
    );
  });
  test("review date cannot exceed six months even by one day", () => {
    const cap = {
      itemId: item.id,
      metadata: true,
      cybersecurity: false,
      move: false,
      delete: false,
      quadrants: [],
      baseline: "2026-11-05",
      reviewLimit: "2027-05-05",
      ownerId: null,
    };
    expect(policyErrors({ ...item, nextReviewDate: "2027-05-05" }, item, cap)).toEqual([]);
    expect(policyErrors({ ...item, nextReviewDate: "2027-05-06" }, item, cap)).toContain(
      "Next review must be on or before 2027-05-05.",
    );
  });
  test("source-available licenses require review rather than guessing", () => {
    for (const license of ["BUSL-1.1", "SSPL", "N/A"])
      expect(proposeLicense(license).proposed).toBeNull();
  });
});
