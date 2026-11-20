import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import {
  protectedPathMissing,
  reasonOk,
  securityChanges,
  securityErrorMessage,
  weakensSecurity,
} from "./security-settings-client";

describe("security settings screen rules", () => {
  it("sends only changed security keys", () => {
    expect(
      securityChanges(
        { ssoEnabled: false, requireAdminMfa: true, title: "x" },
        { ssoEnabled: true, requireAdminMfa: true },
      ),
    ).toEqual({ ssoEnabled: true });
  });
  it("turning admin MFA off needs a second admin", () => {
    expect(weakensSecurity({ requireAdminMfa: true }, { requireAdminMfa: false })).toBe(true);
  });
  it("turning admin MFA on applies directly", () => {
    expect(weakensSecurity({ requireAdminMfa: false }, { requireAdminMfa: true })).toBe(false);
  });
  it("opening signup or adding an allowed domain needs a second admin", () => {
    expect(weakensSecurity({ signupMode: "invite_only" }, { signupMode: "open" })).toBe(true);
    expect(
      weakensSecurity(
        { signupMode: "allowed_domains", allowedDomains: ["a.com"] },
        { allowedDomains: ["a.com", "b.com"] },
      ),
    ).toBe(true);
  });
  it("removing an allowed domain applies directly", () => {
    expect(
      weakensSecurity(
        { signupMode: "allowed_domains", allowedDomains: ["a.com", "b.com"] },
        { allowedDomains: ["a.com"] },
      ),
    ).toBe(false);
  });
  it("reason needs at least 5 characters", () => {
    expect(reasonOk("abcd")).toBe(false);
    expect(reasonOk("  abcde ")).toBe(true);
  });
  it("detects an uninstalled protected path only from missing-function errors", () => {
    expect(protectedPathMissing({ code: "PGRST202" })).toBe(true);
    expect(protectedPathMissing({ code: "42501" })).toBe(false);
  });
  it("maps database refusals to plain messages", () => {
    expect(securityErrorMessage({ message: "self_review_forbidden" })).toMatch(/own request/);
    expect(securityErrorMessage({ message: "boom" })).toBe("Not saved. Please try again.");
  });
});
