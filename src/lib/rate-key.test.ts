import { expect, test } from "bun:test";
import { rateClientKey } from "./rate-limit";

test("anonymous rate key ignores the user agent", () => {
  const a = new Headers({ "cf-connecting-ip": "203.0.113.5", "user-agent": "A" });
  const b = new Headers({ "cf-connecting-ip": "203.0.113.5", "user-agent": "B" });
  expect(rateClientKey(a)).toBe(rateClientKey(b));
  expect(rateClientKey(a)).toBe("203.0.113.5");
});
