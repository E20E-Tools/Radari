import { expect, test } from "bun:test";
import { applyFormat, keepLineBreaks, safeMinutesHref } from "./minutes-format";

test("inline formats wrap the selection or insert a selected placeholder", () => {
  expect(applyFormat("Approve Kafka", 8, 13, "bold")).toEqual({
    text: "Approve **Kafka**",
    start: 10,
    end: 15,
  });
  const e = applyFormat("Note: ", 6, 6, "italic");
  expect(e.text).toBe("Note: _italic text_");
  expect(e.text.slice(e.start, e.end)).toBe("italic text");
});

test("link inserts markdown with the URL part selected", () => {
  const e = applyFormat("See ADR", 4, 7, "link");
  expect(e.text).toBe("See [ADR](https://)");
  expect(e.text.slice(e.start, e.end)).toBe("https://");
});

test("line formats prefix each selected line and replace an existing marker", () => {
  const text = "Intro\nfirst\nsecond\nEnd";
  const s = text.indexOf("first");
  const e = text.indexOf("second") + "second".length;
  expect(applyFormat(text, s, e, "bullets").text).toBe("Intro\n- first\n- second\nEnd");
  expect(applyFormat(text, s, e, "numbers").text).toBe("Intro\n1. first\n2. second\nEnd");
  expect(applyFormat("- item", 0, 0, "heading").text).toBe("## item");
});

test("single line breaks are kept; blocks and blank lines are left alone", () => {
  expect(keepLineBreaks("Present: A\nAbsent: B\n\n## Decisions\n- one\n- two")).toBe(
    "Present: A  \nAbsent: B\n\n## Decisions\n- one\n- two",
  );
});

test("only https and mailto links are allowed", () => {
  expect(safeMinutesHref("https://example.com/adr")).toBe(true);
  expect(safeMinutesHref("mailto:chair@example.com")).toBe(true);
  expect(safeMinutesHref("javascript:alert(1)")).toBe(false);
  expect(safeMinutesHref("http://example.com")).toBe(false);
  expect(safeMinutesHref(undefined)).toBe(false);
});
