import { describe, expect, test } from "bun:test";
import {
  canEditComment,
  COMMENT_MAX,
  linkifyComment,
  validateCommentBody,
  validateHideReason,
} from "./comments";

describe("validateCommentBody", () => {
  test("rejects empty and whitespace-only bodies", () => {
    expect(validateCommentBody("").ok).toBe(false);
    expect(validateCommentBody("   \n  ").ok).toBe(false);
  });
  test("trims and accepts normal text", () => {
    const r = validateCommentBody("  Does this support SSO?  ");
    expect(r).toEqual({ ok: true, body: "Does this support SSO?" });
  });
  test("rejects bodies over 2000 characters", () => {
    expect(validateCommentBody("x".repeat(COMMENT_MAX + 1)).ok).toBe(false);
    expect(validateCommentBody("x".repeat(COMMENT_MAX)).ok).toBe(true);
  });
});

describe("validateHideReason", () => {
  test("requires 3-200 characters", () => {
    expect(validateHideReason("ab").ok).toBe(false);
    expect(validateHideReason("spam").ok).toBe(true);
    expect(validateHideReason("x".repeat(201)).ok).toBe(false);
  });
});

describe("linkifyComment", () => {
  test("links safe http(s) URLs only", () => {
    const segs = linkifyComment("See https://example.com/docs for details");
    expect(segs).toEqual([
      { kind: "text", text: "See " },
      { kind: "link", text: "https://example.com/docs", href: "https://example.com/docs" },
      { kind: "text", text: " for details" },
    ]);
  });
  test("keeps javascript: and other unsafe schemes as plain text", () => {
    const segs = linkifyComment("javascript:alert(1) and ftp://x.y/z");
    expect(segs.every((s) => s.kind === "text")).toBe(true);
  });
  test("passes HTML through as literal text (rendered escaped by React)", () => {
    const segs = linkifyComment("<b>bold</b>");
    expect(segs).toEqual([{ kind: "text", text: "<b>bold</b>" }]);
  });
});

describe("canEditComment", () => {
  const base = { userId: "u1", createdAt: new Date().toISOString(), hiddenBy: null };
  test("author edits within 15 minutes", () => {
    expect(canEditComment(base, "u1")).toBe(true);
  });
  test("others cannot edit", () => {
    expect(canEditComment(base, "u2")).toBe(false);
  });
  test("edit window closes after 15 minutes", () => {
    const old = { ...base, createdAt: new Date(Date.now() - 16 * 60_000).toISOString() };
    expect(canEditComment(old, "u1")).toBe(false);
  });
  test("hidden comments cannot be edited", () => {
    expect(canEditComment({ ...base, hiddenBy: "admin" }, "u1")).toBe(false);
  });
});
