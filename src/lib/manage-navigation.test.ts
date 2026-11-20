import { describe, expect, test } from "bun:test";
import { canShowManage, manageLink } from "./manage-navigation";

describe("Manage navigation permissions", () => {
  test("Admin / Full can see Manage", () => {
    expect(canShowManage({ signedIn: true, canEdit: true, loading: false })).toBe(true);
  });
  test("Modify can see Manage", () => {
    expect(canShowManage({ signedIn: true, canEdit: true, loading: false })).toBe(true);
  });
  test("Read Only cannot see Manage", () => {
    expect(canShowManage({ signedIn: true, canEdit: false, loading: false })).toBe(false);
  });
  test("guests cannot see Manage even with a stale permission", () => {
    expect(canShowManage({ signedIn: false, canEdit: true, loading: false })).toBe(false);
  });
  test("unresolved permissions do not reveal Manage", () => {
    expect(canShowManage({ signedIn: true, canEdit: true, loading: true })).toBe(false);
  });
});

describe("Manage link label", () => {
  test("admins see Settings", () => {
    expect(
      manageLink({ signedIn: true, canEdit: true, loading: false, isAdmin: true })?.label,
    ).toBe("Settings");
  });
  test("editors see Manage technologies", () => {
    expect(
      manageLink({ signedIn: true, canEdit: true, loading: false, isAdmin: false })?.label,
    ).toBe("Manage technologies");
  });
  test("viewers get no link", () => {
    expect(
      manageLink({ signedIn: true, canEdit: false, loading: false, isAdmin: false }),
    ).toBeNull();
  });
});
