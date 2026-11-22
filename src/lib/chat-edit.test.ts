import { describe, expect, test } from "bun:test";
import { checkValue, fieldDenial, isRequestable, nextTags, type Capability } from "./chat-edit";

const cap = (c: Partial<Capability>): Capability => ({
  metadata: false,
  cybersecurity: false,
  move: false,
  delete: false,
  ...c,
});

describe("who may change which field from the chat (mirrors the database guard)", () => {
  test("section editors change every field except the security status", () => {
    const editor = cap({ metadata: true, move: true, delete: true });
    for (const f of ["description", "license", "techChampion", "tags", "nextReviewDate"] as const)
      expect(fieldDenial(f, editor, null)).toBeNull();
    expect(fieldDenial("securityStatus", editor, null)).toBe("cybersecurity");
  });
  test("the technology's owner changes information fields only", () => {
    const owner = cap({ metadata: true });
    expect(fieldDenial("description", owner, null)).toBeNull();
    expect(fieldDenial("teamsUsing", owner, null)).toBeNull();
    expect(fieldDenial("adrUrl", owner, null)).toBeNull();
    expect(fieldDenial("securityStatus", owner, null)).toBe("cybersecurity");
  });
  test("Cybersecurity changes the security status, nothing else by that right", () => {
    const cyber = cap({ cybersecurity: true });
    expect(fieldDenial("securityStatus", cyber, null)).toBeNull();
    expect(fieldDenial("description", cyber, null)).toBe("owner");
  });
  test("a viewer changes nothing; unknown technology is refused", () => {
    expect(fieldDenial("description", cap({}), null)).toBe("owner");
    expect(fieldDenial("description", undefined, null)).toBe("section");
  });
  test("without the per-technology policy, the global editor right decides", () => {
    expect(fieldDenial("license", undefined, true)).toBeNull();
    expect(fieldDenial("license", undefined, false)).toBe("section");
  });
  test("only the request's own fields can become a request", () => {
    expect(isRequestable("teamsUsing")).toBe(true);
    expect(isRequestable("license")).toBe(false);
  });
});

describe("values are checked before anything is offered for saving", () => {
  const today = "2026-11-22";
  test("review date must be a real future date", () => {
    expect(checkValue("nextReviewDate", "2027-02-20", today)).toBeNull();
    expect(checkValue("nextReviewDate", "20/02/2027", today)).toBe("invalid_date");
    expect(checkValue("nextReviewDate", "2026-11-01", today)).toBe("past_date");
  });
  test("links must be plain https", () => {
    expect(checkValue("documentationUrl", "https://docs.example.com/x", today)).toBeNull();
    expect(checkValue("documentationUrl", "http://docs.example.com", today)).toBe("invalid_link");
    expect(checkValue("adrUrl", "https://user@evil.example", today)).toBe("invalid_link");
    expect(checkValue("adrUrl", "javascript:alert(1)", today)).toBe("invalid_link");
  });
  test("length limits match the database", () => {
    expect(checkValue("license", "x".repeat(121), today)).toBe("too_long");
    expect(checkValue("license", "", today)).toBeNull();
  });
  test("tags: add, remove, de-duplicate case-insensitively", () => {
    expect(nextTags(["cloud", "Containers"], ["containers", " k8s "], ["CLOUD"])).toEqual([
      "Containers",
      "k8s",
    ]);
  });
});

describe("choices the database restricts", () => {
  const today = "2026-11-22";
  test("license is Commercial or Opensource; common wordings are mapped", async () => {
    const { normaliseChoice } = await import("./chat-edit");
    expect(normaliseChoice("license", "open source")).toBe("Opensource");
    expect(normaliseChoice("license", "Proprietary")).toBe("Commercial");
    expect(checkValue("license", "Opensource", today)).toBeNull();
    expect(checkValue("license", "Apache-2.0", today)).toBe("license_choice");
  });
  test("security status uses the app's three values", async () => {
    const { normaliseChoice } = await import("./chat-edit");
    expect(normaliseChoice("securityStatus", "approved")).toBe("Approved");
    expect(normaliseChoice("securityStatus", "under review")).toBe("Pending review");
    expect(checkValue("securityStatus", "Great", today)).toBe("security_choice");
  });
  test("review date at most six months after the last review", () => {
    expect(checkValue("nextReviewDate", "2027-05-22", today, "2027-05-22")).toBeNull();
    expect(checkValue("nextReviewDate", "2027-06-01", today, "2027-05-22")).toBe("beyond_limit");
  });
});
