import { expect, test } from "bun:test";
import { readinessSteps } from "./tech-readiness";

test("marks each step from the record only", () => {
  const steps = readinessSteps({
    techChampion: "Noura",
    securityStatus: "Approved",
    whenToUse: "Large data",
    whenNotToUse: "",
    documentationUrl: undefined,
  });
  expect(steps.map((s) => [s.key, s.done])).toEqual([
    ["owner", true],
    ["security", true],
    ["guidance", false],
    ["docs", false],
  ]);
});

test("security counts only when approved", () => {
  const s = readinessSteps({
    techChampion: "",
    securityStatus: "Pending review",
    whenToUse: "",
    whenNotToUse: "",
    documentationUrl: "",
  });
  expect(s.find((x) => x.key === "security")?.done).toBe(false);
});
