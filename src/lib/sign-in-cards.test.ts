import { describe, expect, test } from "bun:test";
import { signInCards } from "./sign-in-cards";

describe("sign-in security cards", () => {
  test("SSO switched off keeps admin MFA and sign-up domains", () => {
    expect(signInCards(false)).toEqual(["signup", "admin-mfa"]);
  });
  test("SSO switched on adds readiness and SSO cards", () => {
    expect(signInCards(true)).toEqual(["readiness", "sso", "signup", "admin-mfa"]);
  });
});
