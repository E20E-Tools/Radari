import { describe, expect, it } from "vitest";
import { claimWelcome } from "./archy-greeting";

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
