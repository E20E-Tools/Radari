import { describe, expect, it } from "vitest";
import { splitBold } from "./split-bold";

describe("splitBold", () => {
  it("turns **Adopt** into a bold piece without asterisks", () => {
    expect(splitBold("in the **Adopt** ring")).toEqual([
      { text: "in the ", bold: false },
      { text: "Adopt", bold: true },
      { text: " ring", bold: false },
    ]);
  });
  it("leaves unmatched asterisks alone", () => {
    expect(splitBold("a ** b")).toEqual([{ text: "a ** b", bold: false }]);
  });
});
