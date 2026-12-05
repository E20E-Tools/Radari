import { describe, expect, test } from "bun:test";
import { labelStyle } from "./geometry";
import { radarTextScale } from "@/lib/label-layout";

describe("radar axis label sizing (review 2026-12-04 D-12)", () => {
  test("at k = 1 the markup is unchanged (no font size override)", () => {
    expect(labelStyle(11, 1, false)).toBeUndefined();
    expect(labelStyle(11, 1, true)).toEqual({ textUnderlineOffset: 4 });
  });
  test("a scale above 1 enlarges the label in user units", () => {
    expect(labelStyle(11, 1.5, false)).toEqual({ fontSize: "16.5px" });
    expect(labelStyle(10.5, 1.2, true)).toEqual({ fontSize: "12.6px", textUnderlineOffset: 4 });
  });
  test("small embeds get a factor that keeps 11-unit labels at least 11px on screen, capped", () => {
    const embed = 515 / 630; // measured embed width per viewBox unit
    const k = radarTextScale(embed, 11, 11, 1.8);
    expect(k).toBeGreaterThan(1);
    expect(k).toBeLessThanOrEqual(1.8);
    expect(11 * k * embed).toBeGreaterThanOrEqual(10.99);
    expect(radarTextScale(2, 11, 11, 1.8)).toBe(1);
    expect(radarTextScale(0.2, 11, 11, 1.8)).toBe(1.8);
  });
});
