import { describe, expect, it } from "bun:test";
import { shouldReloadForStaleChunk } from "./stale-chunk";

describe("shouldReloadForStaleChunk", () => {
  it("reloads the first time", () => expect(shouldReloadForStaleChunk(null, 1000)).toBe(true));
  it("does not loop within a minute", () =>
    expect(shouldReloadForStaleChunk(1000, 30_000)).toBe(false));
  it("allows another reload after a minute", () =>
    expect(shouldReloadForStaleChunk(1000, 62_000)).toBe(true));
});
