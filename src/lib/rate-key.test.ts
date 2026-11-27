import { beforeAll, afterAll, expect, test } from "bun:test";
import { rateClientKey } from "./rate-limit";

// These cases send `cf-connecting-ip`, the header the Cloudflare edge sets (see client-ip.test.ts).
const savedIpSource = process.env["CLIENT_IP_SOURCE"];
beforeAll(() => {
  process.env["CLIENT_IP_SOURCE"] = "cloudflare";
});
afterAll(() => {
  if (savedIpSource === undefined) delete process.env["CLIENT_IP_SOURCE"];
  else process.env["CLIENT_IP_SOURCE"] = savedIpSource;
});

test("anonymous rate key ignores the user agent", () => {
  const a = new Headers({ "cf-connecting-ip": "203.0.113.5", "user-agent": "A" });
  const b = new Headers({ "cf-connecting-ip": "203.0.113.5", "user-agent": "B" });
  expect(rateClientKey(a)).toBe(rateClientKey(b));
  expect(rateClientKey(a)).toBe("203.0.113.5");
});
