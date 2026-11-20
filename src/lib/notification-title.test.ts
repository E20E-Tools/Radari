import { describe, expect, test } from "bun:test";
import { notificationTitle } from "./notifications";

describe("notification titles are English only", () => {
  test("shows the stored English title", () => {
    expect(notificationTitle("Monthly evaluation: 3 technologies need review.")).toBe(
      "Monthly evaluation: 3 technologies need review.",
    );
  });
  test("missing title shows empty text, never a legacy Arabic title", () => {
    expect(notificationTitle(null)).toBe("");
  });
});
