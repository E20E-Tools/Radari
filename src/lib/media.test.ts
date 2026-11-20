import { describe, expect, test } from "bun:test";
import { HOSTED_MEDIA, MEDIA } from "./media";

describe("self-hosted media", () => {
  test("every file is served from this site's /media folder", () => {
    for (const path of Object.values(MEDIA)) expect(path).toMatch(/^\/media\/[\w.-]+$/);
  });

  test("each local file has exactly one hosted source with a known size", () => {
    const names = Object.values(MEDIA).map((p) => p.slice("/media/".length));
    expect(HOSTED_MEDIA.map((m) => m.file).sort()).toEqual([...names].sort());
    for (const m of HOSTED_MEDIA) {
      expect(m.url.endsWith(`/${m.file}`)).toBe(true);
      expect(m.size).toBeGreaterThan(0);
    }
  });
});
