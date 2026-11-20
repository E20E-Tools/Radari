import { describe, expect, it } from "vitest";
import { resolveFooterUrl, safeFooterUrl } from "./footer-links";

describe("footer links", () => {
  it("accepts https links only", () => {
    expect(safeFooterUrl("https://e20e.tools")).toBe("https://e20e.tools/");
    expect(safeFooterUrl("http://e20e.tools")).toBeNull();
    expect(safeFooterUrl("javascript:alert(1)")).toBeNull();
    expect(safeFooterUrl("https://x")).toBeNull();
  });
  it("keeps the default link when unset and removes it when cleared", () => {
    expect(resolveFooterUrl(undefined, "https://dt.guide")).toBe("https://dt.guide");
    expect(resolveFooterUrl("", "https://dt.guide")).toBeNull();
  });
});
