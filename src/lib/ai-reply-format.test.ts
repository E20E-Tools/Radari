import { describe, expect, test } from "bun:test";
import { unparseableCode, unparseableMessage } from "./ai-reply-format";

describe("unreadable AI drafts", () => {
  test("a reply stopped by the length limit is reported as cut off", () => {
    expect(unparseableCode('{"summary": "half', "length")).toBe("truncated");
    expect(unparseableMessage("truncated")).toContain("cut off");
  });
  test("plain text without JSON is no_json", () => {
    expect(unparseableCode("Sure, here is my answer.", "stop")).toBe("no_json");
  });
  test("broken JSON that finished normally is invalid_json", () => {
    expect(unparseableCode('{"summary": }', "stop")).toBe("invalid_json");
  });
  test("nothing returned is empty", () => {
    expect(unparseableCode("  ", "stop")).toBe("empty");
  });
});
