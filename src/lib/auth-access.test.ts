import { describe, expect, test } from "bun:test";
import {
  canEnforceSso,
  emailDomain,
  isEmailAllowed,
  isSsoSession,
  needsMfa,
  parseDomains,
  safeRedirect,
  signInDestination,
  passwordSignInMessage,
  ssoStatus,
} from "./auth-access";

describe("domain access", () => {
  test("unknown domain is refused when a list exists", () => {
    expect(isEmailAllowed("a@other.com", ["company.com"])).toBe(false);
    expect(isEmailAllowed("a@company.com", ["company.com"])).toBe(true);
  });
  test("spoofed look-alike emails are refused", () => {
    expect(isEmailAllowed("a@company.com.evil.io", ["company.com"])).toBe(false);
    expect(isEmailAllowed("a@evilcompany.com", ["company.com"])).toBe(false);
    expect(emailDomain("a@b@company.com")).toBeNull();
    expect(emailDomain("company.com")).toBeNull();
  });
  test("no list means any valid email", () => {
    expect(isEmailAllowed("x@any.org", [])).toBe(true);
  });
  test("parses and cleans domain lists", () => {
    expect(parseDomains("Company.com, @hr.company.com bad_domain company.com")).toEqual([
      "company.com",
      "hr.company.com",
    ]);
  });
});

describe("redirects", () => {
  test("viewers land on home; editors/admins land on Manage; safe destinations are respected", () => {
    expect(signInDestination(undefined, false)).toBe("/");
    expect(signInDestination(undefined, true)).toBe("/manage");
    expect(signInDestination("/manage", false)).toBe("/");
    expect(signInDestination("/requests", false)).toBe("/requests");
    expect(signInDestination("https://evil.io", false)).toBe("/");
  });
  test("account-state errors are generic and rate-limit errors stay recognizable", () => {
    for (const code of [
      "email_not_confirmed",
      "invalid_credentials",
      "user_banned",
      "user_not_found",
    ]) {
      expect(passwordSignInMessage({ code })).toBe("Email or password is incorrect");
    }
    expect(passwordSignInMessage({ status: 429 })).toBe(
      "Too many sign-in attempts. Please try again later.",
    );
    expect(passwordSignInMessage(null)).toBeNull();
  });
  test("only fixed in-app paths are allowed", () => {
    expect(safeRedirect("/manage")).toBe("/manage");
    expect(safeRedirect("https://evil.io")).toBeUndefined();
    expect(safeRedirect("//evil.io")).toBeUndefined();
  });
});

describe("SSO readiness", () => {
  const base = { domainSaved: true, enabled: true, realSignIn: false, breakGlass: true };
  test("saved domain is not a configured provider", () => {
    expect(ssoStatus(base)).toBe("not_verified");
    expect(canEnforceSso(base)).toBe(false);
  });
  test("failed SSO keeps it unverified; real SSO session verifies", () => {
    expect(isSsoSession("email", ["email"])).toBe(false);
    expect(isSsoSession("sso:abc")).toBe(true);
    expect(ssoStatus({ ...base, realSignIn: true })).toBe("verified");
  });
  test("enforcement refused without a break-glass admin (last-admin recovery)", () => {
    expect(canEnforceSso({ ...base, realSignIn: true, breakGlass: false })).toBe(false);
  });
});

describe("MFA policy", () => {
  test("admins need aal2 when on", () => {
    expect(needsMfa({ policy: true, isAdmin: true, aal: "aal1" })).toBe(true);
    expect(needsMfa({ policy: true, isAdmin: true, aal: "aal2" })).toBe(false);
    expect(needsMfa({ policy: true, isAdmin: false, aal: "aal1" })).toBe(false);
    expect(needsMfa({ policy: false, isAdmin: true, aal: "aal1" })).toBe(false);
  });
});
