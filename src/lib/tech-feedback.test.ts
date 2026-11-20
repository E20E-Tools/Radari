import { describe, expect, test } from "bun:test";
import {
  browserToken,
  cleanFeedbackComment,
  parseFeedbackBody,
  recentlyVoted,
  rememberVote,
  topReasons,
} from "./tech-feedback";

const TOKEN = "browserTokenAAAAAAAAAAAAAAAA";
const body = (o: Record<string, unknown>) =>
  JSON.stringify({ itemId: "kafka", browser: TOKEN, ...o });
function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

describe("feedback validation", () => {
  test("accepts Yes and No with reasons and a comment", () => {
    expect(parseFeedbackBody(body({ helpful: true }))?.helpful).toBe(true);
    const no = parseFeedbackBody(
      body({ helpful: false, reasons: ["outdated", "wrong_ring"], comment: "  Old  " }),
    );
    expect(no?.reasons).toEqual(["outdated", "wrong_ring"]);
    expect(no?.comment).toBe("Old");
  });
  test("reasons and comments only accompany No", () => {
    expect(parseFeedbackBody(body({ helpful: true, reasons: ["outdated"] }))).toBeNull();
    expect(parseFeedbackBody(body({ helpful: true, comment: "nice" }))).toBeNull();
  });
  test("rejects HTML, long comments, unknown or repeated reasons and extra fields", () => {
    expect(parseFeedbackBody(body({ helpful: false, comment: "<b>x</b>" }))).toBeNull();
    expect(parseFeedbackBody(body({ helpful: false, comment: "x".repeat(501) }))).toBeNull();
    expect(parseFeedbackBody(body({ helpful: false, reasons: ["bogus"] }))).toBeNull();
    expect(parseFeedbackBody(body({ helpful: false, reasons: ["unclear", "unclear"] }))).toBeNull();
    expect(parseFeedbackBody(body({ helpful: true, userId: "forged" }))).toBeNull();
  });
  test("requires a well-formed browser token", () => {
    expect(
      parseFeedbackBody(JSON.stringify({ itemId: "kafka", helpful: true, browser: "short" })),
    ).toBeNull();
  });
  test("cleans characters the server refuses", () => {
    expect(cleanFeedbackComment("a<b>c")).toBe("abc");
    expect(cleanFeedbackComment("x".repeat(600))).toHaveLength(500);
  });
});

describe("browser vote memory", () => {
  test("token is stable per browser", () => {
    const s = memory();
    const t = browserToken(s);
    expect(t).toMatch(/^[A-Za-z0-9_-]{22,64}$/);
    expect(browserToken(s)).toBe(t);
  });
  test("one vote per item for 30 days", () => {
    const s = memory();
    const now = Date.UTC(2026, 10, 14);
    rememberVote("kafka", s, now);
    expect(recentlyVoted("kafka", s, now + 29 * 86400000)).toBe(true);
    expect(recentlyVoted("kafka", s, now + 31 * 86400000)).toBe(false);
    expect(recentlyVoted("react", s, now)).toBe(false);
  });
});

test("top reasons sort by count", () => {
  expect(topReasons({ unclear: 1, outdated: 3 }).map((r) => r.id)).toEqual(["outdated", "unclear"]);
});
