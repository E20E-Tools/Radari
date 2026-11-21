import { describe, expect, it } from "vitest";
import { claimWelcome, pageMove } from "./archy-greeting";

function mem() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

describe("Archy welcome", () => {
  it("greets once per session", () => {
    const s = mem();
    expect(claimWelcome(s)).toBe(true);
    expect(claimWelcome(s)).toBe(false);
  });
  it("never greets without storage", () => {
    expect(claimWelcome(null)).toBe(false);
  });
});

import { idleMove } from "./archy-greeting";
it("idle moves cycle through study, exercise and sport", () => {
  expect([0, 1, 2, 3].map(idleMove)).toEqual(["Study", "Exercise", "Sport", "Study"]);
});

describe("pageMove", () => {
  it("studies on report and analysis pages, exercises on the team dashboard", () => {
    expect(pageMove("/manage/report")).toBe("Study");
    expect(pageMove("/trends")).toBe("Study");
    expect(pageMove("/dashboard")).toBe("Exercise");
  });
  it("stays still elsewhere", () => {
    expect(pageMove("/")).toBeNull();
    expect(pageMove("/requests")).toBeNull();
    expect(pageMove("/trendsetter")).toBeNull();
  });
});
