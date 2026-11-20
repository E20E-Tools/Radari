import { describe, expect, test } from "bun:test";
import { REQUEST_LIMITS } from "./limits";
import { requireIsolatedIngestion } from "../../scripts/isolated-ingestion";

const BASE = requireIsolatedIngestion(process.env);
const post = (body: unknown, ua: string, headers: Record<string, string> = {}) =>
  fetch(`${BASE}/api/public/track`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": ua, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("live ingestion endpoint", () => {
  const ua = `analytics-test-${crypto.randomUUID()}`;
  const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0]! % n;
  /**
   * Anonymous limits are counted per trusted edge address, not per user agent, so a browser that
   * changes its user agent cannot reset the window. Each live case gets its own synthetic address
   * (`cf-connecting-ip`, the header the edge sets) instead of sharing one bucket with every other
   * request that arrives without a trusted address.
   */
  const visitorIp = () => `10.${rnd(256)}.${rnd(256)}.${1 + rnd(254)}`;
  const asVisitor = (body: unknown, agent: string, ip: string) =>
    post(body, agent, { "cf-connecting-ip": ip });

  test("first view is accepted, repeat view is de-duplicated", async () => {
    const ip = visitorIp();
    expect(
      ((await (await asVisitor({ kind: "view" }, ua, ip)).json()) as { status: string }).status,
    ).toBe("accepted");
    expect(
      ((await (await asVisitor({ kind: "view" }, ua, ip)).json()) as { status: string }).status,
    ).toBe("duplicate");
  });
  test("forged payloads are rejected", async () => {
    const ip = visitorIp();
    expect((await asVisitor({ kind: "view", visitor_id: "x" }, ua, ip)).status).toBe(400);
    expect((await asVisitor({ kind: "delete" }, ua, ip)).status).toBe(400);
  });
  test("a burst from one source is throttled", async () => {
    const burstUa = `analytics-burst-${crypto.randomUUID()}`;
    const ip = visitorIp();
    const codes: number[] = [];
    for (let i = 0; i < 40; i++)
      codes.push((await asVisitor({ kind: "search", query: `q${i}` }, burstUa, ip)).status);
    const accepted = codes.filter((c) => c === 202).length;
    const throttled = codes.filter((c) => c === 429).length;
    // The burst takes a couple of seconds and can cross one minute boundary, which refreshes the
    // allowance once; anything beyond that has to be refused.
    expect(codes.slice(0, REQUEST_LIMITS.anonymous).every((c) => c === 202)).toBe(true);
    expect(accepted).toBeLessThanOrEqual(REQUEST_LIMITS.anonymous * 2);
    expect(throttled).toBeGreaterThanOrEqual(40 - REQUEST_LIMITS.anonymous * 2);
  });
});
