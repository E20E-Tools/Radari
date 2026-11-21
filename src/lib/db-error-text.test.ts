import { describe, expect, test } from "bun:test";
import { dbErrorText } from "./db-error-text";

describe("dbErrorText", () => {
  test("rule codes become sentences", () => {
    expect(dbErrorText("adopt_clearance_required")).toContain("Cybersecurity must clear");
    expect(dbErrorText("ERROR: adopt_clearance_required (42501)")).toContain("Adopt");
  });
  test("other messages pass through", () => {
    expect(dbErrorText("Request not found")).toBe("Request not found");
  });
});
