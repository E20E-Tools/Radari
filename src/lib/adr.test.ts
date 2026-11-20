import { describe, expect, test } from "bun:test";
import { parseAdrMeta, toRawAdrUrl } from "./adr";

describe("ADR sources", () => {
  test("GitHub blob links become raw links", () => {
    expect(toRawAdrUrl("https://github.com/acme/adr/blob/main/docs/0001.md")).toBe(
      "https://raw.githubusercontent.com/acme/adr/main/docs/0001.md",
    );
  });
  test("GitLab blob links become raw links", () => {
    expect(toRawAdrUrl("https://gitlab.com/acme/adr/-/blob/main/0002.md")).toBe(
      "https://gitlab.com/acme/adr/-/raw/main/0002.md",
    );
  });
  test("unapproved hosts, http and non-markdown files are refused", () => {
    expect(toRawAdrUrl("https://evil.io/a.md")).toBeNull();
    expect(toRawAdrUrl("http://raw.githubusercontent.com/a/b/c.md")).toBeNull();
    expect(toRawAdrUrl("https://raw.githubusercontent.com/a/b/c.html")).toBeNull();
  });
  test("an internal host is allowed only when configured", () => {
    expect(toRawAdrUrl("https://rfc.corp.example/x.md")).toBeNull();
    expect(toRawAdrUrl("https://rfc.corp.example/x.md", ["rfc.corp.example"])).toBe(
      "https://rfc.corp.example/x.md",
    );
  });
});

describe("ADR status", () => {
  test("inline status and date", () => {
    expect(parseAdrMeta("# Use X\n\nStatus: Accepted\nDate: 2026-03-02")).toEqual({
      status: "accepted",
      date: "2026-03-02",
      title: "Use X",
    });
  });
  test("status section", () => {
    expect(parseAdrMeta("# T\n## Status\n\nSuperseded by ADR-9\n").status).toBe("superseded");
    expect(parseAdrMeta("# T\n## Status\nProposed").status).toBe("proposed");
  });
});
