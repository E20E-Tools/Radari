import { describe, expect, test } from "bun:test";
import { decodeCursor, encodeCursor, nextCursor } from "./pagination";
import { technologyQuery } from "./public-api";

describe("pagination", () => {
  test("cursor round-trips the offset", () => expect(decodeCursor(encodeCursor(75))).toBe(75));
  test("tampered cursors are rejected", () => {
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor(btoa("o:-1"))).toBeNull();
  });
  test("no next cursor on the last page", () => {
    expect(nextCursor(75, 25, 100)).toBeNull();
    expect(decodeCursor(nextCursor(0, 25, 100)!)).toBe(25);
  });
  test("visitors are capped at 100 per page, keys at 500", () => {
    expect(technologyQuery(false).safeParse({ per_page: "101" }).success).toBe(false);
    expect(technologyQuery(false).safeParse({ per_page: "100" }).success).toBe(true);
    expect(technologyQuery(true).safeParse({ per_page: "501" }).success).toBe(false);
  });
});
