import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import {
  OFFSET_MAX,
  PAGE_SIZE_MAX,
  maskEmail,
  mapEvent,
  scrubDetails,
  securitySearchSchema,
} from "./security-audit";
import { hashedNetwork, safeRequestId } from "./security-events.server";
import { FEATURES } from "./features";

// These cases send `cf-connecting-ip`, the header the Cloudflare edge sets (see client-ip.test.ts).
const savedIpSource = process.env["CLIENT_IP_SOURCE"];
beforeAll(() => {
  process.env["CLIENT_IP_SOURCE"] = "cloudflare";
});
afterAll(() => {
  if (savedIpSource === undefined) delete process.env["CLIENT_IP_SOURCE"];
  else process.env["CLIENT_IP_SOURCE"] = savedIpSource;
});

describe("security audit rules", () => {
  test("search filters are bounded", () => {
    expect(securitySearchSchema.parse({}).limit).toBe(50);
    expect(() => securitySearchSchema.parse({ limit: PAGE_SIZE_MAX + 1 })).toThrow();
    expect(() => securitySearchSchema.parse({ limit: 0 })).toThrow();
    expect(() => securitySearchSchema.parse({ offset: OFFSET_MAX + 1 })).toThrow();
    expect(() => securitySearchSchema.parse({ q: "x".repeat(101) })).toThrow();
    expect(() => securitySearchSchema.parse({ categories: ["nope"] })).toThrow();
    expect(() => securitySearchSchema.parse({ userId: "not-a-uuid" })).toThrow();
    expect(() => securitySearchSchema.parse({ eventId: "aa:x'; drop" })).toThrow();
    expect(() => securitySearchSchema.parse({ extra: 1 })).toThrow();
  });

  test("emails are masked and secrets scrubbed", () => {
    expect(maskEmail("khaled@example.com")).toBe("k***@example.com");
    expect(maskEmail("@x")).toBe("***");
    expect(scrubDetails("Bearer sk-abcdefghijkl and rk_1234567890 by a@b.co")).toBe(
      "[redacted] and [redacted] by a***@b.co",
    );
    expect(scrubDetails("x".repeat(900))).toHaveLength(500);
  });

  test("network keys are hashed and truncated, never raw", async () => {
    const day = new Date("2026-11-04T10:00:00Z");
    const a = await hashedNetwork(new Headers({ "cf-connecting-ip": "2001:db8:1:2::5" }), day);
    const b = await hashedNetwork(
      new Headers({ "cf-connecting-ip": "2001:0db8:1:2:ffff::1" }),
      day,
    );
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(b);
    expect(await hashedNetwork(new Headers({ "x-forwarded-for": "1.2.3.4" }), day)).toBeNull();
    const next = await hashedNetwork(
      new Headers({ "cf-connecting-ip": "2001:db8:1:2::5" }),
      new Date("2026-11-05T10:00:00Z"),
    );
    expect(next).not.toBe(a);
  });

  test("request ids are validated", () => {
    expect(safeRequestId(new Headers({ "cf-ray": "8a1b2c-DXB" }))).toBe("8a1b2c-DXB");
    expect(safeRequestId(new Headers({ "x-request-id": "bad id <script>" }))).toBeNull();
  });

  test("rows map with client-reported trust preserved", () => {
    const e = mapEvent({
      event_id: "se:1",
      category: "csp_violation",
      severity: "info",
      trust: "client_reported",
    });
    expect(e.trust).toBe("client_reported");
    expect(e.requestId).toBeNull();
  });

  test("registered as a switchable, non-core service owning /security", () => {
    const f = FEATURES.find((x) => x.key === "security_audit");
    expect(f?.routes).toEqual(["/security"]);
    expect(f?.core).toBeUndefined();
    expect(f?.serverFns).toContain("setSecurityViewer");
  });
});
