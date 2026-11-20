import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

test("R03 no destructive creation compensation; account deletion only in the guarded admin delete action", () => {
  for (const file of [
    "members.functions.ts",
    "credentials.server.ts",
    "admin-actions.functions.ts",
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    expect(source).not.toContain(".auth.admin.deleteUser(");
  }
  // Owner-approved (2026-11-12) delete of non-admin accounts: exactly one caller, inside runIdentityMutation.
  const staff = readFileSync(new URL("staff.functions.ts", import.meta.url), "utf8");
  expect(staff.split(".auth.admin.deleteUser(").length - 1).toBe(1);
  const at = staff.indexOf(".auth.admin.deleteUser(");
  expect(staff.lastIndexOf("runIdentityMutation({", at)).toBeGreaterThan(
    staff.lastIndexOf('data.action === "delete"', at),
  );
  expect(staff).toContain('error: "admin_target"');
});
test("R03 all external account mutation modules retain the shared authorization boundary", () => {
  for (const file of [
    "staff.functions.ts",
    "members.functions.ts",
    "credentials.server.ts",
    "admin-actions.functions.ts",
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    expect(source).toContain("authorizeIdentityMutation(");
  }
});
