import { describe, expect, test } from "bun:test";
import { RADAR_STYLE_IDS } from "@/lib/radar-style";
import { RADAR_STYLE_RENDERERS } from "./index";
import { loadRadarStyle } from "./load";

describe("radar styles loaded on demand", () => {
  test("every style id loads the same renderer the registry holds", async () => {
    for (const id of RADAR_STYLE_IDS) {
      expect(await loadRadarStyle(id)).toBe(RADAR_STYLE_RENDERERS[id]);
    }
  });
});
